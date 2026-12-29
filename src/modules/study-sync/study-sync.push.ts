// Web push: keys, subscriptions and sending.

import webpush from 'web-push';
import { logger } from '../../core/utils/logger';
import { Username } from './study-sync.members';
import {
  ensurePushIndexes,
  StudyPushSubscription,
  StudySentNotice,
  StudyVapidKeys,
} from './study-sync.model';

const VAPID_SUBJECT = 'https://aapstudysync.vercel.app';
const SEND_OPTIONS = { TTL: 4 * 60 * 60, timeout: 10_000 };

export interface PushPayload {
  title: string;
  body: string;
  url: '/';
  tag: string;
}

const isDuplicate = (err: unknown): boolean => (err as { code?: number })?.code === 11000;

let keys: Promise<{ publicKey: string; privateKey: string }> | null = null;

const loadKeys = async (): Promise<{ publicKey: string; privateKey: string }> => {
  const fresh = webpush.generateVAPIDKeys();
  try {
    // Only written when there are none yet, so a second start can't replace them.
    await StudyVapidKeys.updateOne({ _id: 'vapid' }, { $setOnInsert: fresh }, { upsert: true });
  } catch (err) {
    if (!isDuplicate(err)) throw err; // another start saved its pair first: use that one
  }
  const saved = await StudyVapidKeys.findById('vapid').lean();
  if (!saved) throw new Error('VAPID keys could not be saved');
  return { publicKey: saved.publicKey, privateKey: saved.privateKey };
};

const vapidKeys = (): Promise<{ publicKey: string; privateKey: string }> => {
  keys ??= loadKeys().catch((err) => {
    keys = null;
    throw err;
  });
  return keys;
};

export const publicKey = async (): Promise<string> => (await vapidKeys()).publicKey;

/** Saves a device for this member; a device already known moves to them. */
export const subscribe = async (
  member: Username,
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
): Promise<void> => {
  await ensurePushIndexes();
  await StudyPushSubscription.updateOne(
    { endpoint: sub.endpoint },
    { $set: { member, p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
    { upsert: true, runValidators: true },
  );
};

export const unsubscribe = async (member: Username, endpoint: string): Promise<void> => {
  await StudyPushSubscription.deleteOne({ endpoint, member });
};

/** True the first time only. Recorded before sending, so nothing is ever sent twice. */
export const claimNotice = async (id: string): Promise<boolean> => {
  try {
    await StudySentNotice.create({ _id: id });
    return true;
  } catch (err) {
    if (isDuplicate(err)) return false;
    throw err;
  }
};

/**
 * Claims a slot that opens again after `cooldownMs`. Returns how to give it back, or null if
 * it is still taken. Atomic: a taken slot makes the upsert collide on _id.
 */
export const claimCooldown = async (
  id: string,
  cooldownMs: number,
  now = new Date(),
): Promise<(() => Promise<void>) | null> => {
  try {
    await StudySentNotice.updateOne(
      { _id: id, at: { $lte: new Date(now.getTime() - cooldownMs) } },
      { $set: { at: now } },
      { upsert: true },
    );
  } catch (err) {
    if (isDuplicate(err)) return null;
    throw err;
  }
  return async () => {
    await StudySentNotice.deleteOne({ _id: id, at: now });
  };
};

/**
 * Sends to every device of these members and returns how many accepted it.
 * One failing device doesn't stop the others.
 */
export const sendToMembers = async (members: Username[], payload: PushPayload): Promise<number> => {
  const devices = await StudyPushSubscription.find({ member: { $in: members } }).lean();
  if (!devices.length) return 0;
  const vapidDetails = { subject: VAPID_SUBJECT, ...(await vapidKeys()) };

  const results = await Promise.all(
    devices.map(async ({ endpoint, p256dh, auth }) => {
      try {
        await webpush.sendNotification(
          { endpoint, keys: { p256dh, auth } },
          JSON.stringify(payload),
          { ...SEND_OPTIONS, vapidDetails },
        );
        return true;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // The browser dropped this subscription.
          await StudyPushSubscription.deleteOne({ endpoint }).catch(() => undefined);
          return false;
        }
        // Not the whole error: it carries the device's private endpoint.
        logger.warn({ status }, 'StudySync push failed');
        return false;
      }
    }),
  );
  return results.filter(Boolean).length;
};
