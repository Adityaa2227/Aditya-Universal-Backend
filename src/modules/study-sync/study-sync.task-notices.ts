// Automatic task notifications, to the owner only: a 10 AM round-up, 7 PM the evening
// before a deadline, and 2 hours before a timed one. Titles stay here; none go to the AI.

import { addDays, todayInIndia } from './study-sync.dates';
import { dueAt, indiaClock, indiaTime } from './study-sync.deadline';
import { leaveKey, loadLeave } from './study-sync.leave';
import { MEMBERS, Username } from './study-sync.members';
import {
  fill,
  NotificationText,
  shortTitle,
  TASK_DAILY_TEXTS,
  TASK_EVENING_TEXTS,
  TASK_SOON_TEXTS,
} from './study-sync.messages';
import { IStudyTask, StudyEntry, StudyTask } from './study-sync.model';
import { claimNotice, sendToMembers } from './study-sync.push';

/** Nothing is sent from 3 AM to 10 AM; a reminder falling there goes just before it. */
const QUIET_FROM_HOUR = 3;
const QUIET_UNTIL_HOUR = 10;
const BEFORE_QUIET = '02:55';
const SOON_MS = 2 * 60 * 60 * 1000;

type Task = IStudyTask & { _id: unknown };
type Kind = 'evening' | 'soon';

const isQuiet = (hour: number): boolean => hour >= QUIET_FROM_HOUR && hour < QUIET_UNTIL_HOUR;

/** When this task's reminders fall, earliest first, and whether each still makes sense. */
const moments = (task: Task, due: Date, now: Date): { kind: Kind; at: Date; open: boolean }[] => {
  const dueDate = task.dueDate as string;
  const list: { kind: Kind; at: Date; open: boolean }[] = [
    // "Due tomorrow" is only true before the due day starts.
    {
      kind: 'evening',
      at: indiaTime(addDays(dueDate, -1), '19:00'),
      open: todayInIndia(now) < dueDate,
    },
  ];
  if (task.dueTime) {
    let at = new Date(due.getTime() - SOON_MS);
    const clock = indiaClock(at);
    if (isQuiet(clock.hour)) at = indiaTime(clock.date, BEFORE_QUIET);
    list.push({ kind: 'soon', at, open: true });
  }
  return list;
};

const rotate = (pool: NotificationText[], now: Date, offset: number): NotificationText =>
  pool[(Math.floor(now.getTime() / 86_400_000) + offset) % pool.length];

/** Tasks due at the same moment share one notification. */
const sendDeadlineReminders = async (pending: Task[], now: Date): Promise<void> => {
  const groups = new Map<string, { kind: Kind; due: Date; tasks: Task[] }>();
  for (const task of pending) {
    if (!task.dueDate) continue;
    const due = dueAt(task.dueDate, task.dueTime);
    if (now >= due) continue;
    let send: Kind | null = null;
    for (const { kind, at, open } of moments(task, due, now)) {
      if (!open || at > now || at < task.remindFrom) continue;
      // Claimed before sending, so it goes once, also across restarts.
      if (await claimNotice(`task:${task._id}:${task.remindFrom.getTime()}:${kind}`)) send = kind;
    }
    if (!send) continue;
    const key = `${task.member}|${due.getTime()}|${send}`;
    const group = groups.get(key) ?? { kind: send, due, tasks: [] };
    group.tasks.push(task);
    groups.set(key, group);
  }

  for (const { kind, due, tasks } of groups.values()) {
    const [first] = tasks;
    const more = tasks.length > 1 ? ` +${tasks.length - 1} aur` : '';
    const pool = kind === 'evening' ? TASK_EVENING_TEXTS : TASK_SOON_TEXTS;
    const text = fill(
      rotate(
        pool,
        now,
        MEMBERS.findIndex((m) => m.username === first.member),
      ),
      {
        task: `${shortTitle(first.title)}${more}`,
        time: first.dueTime ?? '',
      },
    );
    await sendToMembers([first.member], {
      ...text,
      url: '/',
      tag: `task-${kind}-${due.getTime()}`,
    });
  }
};

/** Overdue first, then due today, then the oldest with no deadline. */
const firstTasks = (tasks: Task[], now: Date): string => {
  const today = todayInIndia(now);
  const dated = tasks
    .filter((t) => t.dueDate)
    .map((t) => ({ task: t, due: dueAt(t.dueDate as string, t.dueTime) }))
    .sort((a, b) => a.due.getTime() - b.due.getTime());
  const overdue = dated.find((d) => d.due <= now)?.task;
  const dueToday = dated.find((d) => d.due > now && d.task.dueDate === today)?.task;
  const undated = tasks
    .filter((t) => !t.dueDate)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];

  const parts = (
    [
      ['Overdue', overdue],
      ['Aaj due', dueToday],
      ['Pending', undated],
    ] as const
  )
    .filter(([, task]) => task)
    .map(([label, task]) => `${label}: ${shortTitle(task!.title, 30)}`);
  // Only later deadlines: name the nearest.
  return parts.join(' • ') || `Aage: ${shortTitle(dated[0].task.title, 30)}`;
};

const sendDailyRoundUp = async (pending: Task[], now: Date): Promise<void> => {
  const { date, hour } = indiaClock(now);
  if (hour < QUIET_UNTIL_HOUR) return;
  const tenAm = indiaTime(date, '10:00');
  const studyDay = todayInIndia(now);
  const leave = await loadLeave();

  for (const [index, { username }] of MEMBERS.entries()) {
    const mine = pending.filter((t) => t.member === username);
    // A task added after 10 AM doesn't set off a late "morning" notification.
    if (!mine.some((t) => t.createdAt <= tenAm)) continue;
    if (!(await claimNotice(`tasks-daily:${username}:${date}`))) continue;
    if (leave.has(leaveKey(username, studyDay)) && !(await marked(username, studyDay))) continue;
    const text = fill(rotate(TASK_DAILY_TEXTS, now, index), {
      count: String(mine.length),
      list: firstTasks(mine, now),
    });
    await sendToMembers([username], { ...text, url: '/', tag: `task-daily-${date}` });
  }
};

/** A mark ends a day off. */
const marked = async (member: Username, date: string): Promise<boolean> => {
  const entries = await StudyEntry.find({ date }).select('member dsa').lean();
  return entries.some((e) => e.member === member && e.dsa);
};

export const sendTaskReminders = async (now = new Date()): Promise<void> => {
  if (isQuiet(indiaClock(now).hour)) return;
  const pending = await StudyTask.find({ done: false }).lean();
  if (!pending.length) return;
  await sendDeadlineReminders(pending, now);
  await sendDailyRoundUp(pending, now);
};
