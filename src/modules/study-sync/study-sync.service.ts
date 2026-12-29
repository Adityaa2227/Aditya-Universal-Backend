import bcrypt from 'bcryptjs';
import { AppError } from '../../core/errors/AppError';
import { logger } from '../../core/utils/logger';
import { signMemberToken } from './study-sync.auth';
import { datesBetween, monthRange, todayInIndia } from './study-sync.dates';
import { MEMBERS, Username } from './study-sync.members';
import { IStudyEntry, StudyEntry, StudyMember } from './study-sync.model';
import { notifyLogged } from './study-sync.notifications';
import { hashRecoveryCode, newRecoveryCode } from './study-sync.recovery';
import { buildSummary } from './study-sync.stats';
import { EntriesQuery, EntryInput } from './study-sync.validation';

const ENTRY_FIELDS = '-_id member date dsa topics hours updatedAt';
const MAX_RANGE_DAYS = 366;

const nameOf = (username: Username): string =>
  MEMBERS.find((m) => m.username === username)?.name ?? username;

export class StudySyncService {
  public static async login(username: string, password: string) {
    const member = await StudyMember.findOne({ username }).lean();
    if (!member || !(await bcrypt.compare(password, member.passwordHash))) {
      throw AppError.unauthorized('Wrong username or password.');
    }
    return {
      username: member.username,
      name: nameOf(member.username),
      token: signMemberToken(member.username, member.passwordChangedAt),
    };
  }

  /** First come, only once: an existing account is never overwritten. */
  public static async register(username: Username, password: string) {
    const passwordHash = await bcrypt.hash(password, 10);
    const passwordChangedAt = new Date();
    const recoveryCode = newRecoveryCode();
    const recoveryHash = hashRecoveryCode(recoveryCode);
    const result = await StudyMember.updateOne(
      { username },
      { $setOnInsert: { passwordHash, passwordChangedAt, recoveryHash } },
      { upsert: true, runValidators: true },
    );
    if (!result.upsertedCount) {
      throw AppError.conflict('This account already exists. Log in instead.');
    }
    return {
      username,
      name: nameOf(username),
      token: signMemberToken(username, passwordChangedAt),
      recoveryCode,
    };
  }

  /** Sets a new password with the recovery code, and swaps that code for a new one. */
  public static async resetPassword(username: string, code: string, password: string) {
    const wrong = AppError.unauthorized('Wrong username or recovery code.');
    const oldHash = hashRecoveryCode(code);
    const passwordHash = await bcrypt.hash(password, 10);
    const passwordChangedAt = new Date();
    const recoveryCode = newRecoveryCode();

    // Matching on the old hash makes the code work once, even for two requests at once.
    const result = await StudyMember.updateOne(
      { username, recoveryHash: oldHash },
      {
        $set: { passwordHash, passwordChangedAt, recoveryHash: hashRecoveryCode(recoveryCode) },
      },
    );
    if (!result.modifiedCount) throw wrong;
    const member = username as Username; // only a member's account can have matched
    return {
      username: member,
      name: nameOf(member),
      token: signMemberToken(member, passwordChangedAt),
      recoveryCode,
    };
  }

  private static async checkPassword(username: Username, password: string): Promise<void> {
    const member = await StudyMember.findOne({ username }).lean();
    // Not 401: the login token is fine, so the app shouldn't log the member out.
    if (!member || !(await bcrypt.compare(password, member.passwordHash))) {
      throw AppError.badRequest('Current password is wrong.');
    }
  }

  /** Ends every older login and returns a token for this one. */
  public static async changePassword(username: Username, current: string, next: string) {
    await StudySyncService.checkPassword(username, current);
    const passwordHash = await bcrypt.hash(next, 10);
    const passwordChangedAt = new Date();
    await StudyMember.updateOne({ username }, { $set: { passwordHash, passwordChangedAt } });
    return {
      username,
      name: nameOf(username),
      token: signMemberToken(username, passwordChangedAt),
    };
  }

  /** A new code for a logged-in member; any older one stops working. */
  public static async replaceRecoveryCode(username: Username, password: string) {
    await StudySyncService.checkPassword(username, password);
    const recoveryCode = newRecoveryCode();
    await StudyMember.updateOne(
      { username },
      { $set: { recoveryHash: hashRecoveryCode(recoveryCode) } },
    );
    return { recoveryCode };
  }

  /**
   * For the script: creates the account, or sets a new password (which logs out older
   * sessions). The old recovery code goes too, in case someone else had claimed the name.
   */
  public static async setPassword(username: Username, password: string): Promise<void> {
    const passwordHash = await bcrypt.hash(password, 10);
    await StudyMember.updateOne(
      { username },
      { $set: { passwordHash, passwordChangedAt: new Date() }, $unset: { recoveryHash: 1 } },
      { upsert: true, runValidators: true },
    );
  }

  public static async listEntries({ from, to, member }: EntriesQuery) {
    const month = monthRange(todayInIndia().slice(0, 7));
    const start = from ?? (to ? monthRange(to.slice(0, 7)).first : month.first);
    const end = to ?? (from ? monthRange(from.slice(0, 7)).last : month.last);
    if (start > end) throw AppError.badRequest('"from" must not be after "to"');
    if (datesBetween(start, end).length > MAX_RANGE_DAYS) {
      throw AppError.badRequest(`Ask for at most ${MAX_RANGE_DAYS} days at a time`);
    }

    const entries = await StudyEntry.find({
      date: { $gte: start, $lte: end },
      ...(member ? { member } : {}),
    })
      .sort({ date: 1, member: 1 })
      .select(ENTRY_FIELDS)
      .lean();
    return { from: start, to: end, entries };
  }

  public static async saveEntry(member: Username, date: string, input: EntryInput) {
    // Future days can be planned with topics, but not marked or logged yet.
    if (date > todayInIndia() && (input.dsa != null || input.hours != null)) {
      throw AppError.badRequest('You can’t mark or log hours for a future date');
    }
    const entry = await StudyEntry.findOneAndUpdate(
      { member, date },
      { $set: input },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    )
      .select(ENTRY_FIELDS)
      .lean();

    if (input.dsa && date === todayInIndia()) {
      // Not awaited: a slow or failed push must not slow or fail the save.
      notifyLogged(member, date, input.dsa, entry?.topics ?? []).catch((err) =>
        logger.error({ err: (err as Error).message }, 'StudySync log notification failed'),
      );
    }
    return entry;
  }

  /** Every day of the month, with each member's entry or null. */
  public static async month(requested?: string) {
    const today = todayInIndia();
    const month = requested ?? today.slice(0, 7);
    const { first, last } = monthRange(month);
    const entries = await StudyEntry.find({ date: { $gte: first, $lte: last } })
      .select(ENTRY_FIELDS)
      .lean();
    const byKey = new Map(entries.map((e) => [`${e.member}|${e.date}`, e]));

    return {
      month,
      today,
      members: MEMBERS,
      days: datesBetween(first, last).map((date) => ({
        date,
        entries: Object.fromEntries(
          MEMBERS.map((m) => [m.username, byKey.get(`${m.username}|${date}`) ?? null]),
        ) as Record<Username, IStudyEntry | null>,
      })),
    };
  }

  public static async summary(requested?: string) {
    const today = todayInIndia();
    // All history (three people, one row a day) because streaks cross month boundaries.
    const entries = await StudyEntry.find({ date: { $lte: today } })
      .select(ENTRY_FIELDS)
      .lean();
    return buildSummary(entries, requested ?? today.slice(0, 7), today);
  }
}
