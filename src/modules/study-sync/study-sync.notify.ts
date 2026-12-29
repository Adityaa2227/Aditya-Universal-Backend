// "Send notification": Aditya can nudge Priyanka and/or Anushka at any moment, with an
// optional note the AI turns into a roast, or nothing for a fresh AI-written one per
// recipient (falling back to a ready-made line if the AI can't write it).

import { AppError } from '../../core/errors/AppError';
import { writeNotifyText, writeRandomNotifyText } from './study-sync.ai';
import { todayInIndia } from './study-sync.dates';
import { loadLeave } from './study-sync.leave';
import { MEMBERS, Username } from './study-sync.members';
import { NOTIFY_TOPICS, NotificationText, SAVAGE_TEXTS } from './study-sync.messages';
import { StudyEntry, StudySentNotice } from './study-sync.model';
import { streaks } from './study-sync.stats';
import { claimCooldown, sendToMembers } from './study-sync.push';

const SENDER: Username = 'aditya';
const DOUBLE_TAP_GUARD_MS = 5 * 1000;
const HISTORY_LENGTH = 5;

export type NotifyResult = Partial<Record<Username, { sent: boolean; title: string; body: string }>>;

/** The last few texts sent to this recipient (either path), so neither repeats itself. */
const recentFor = async (username: Username): Promise<NotificationText[]> => {
  const doc = await StudySentNotice.findById(`notify:history:${username}`).lean();
  return doc?.history ?? [];
};

const rememberSent = async (username: Username, text: NotificationText): Promise<void> => {
  const recent = await recentFor(username);
  const history = [...recent, text].slice(-HISTORY_LENGTH);
  await StudySentNotice.updateOne(
    { _id: `notify:history:${username}` },
    { $set: { history } },
    { upsert: true },
  );
};

/** A topic for the no-context path, never the same one twice in a row for this recipient. */
const pickTopic = async (username: Username): Promise<(typeof NOTIFY_TOPICS)[number]> => {
  const id = `notify:lastTopic:${username}`;
  const last = (await StudySentNotice.findById(id).lean())?.title;
  const pool = NOTIFY_TOPICS.filter((t) => t !== last);
  const topic = (pool.length ? pool : NOTIFY_TOPICS)[
    Math.floor(Math.random() * (pool.length || NOTIFY_TOPICS.length))
  ];
  await StudySentNotice.updateOne({ _id: id }, { $set: { title: topic } }, { upsert: true });
  return topic;
};

/** Whether the recipient has already logged today, and their current fire streak. */
const memberFacts = async (
  username: Username,
  today: string,
): Promise<{ loggedToday: boolean; streak: number }> => {
  const entries = await StudyEntry.find({ member: username, date: { $lte: today } })
    .select('date dsa')
    .lean();
  const fires = new Set(entries.filter((e) => e.dsa === 'fire').map((e) => e.date));
  const todayMarked = Boolean(entries.find((e) => e.date === today)?.dsa);
  const leave = await loadLeave();
  const daysOff = new Set(
    [...leave]
      .filter((key) => key.startsWith(`${username}|`))
      .map((key) => key.split('|')[1]),
  );
  return {
    loggedToday: todayMarked,
    streak: streaks(fires, today, todayMarked, daysOff).current,
  };
};

/** A random ready-made text, never the same title twice in a row for this recipient. */
const pickRandomText = async (username: Username): Promise<NotificationText> => {
  const id = `notify:lastRandom:${username}`;
  const last = await StudySentNotice.findById(id).lean();
  const pool = SAVAGE_TEXTS.filter((t) => t.title !== last?.title);
  const text = (pool.length ? pool : SAVAGE_TEXTS)[Math.floor(Math.random() * (pool.length || SAVAGE_TEXTS.length))];
  await StudySentNotice.updateOne({ _id: id }, { $set: { title: text.title } }, { upsert: true });
  return text;
};

/** The no-context path for one recipient: an AI-personalized text, or a ready-made fallback. */
const randomTextFor = async (username: Username, name: string, today: string): Promise<NotificationText> => {
  const recent = await recentFor(username);
  try {
    const topic = await pickTopic(username);
    const facts = await memberFacts(username, today);
    return await writeRandomNotifyText(topic, name, facts, recent);
  } catch {
    return pickRandomText(username);
  }
};

/**
 * Only Aditya may call this, to Priyanka and/or Anushka. With a note, the AI writes each
 * recipient their own line, about that note (so a reply here never sends half-done: either
 * every recipient's text comes back from the AI, or nothing is sent and the caller gets a
 * clear error). With no note, each recipient gets their own fresh AI-written line, falling
 * back to a ready-made one if the AI fails, so a send still goes out either way.
 */
export const sendNotify = async (from: Username, to: Username[], context: string | null): Promise<NotifyResult> => {
  if (from !== SENDER) throw AppError.forbidden('Only Aditya can send this.');

  const recipients = MEMBERS.filter((m) => m.username !== SENDER && to.includes(m.username));
  if (!recipients.length) throw AppError.badRequest('Pick Priyanka, Anushka or both.');

  if (!(await claimCooldown(`notify:${from}`, DOUBLE_TAP_GUARD_MS, new Date()))) {
    throw AppError.badRequest('Hold on, that one just went out.');
  }

  const trimmed = context?.trim() || null;
  const today = todayInIndia(new Date());
  const texts: NotificationText[] = trimmed
    ? await Promise.all(
        recipients.map(async (m) => writeNotifyText(trimmed, m.name, await recentFor(m.username))),
      )
    : await Promise.all(recipients.map((m) => randomTextFor(m.username, m.name, today)));

  const result: NotifyResult = {};
  await Promise.all(
    recipients.map(async (member, i) => {
      const text = texts[i];
      const delivered = await sendToMembers([member.username], {
        ...text,
        url: '/',
        tag: `notify-${member.username}-${Date.now()}`,
      });
      await rememberSent(member.username, text);
      result[member.username] = { sent: delivered > 0, ...text };
    }),
  );
  return result;
};
