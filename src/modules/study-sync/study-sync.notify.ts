// "Send notification": Aditya can nudge Priyanka and/or Anushka at any moment, with an
// optional note the AI turns into a roast, or nothing for a random ready-made one.

import { AppError } from '../../core/errors/AppError';
import { writeNotifyText } from './study-sync.ai';
import { MEMBERS, Username } from './study-sync.members';
import { NotificationText, SAVAGE_TEXTS } from './study-sync.messages';
import { StudySentNotice } from './study-sync.model';
import { claimCooldown, sendToMembers } from './study-sync.push';

const SENDER: Username = 'aditya';
const DOUBLE_TAP_GUARD_MS = 5 * 1000;
const LAST_RANDOM_ID = 'notify:lastRandom';

export type NotifyResult = Partial<Record<Username, { sent: boolean; title: string; body: string }>>;

/** A random ready-made text, never the same title twice in a row. */
const pickRandomText = async (): Promise<NotificationText> => {
  const last = await StudySentNotice.findById(LAST_RANDOM_ID).lean();
  const pool = SAVAGE_TEXTS.filter((t) => t.title !== last?.title);
  const text = (pool.length ? pool : SAVAGE_TEXTS)[Math.floor(Math.random() * (pool.length || SAVAGE_TEXTS.length))];
  await StudySentNotice.updateOne({ _id: LAST_RANDOM_ID }, { $set: { title: text.title } }, { upsert: true });
  return text;
};

/**
 * Only Aditya may call this, to Priyanka and/or Anushka. With a note, the AI writes each
 * recipient their own line (so a reply here never sends half-done: either every recipient's
 * text comes back from the AI, or nothing is sent and the caller gets a clear error).
 * With no note, one random ready-made line goes to everyone chosen.
 */
export const sendNotify = async (from: Username, to: Username[], context: string | null): Promise<NotifyResult> => {
  if (from !== SENDER) throw AppError.forbidden('Only Aditya can send this.');

  const recipients = MEMBERS.filter((m) => m.username !== SENDER && to.includes(m.username));
  if (!recipients.length) throw AppError.badRequest('Pick Priyanka, Anushka or both.');

  if (!(await claimCooldown(`notify:${from}`, DOUBLE_TAP_GUARD_MS, new Date()))) {
    throw AppError.badRequest('Hold on, that one just went out.');
  }

  const trimmed = context?.trim() || null;
  const texts: NotificationText[] = trimmed
    ? await Promise.all(recipients.map((m) => writeNotifyText(trimmed, m.name)))
    : [await pickRandomText()];

  const result: NotifyResult = {};
  await Promise.all(
    recipients.map(async (member, i) => {
      const text = texts[trimmed ? i : 0];
      const delivered = await sendToMembers([member.username], {
        ...text,
        url: '/',
        tag: `notify-${member.username}-${Date.now()}`,
      });
      result[member.username] = { sent: delivered > 0, ...text };
    }),
  );
  return result;
};
