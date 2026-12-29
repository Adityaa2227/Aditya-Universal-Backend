// What gets sent, and when.

import { AppError } from '../../core/errors/AppError';
import { logger } from '../../core/utils/logger';
import { addDays, DAY_STARTS_AT_HOUR, todayInIndia } from './study-sync.dates';
import { MEMBERS, Username } from './study-sync.members';
import { dayTexts, writeDayTexts, yesterdayOf } from './study-sync.ai';
import {
  FRIEND_LOGGED_TEXTS,
  LAST_ONE_TEXT,
  LOG_HOURS,
  NotificationText,
  NUDGE_TEXTS,
  REMINDER_HOURS,
  REMINDER_TEXTS,
  ReminderHour,
  ROAST_TEXTS,
} from './study-sync.messages';
import { DsaMark, StudyEntry, StudySentNotice } from './study-sync.model';
import { claimCooldown, claimNotice, sendToMembers } from './study-sync.push';

/** Nothing is sent from this hour until the first reminder, however late the server woke. */
const QUIET_FROM_HOUR = 3;

/** Hours since the study day began, so that 2 AM sorts after 10 PM. */
const intoDay = (hour: number): number => (hour - DAY_STARTS_AT_HOUR + 24) % 24;

const hourInIndia = (now: Date): number =>
  Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  );

/** The latest reminder that is due now, or null. Earlier missed ones are skipped. */
export const dueReminderHour = (now: Date): ReminderHour | null => {
  const elapsed = intoDay(hourInIndia(now));
  if (elapsed >= intoDay(QUIET_FROM_HOUR)) return null;
  return [...REMINDER_HOURS].reverse().find((h) => intoDay(h) <= elapsed) ?? null;
};

/**
 * Today's AI text for this time. Otherwise a written one (in the daytime, a roast after a
 * clown day), rotating by day and member and never repeating the title this member got last.
 */
const pickText = async (
  id: string,
  username: Username,
  date: string,
  hour: ReminderHour,
): Promise<NotificationText> => {
  const written = (await dayTexts(username, date))?.reminders[REMINDER_HOURS.indexOf(hour)];
  if (written) return written;
  const day = Date.parse(`${date}T00:00:00Z`) / 86_400_000;
  const askingForLog = (LOG_HOURS as readonly number[]).includes(hour);
  if (!askingForLog && (await yesterdayOf(username, date)) === 'clown') {
    return ROAST_TEXTS[(day + REMINDER_HOURS.indexOf(hour)) % ROAST_TEXTS.length];
  }
  const last = await StudySentNotice.findOne({
    _id: { $regex: `^reminder:${username}:`, $ne: id },
  })
    .sort({ createdAt: -1 })
    .lean();
  const pool = REMINDER_TEXTS[hour];
  let index = (day + MEMBERS.findIndex((m) => m.username === username)) % pool.length;
  if (pool[index].title === last?.title) index = (index + 1) % pool.length;
  return pool[index];
};

/** The members with a fire or clown mark on this study day. */
const markedOn = async (date: string): Promise<Set<Username>> => {
  const entries = await StudyEntry.find({ date }).select('member dsa').lean();
  return new Set(entries.filter((e) => e.dsa).map((e) => e.member));
};

export const sendDueReminders = async (now = new Date()): Promise<void> => {
  const hour = dueReminderHour(now);
  if (hour === null) return;
  const date = todayInIndia(now);
  const marked = await markedOn(date);

  for (const { username } of MEMBERS) {
    if (marked.has(username)) continue;
    const id = `reminder:${username}:${date}:${hour}`;
    if (!(await claimNotice(id))) continue;
    const text = await pickText(id, username, date, hour);
    await StudySentNotice.updateOne({ _id: id }, { $set: { title: text.title } });
    await sendToMembers([username], { ...text, url: '/', tag: `reminder-${date}` });
  }
};

/**
 * A member's first DSA mark of the day: pushes whoever hasn't logged to hurry up, and
 * sends a cheer to whoever has.
 */
export const notifyLogged = async (
  member: Username,
  date: string,
  dsa: DsaMark,
  topics: string[],
): Promise<void> => {
  if (!(await claimNotice(`logged:${member}:${date}`))) return;
  const name = MEMBERS.find((m) => m.username === member)?.name ?? member;
  const marked = (await markedOn(date)).add(member);
  const waiting = MEMBERS.filter((m) => !marked.has(m.username)).length;
  const tag = `logged-${member}-${date}`;
  const day = Date.parse(`${date}T00:00:00Z`) / 86_400_000;

  await Promise.all(
    MEMBERS.map(async ({ username }, index) => {
      if (username === member) return undefined;
      let text: NotificationText;
      if (marked.has(username)) {
        text = {
          title: `${name} ne bhi log kar diya${dsa === 'fire' ? ' 🔥' : ''}`,
          body: topics.length ? `Topics: ${topics.join(', ')}` : 'Aaj ka hisaab update ho gaya.',
        };
      } else if (waiting === 1) {
        text = LAST_ONE_TEXT;
      } else {
        // The recipient's AI lines if there are any; each friend gets them a different one.
        const own = (await dayTexts(username, date))?.nudges;
        const pool = own?.length ? own : FRIEND_LOGGED_TEXTS;
        const friend = MEMBERS.findIndex((m) => m.username === member);
        const nudge = pool[(day + index + friend) % pool.length];
        text = { title: nudge.title, body: nudge.body.replace('{name}', name) };
      }
      return sendToMembers([username], { ...text, url: '/', tag });
    }),
  );
};

const NUDGES_PER_WINDOW = 4;
const NUDGE_WINDOW_MS = 60 * 60 * 1000;

/**
 * Takes one of the pair's slots. Each slot reopens a window after its last use, so no window
 * holds more than NUDGES_PER_WINDOW, and two requests at once can't take the same one.
 */
const claimNudge = async (pair: string, now: Date) => {
  for (let slot = 0; slot < NUDGES_PER_WINDOW; slot += 1) {
    const release = await claimCooldown(`${pair}:${slot}`, NUDGE_WINDOW_MS, now);
    if (release) return { slot, release };
  }
  return null;
};

const minutesUntilNudge = async (pair: string, now: Date): Promise<number> => {
  const ids = Array.from({ length: NUDGES_PER_WINDOW }, (_, slot) => `${pair}:${slot}`);
  const used = await StudySentNotice.find({ _id: { $in: ids } }).lean();
  const oldest = Math.min(...used.map((n) => n.at?.getTime() ?? now.getTime()), now.getTime());
  return Math.max(1, Math.ceil((oldest + NUDGE_WINDOW_MS - now.getTime()) / 60_000));
};

/** A nudge from one member to another, a few times an hour at most. */
export const sendNudge = async (from: Username, to: string): Promise<{ sent: boolean }> => {
  const target = MEMBERS.find((m) => m.username === to.toLowerCase());
  if (!target) throw AppError.notFound('No such member');
  if (target.username === from) throw AppError.badRequest('You can’t nudge yourself');

  const now = new Date();
  const pair = `nudge:${from}:${target.username}`;
  const claim = await claimNudge(pair, now);
  if (!claim) {
    const minutes = await minutesUntilNudge(pair, now);
    throw new AppError(
      `You can nudge ${target.name} ${NUDGES_PER_WINDOW} times an hour. ` +
        `Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      429,
      'RATE_LIMIT_EXCEEDED',
    );
  }

  const sender = MEMBERS.find((m) => m.username === from)?.name ?? from;
  // Different slots give different lines, so nudges within an hour don't read the same.
  const day = Math.floor(now.getTime() / 86_400_000);
  const text = NUDGE_TEXTS[(day + claim.slot) % NUDGE_TEXTS.length];
  let delivered = 0;
  try {
    delivered = await sendToMembers([target.username], {
      title: text.title,
      body: text.body.replace('{name}', sender),
      url: '/',
      // A tag of its own, so one nudge doesn't silently replace another.
      tag: `nudge-${from}-${now.getTime()}`,
    });
  } finally {
    // A nudge that reached no device doesn't count.
    if (!delivered) await claim.release();
  }
  return { sent: delivered > 0 };
};

const WEEKLY_HOUR = 12;

/** The result of a week, from each member's number of fire days. */
export const weeklyResult = (fires: Record<Username, number>): { title: string; body: string } => {
  const counts = MEMBERS.map((m) => ({ name: m.name, fires: fires[m.username] }));
  const most = Math.max(...counts.map((c) => c.fires));
  const least = Math.min(...counts.map((c) => c.fires));
  const names = (n: number) =>
    counts
      .filter((c) => c.fires === n)
      .map((c) => c.name)
      .join(' & ');

  if (most === 0) {
    return {
      title: 'Is hafte koi winner nahi 😶',
      body: 'Ek bhi 🔥 nahi. Naya hafta, naya chance!',
    };
  }
  if (most === least) {
    return {
      title: `🤝 Week tie raha (${most} 🔥 each)`,
      body: 'Teeno barabar. Agle hafte faisla!',
    };
  }
  return {
    title: `🏆 Week ka winner: ${names(most)} (${most} 🔥)`,
    body: `🤡 Week ka clown: ${names(least)} (${least} 🔥). Agle hafte badla lo!`,
  };
};

/** Mondays from 12 PM to midnight: the Monday-to-Sunday study week that just ended. */
export const sendWeeklyResult = async (now = new Date()): Promise<void> => {
  const monday = todayInIndia(now);
  const isMonday = new Date(`${monday}T00:00:00Z`).getUTCDay() === 1;
  // Before noon also covers the small hours of Tuesday, which are still Monday's study day.
  if (!isMonday || hourInIndia(now) < WEEKLY_HOUR) return;

  const entries = await StudyEntry.find({
    date: { $gte: addDays(monday, -7), $lte: addDays(monday, -1) },
  })
    .select('member dsa')
    .lean();
  if (!entries.length) return;
  if (!(await claimNotice(`weekly:${monday}`))) return;

  const fires = Object.fromEntries(
    MEMBERS.map((m) => [
      m.username,
      entries.filter((e) => e.member === m.username && e.dsa === 'fire').length,
    ]),
  ) as Record<Username, number>;
  await sendToMembers(
    MEMBERS.map((m) => m.username),
    { ...weeklyResult(fires), url: '/', tag: `weekly-${monday}` },
  );
};

let timer: NodeJS.Timeout | null = null;

/** Checks shortly after start and then every minute (the free plan sleeps and wakes). */
export const startReminderScheduler = (isConfigured: () => boolean): void => {
  if (timer || process.env.NODE_ENV === 'test') return;
  const run = () => {
    if (!isConfigured()) return;
    sendDueReminders().catch((err) =>
      logger.error({ err: (err as Error).message }, 'StudySync reminders failed'),
    );
    writeDayTexts().catch((err) =>
      logger.error({ err: (err as Error).message }, 'StudySync AI texts failed'),
    );
    sendWeeklyResult().catch((err) =>
      logger.error({ err: (err as Error).message }, 'StudySync weekly result failed'),
    );
  };
  setTimeout(run, 30 * 1000).unref();
  timer = setInterval(run, 60 * 1000);
  timer.unref();
};
