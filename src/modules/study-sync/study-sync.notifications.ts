// What gets sent, and when.

import { logger } from '../../core/utils/logger';
import { todayInIndia } from './study-sync.dates';
import { MEMBERS, Username } from './study-sync.members';
import { DsaMark, StudyEntry } from './study-sync.model';
import { claimNotice, sendToMembers } from './study-sync.push';

/** Reminder hours, Asia/Kolkata. */
export const REMINDER_HOURS = [10, 15, 20, 22] as const;
/** Nothing is sent from this hour on, however late the server woke. */
const QUIET_FROM_HOUR = 23;

const hourInIndia = (now: Date): number =>
  Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  );

/** The latest reminder that is due now, or null. Earlier missed ones are skipped. */
export const dueReminderHour = (now: Date): number | null => {
  const hour = hourInIndia(now);
  if (hour >= QUIET_FROM_HOUR) return null;
  return [...REMINDER_HOURS].reverse().find((h) => h <= hour) ?? null;
};

export const sendDueReminders = async (now = new Date()): Promise<void> => {
  const hour = dueReminderHour(now);
  if (hour === null) return;
  const date = todayInIndia(now);
  const entries = await StudyEntry.find({ date }).select('member dsa').lean();
  const marked = new Set(entries.filter((e) => e.dsa).map((e) => e.member));

  for (const { username, name } of MEMBERS) {
    if (marked.has(username)) continue;
    if (!(await claimNotice(`reminder:${username}:${date}:${hour}`))) continue;
    await sendToMembers([username], {
      title: `${name}, study DSA today`,
      body: 'Don’t forget to log it in StudySync.',
      url: '/',
      tag: `reminder-${date}`,
    });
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
