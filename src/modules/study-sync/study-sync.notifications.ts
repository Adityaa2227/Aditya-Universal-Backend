// What gets sent, and when.

import { AppError } from '../../core/errors/AppError';
import { logger } from '../../core/utils/logger';
import { addDays, datesBetween, DAY_STARTS_AT_HOUR, todayInIndia } from './study-sync.dates';
import { leaveKey, loadLeave } from './study-sync.leave';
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
  fill,
  shortTitle,
  TASK_REMIND_TEXTS,
  ReminderHour,
  ROAST_TEXTS,
} from './study-sync.messages';
import { DsaMark, StudyEntry, StudySentNotice } from './study-sync.model';
import { claimCooldown, claimNotice, sendToMembers } from './study-sync.push';
import { sendTaskReminders } from './study-sync.task-notices';
import { findTask } from './study-sync.tasks';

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

/** The members on a day off: leave taken and no mark. */
const offOn = async (date: string, marked: Set<Username>): Promise<Set<Username>> => {
  const leave = await loadLeave();
  return new Set(
    MEMBERS.map((m) => m.username).filter((u) => !marked.has(u) && leave.has(leaveKey(u, date))),
  );
};

export const sendDueReminders = async (now = new Date()): Promise<void> => {
  const hour = dueReminderHour(now);
  if (hour === null) return;
  const date = todayInIndia(now);
  const marked = await markedOn(date);
  const off = await offOn(date, marked);

  for (const { username } of MEMBERS) {
    if (marked.has(username) || off.has(username)) continue;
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
  const off = await offOn(date, marked);
  const waiting = MEMBERS.filter((m) => !marked.has(m.username) && !off.has(m.username)).length;
  const tag = `logged-${member}-${date}`;
  const day = Date.parse(`${date}T00:00:00Z`) / 86_400_000;

  await Promise.all(
    MEMBERS.map(async ({ username }, index) => {
      if (username === member || off.has(username)) return undefined;
      let text: NotificationText;
      if (marked.has(username)) {
        text = {
          title: `${name} ne bhi log kar diya${dsa === 'fire' ? ' 🔥' : ''}`,
          body: topics.length ? `Topics: ${topics.join(', ')}` : 'Aaj ka hisaab update ho gaya.',
        };
      } else if (waiting === 1 && !off.size) {
        // "Both others have logged" is only true when nobody is on a day off.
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

/**
 * A push from one member to another. Nudges and task reminders share the limit of a few
 * an hour for each pair.
 */
const pushFriend = async (
  from: Username,
  to: (typeof MEMBERS)[number],
  write: (sender: string, variant: number) => NotificationText,
  kind: string,
): Promise<{ sent: boolean }> => {
  const now = new Date();
  const today = todayInIndia(now);
  if ((await offOn(today, await markedOn(today))).has(to.username)) {
    throw AppError.conflict(`${to.name} is on a day off today, so no nudge was used.`);
  }
  const pair = `nudge:${from}:${to.username}`;
  const claim = await claimNudge(pair, now);
  if (!claim) {
    const minutes = await minutesUntilNudge(pair, now);
    throw new AppError(
      `You can nudge ${to.name} ${NUDGES_PER_WINDOW} times an hour. ` +
        `Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      429,
      'RATE_LIMIT_EXCEEDED',
    );
  }

  const sender = MEMBERS.find((m) => m.username === from)?.name ?? from;
  // Different slots give different lines, so nudges within an hour don't read the same.
  const variant = Math.floor(now.getTime() / 86_400_000) + claim.slot;
  let delivered = 0;
  try {
    delivered = await sendToMembers([to.username], {
      ...write(sender, variant),
      url: '/',
      // A tag of its own, so one doesn't silently replace another.
      tag: `${kind}-${from}-${now.getTime()}`,
    });
  } finally {
    // One that reached no device doesn't count.
    if (!delivered) await claim.release();
  }
  return { sent: delivered > 0 };
};

export const sendNudge = async (from: Username, to: string): Promise<{ sent: boolean }> => {
  const target = MEMBERS.find((m) => m.username === to.toLowerCase());
  if (!target) throw AppError.notFound('No such member');
  if (target.username === from) throw AppError.badRequest('You can’t nudge yourself');
  return pushFriend(
    from,
    target,
    (sender, variant) => fill(NUDGE_TEXTS[variant % NUDGE_TEXTS.length], { name: sender }),
    'nudge',
  );
};

/** Reminds a friend about one of their pending tasks. */
export const remindTask = async (from: Username, id: string): Promise<{ sent: boolean }> => {
  const task = await findTask(id);
  if (task.member === from) throw AppError.badRequest('That’s your own task');
  if (task.done) throw AppError.badRequest('That task is already done');
  return pushFriend(
    from,
    MEMBERS.find((m) => m.username === task.member)!,
    (sender, variant) =>
      fill(TASK_REMIND_TEXTS[variant % TASK_REMIND_TEXTS.length], {
        name: sender,
        task: shortTitle(task.title),
      }),
    'task-remind',
  );
};

const WEEKLY_HOUR = 12;

/**
 * The result of a week. Members are compared by the share of their days that were fire,
 * leaving days off out, so leave neither helps nor hurts. With no leave this is the same
 * as counting fire days.
 */
export const weeklyResult = (
  fires: Record<Username, number>,
  daysOff: Partial<Record<Username, number>> = {},
): { title: string; body: string } => {
  const counts = MEMBERS.map((m) => ({
    name: m.name,
    fires: fires[m.username],
    days: 7 - (daysOff[m.username] ?? 0),
  }))
    .filter((c) => c.days > 0)
    .map((c) => ({ ...c, rate: c.fires / c.days }));
  const most = Math.max(0, ...counts.map((c) => c.rate));
  const least = Math.min(...counts.map((c) => c.rate));
  const at = (rate: number) => counts.filter((c) => c.rate === rate);
  const names = (rate: number) =>
    at(rate)
      .map((c) => c.name)
      .join(' & ');
  /** "3 🔥", or each person's own count when days off make them differ. */
  const tally = (rate: number) => [...new Set(at(rate).map((c) => c.fires))].join(' / ') + ' 🔥';

  if (most === 0) {
    return {
      title: 'Is hafte koi winner nahi 😶',
      body: 'Ek bhi 🔥 nahi. Naya hafta, naya chance!',
    };
  }
  if (counts.length > 1 && most === least) {
    const even = new Set(counts.map((c) => c.fires)).size === 1;
    return {
      title: even ? `🤝 Week tie raha (${counts[0].fires} 🔥 each)` : '🤝 Week tie raha',
      body: `${counts.length === 3 ? 'Teeno' : 'Dono'} barabar. Agle hafte faisla!`,
    };
  }
  return {
    title: `🏆 Week ka winner: ${names(most)} (${tally(most)})`,
    body:
      counts.length > 1
        ? `🤡 Week ka clown: ${names(least)} (${tally(least)}). Agle hafte badla lo!`
        : 'Baaki sab chutti pe the. Agle hafte muqabla!',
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
    .select('member date dsa')
    .lean();
  if (!entries.length) return;
  if (!(await claimNotice(`weekly:${monday}`))) return;

  const fires = Object.fromEntries(
    MEMBERS.map((m) => [
      m.username,
      entries.filter((e) => e.member === m.username && e.dsa === 'fire').length,
    ]),
  ) as Record<Username, number>;
  const leave = await loadLeave();
  const week = datesBetween(addDays(monday, -7), addDays(monday, -1));
  const daysOff = Object.fromEntries(
    MEMBERS.map(({ username }) => [
      username,
      week.filter(
        (date) =>
          leave.has(leaveKey(username, date)) &&
          !entries.some((e) => e.member === username && e.date === date && e.dsa),
      ).length,
    ]),
  ) as Record<Username, number>;
  await sendToMembers(
    MEMBERS.map((m) => m.username),
    { ...weeklyResult(fires, daysOff), url: '/', tag: `weekly-${monday}` },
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
    sendTaskReminders().catch((err) =>
      logger.error({ err: (err as Error).message }, 'StudySync task reminders failed'),
    );
    sendWeeklyResult().catch((err) =>
      logger.error({ err: (err as Error).message }, 'StudySync weekly result failed'),
    );
  };
  setTimeout(run, 30 * 1000).unref();
  timer = setInterval(run, 60 * 1000);
  timer.unref();
};
