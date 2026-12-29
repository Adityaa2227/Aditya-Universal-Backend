import bcrypt from 'bcryptjs';
import { AppError } from '../../core/errors/AppError';
import { logger } from '../../core/utils/logger';
import { signMemberToken } from './study-sync.auth';
import { datesBetween, monthRange, todayInIndia } from './study-sync.dates';
import { LEAVE_PER_MONTH, leaveKey, loadLeave, removeLeave, takeLeave } from './study-sync.leave';
import { MEMBERS, Username } from './study-sync.members';
import { IStudyEntry, StudyEntry, StudyMember } from './study-sync.model';
import { notifyLogged } from './study-sync.notifications';
import { buildSummary } from './study-sync.stats';
import { EntriesQuery, EntryInput } from './study-sync.validation';

const ENTRY_FIELDS = '-_id member date dsa topics hours note updatedAt';
const MAX_RANGE_DAYS = 366;

/** Adds `leave` to an entry. A marked day is never a day off. */
const withLeave = <T extends { member: Username; date: string; dsa?: unknown }>(
  entry: T,
  leave: Set<string>,
) => ({ ...entry, leave: !entry.dsa && leave.has(leaveKey(entry.member, entry.date)) });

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
    const result = await StudyMember.updateOne(
      { username },
      { $setOnInsert: { passwordHash, passwordChangedAt } },
      { upsert: true, runValidators: true },
    );
    if (!result.upsertedCount) {
      throw AppError.conflict('This account already exists. Log in instead.');
    }
    return {
      username,
      name: nameOf(username),
      token: signMemberToken(username, passwordChangedAt),
    };
  }

  /** Creates the account, or sets a new password (which logs out older sessions). */
  public static async setPassword(username: Username, password: string): Promise<void> {
    const passwordHash = await bcrypt.hash(password, 10);
    await StudyMember.updateOne(
      { username },
      { $set: { passwordHash, passwordChangedAt: new Date() } },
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
    const leave = await loadLeave();
    return { from: start, to: end, entries: entries.map((e) => withLeave(e, leave)) };
  }

  public static async saveEntry(member: Username, date: string, input: EntryInput) {
    const { leave, ...fields } = input;
    const today = todayInIndia();
    const ended = date < today; // by the server's clock: the day closes at 5 AM

    // Future days can be planned with topics or leave, but not marked or logged yet.
    if (date > today && (input.dsa != null || input.hours != null)) {
      throw AppError.badRequest('You can’t mark or log hours for a future date');
    }
    // When the day was first marked, by the server's clock. $min keeps the earliest, so
    // clearing and marking again can't make a late day look on time. An entry marked before
    // this was recorded (a mark but no firstMarkedAt) keeps the time it was created.
    const before = await StudyEntry.findOne({ member, date })
      .select('dsa firstMarkedAt createdAt')
      .lean();

    if (leave !== undefined && ended) {
      throw AppError.badRequest(
        'A day off can only be set or removed before that day ends at 5 AM.',
      );
    }
    if (leave && before?.dsa) {
      throw AppError.badRequest('That day is already marked, so it can’t be a day off.');
    }
    if (input.dsa && ended && (await loadLeave()).has(leaveKey(member, date))) {
      throw AppError.badRequest('That was a day off, so it can’t be marked now.');
    }
    if (leave) {
      if (!(await takeLeave(member, date))) {
        throw AppError.badRequest(`You’ve used all ${LEAVE_PER_MONTH} days off this month.`);
      }
      // Read again: a mark saved at the same moment wins over the day off.
      const now = await StudyEntry.findOne({ member, date }).select('dsa').lean();
      if (now?.dsa) {
        await removeLeave(member, date);
        throw AppError.badRequest('That day is already marked, so it can’t be a day off.');
      }
    }

    let firstMarkedAt: Date | undefined;
    if (!before?.firstMarkedAt) {
      if (before?.dsa) firstMarkedAt = before.createdAt;
      else if (input.dsa) firstMarkedAt = new Date();
    }

    const entry = await StudyEntry.findOneAndUpdate(
      { member, date },
      { $set: fields, ...(firstMarkedAt ? { $min: { firstMarkedAt } } : {}) },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    )
      .select(ENTRY_FIELDS)
      .lean();

    // After the mark is saved. Marking a day that is still open gives the day off back.
    if (leave === false || input.dsa) await removeLeave(member, date);

    if (input.dsa && date === today) {
      // Not awaited: a slow or failed push must not slow or fail the save.
      notifyLogged(member, date, input.dsa, entry?.topics ?? []).catch((err) =>
        logger.error({ err: (err as Error).message }, 'StudySync log notification failed'),
      );
    }
    return entry && withLeave(entry, await loadLeave());
  }

  /** Every day of the month, with each member's entry or null. */
  public static async month(requested?: string) {
    const today = todayInIndia();
    const month = requested ?? today.slice(0, 7);
    const { first, last } = monthRange(month);
    const entries = await StudyEntry.find({ date: { $gte: first, $lte: last } })
      .select(ENTRY_FIELDS)
      .lean();
    const leave = await loadLeave();
    const byKey = new Map(entries.map((e) => [`${e.member}|${e.date}`, withLeave(e, leave)]));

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
      .select(`${ENTRY_FIELDS} firstMarkedAt createdAt`)
      .lean();
    const accounts = await StudyMember.find().select('username createdAt').lean();
    // The study day each member signed up: nobody pays for days before that.
    const joined = Object.fromEntries(
      accounts.map((a) => [a.username, todayInIndia(a.createdAt)]),
    ) as Partial<Record<Username, string>>;
    return buildSummary(entries, requested ?? today.slice(0, 7), today, joined, await loadLeave());
  }
}
