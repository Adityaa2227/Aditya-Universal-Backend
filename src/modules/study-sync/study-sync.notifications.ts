// What gets sent, and when.

import { logger } from '../../core/utils/logger';
import { DAY_STARTS_AT_HOUR, todayInIndia } from './study-sync.dates';
import { MEMBERS, Username } from './study-sync.members';
import { REMINDER_TEXTS, ReminderText } from './study-sync.messages';
import { DsaMark, StudyEntry, StudySentNotice } from './study-sync.model';
import { claimNotice, sendToMembers } from './study-sync.push';

/** Reminder hours, Asia/Kolkata, in study-day order: 1 AM belongs to the day before. */
export const REMINDER_HOURS = [12, 17, 22, 1] as const;
/** Nothing is sent from this hour until the first reminder, however late the server woke. */
const QUIET_FROM_HOUR = 3;

type ReminderHour = (typeof REMINDER_HOURS)[number];

/** Hours since the study day began, so that 1 AM sorts after 10 PM. */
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

/** Rotates by day and member, and never repeats the title this member got last. */
const pickText = async (
  id: string,
  username: Username,
  date: string,
  hour: ReminderHour,
): Promise<ReminderText> => {
  const last = await StudySentNotice.findOne({
    _id: { $regex: `^reminder:${username}:`, $ne: id },
  })
    .sort({ createdAt: -1 })
    .lean();
  const pool = REMINDER_TEXTS[hour];
  const day = Date.parse(`${date}T00:00:00Z`) / 86_400_000;
  let index = (day + MEMBERS.findIndex((m) => m.username === username)) % pool.length;
  if (pool[index].title === last?.title) index = (index + 1) % pool.length;
  return pool[index];
};

export const sendDueReminders = async (now = new Date()): Promise<void> => {
  const hour = dueReminderHour(now);
  if (hour === null) return;
  const date = todayInIndia(now);
  const entries = await StudyEntry.find({ date }).select('member dsa').lean();
  const marked = new Set(entries.filter((e) => e.dsa).map((e) => e.member));

  for (const { username } of MEMBERS) {
    if (marked.has(username)) continue;
    const id = `reminder:${username}:${date}:${hour}`;
    if (!(await claimNotice(id))) continue;
    const text = await pickText(id, username, date, hour);
    await StudySentNotice.updateOne({ _id: id }, { $set: { title: text.title } });
    await sendToMembers([username], { ...text, url: '/', tag: `reminder-${date}` });
  }
};

/** Tells the other two about a member's first DSA mark of the day. */
export const notifyLogged = async (
  member: Username,
  date: string,
  dsa: DsaMark,
  topics: string[],
): Promise<void> => {
  if (!(await claimNotice(`logged:${member}:${date}`))) return;
  const name = MEMBERS.find((m) => m.username === member)?.name ?? member;
  await sendToMembers(
    MEMBERS.map((m) => m.username).filter((u) => u !== member),
    {
      title: `${name} logged today: ${dsa === 'fire' ? '🔥' : '🤡'}`,
      body: topics.length ? `Topics: ${topics.join(', ')}` : 'Open StudySync to see it.',
      url: '/',
      tag: `logged-${member}-${date}`,
    },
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
  };
  setTimeout(run, 30 * 1000).unref();
  timer = setInterval(run, 60 * 1000);
  timer.unref();
};
