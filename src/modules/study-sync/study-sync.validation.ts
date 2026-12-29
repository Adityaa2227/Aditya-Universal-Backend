import { z } from 'zod';
import { isRealDate } from './study-sync.dates';
import { USERNAMES } from './study-sync.members';
import { DSA_MARKS } from './study-sync.model';

const date = z.string().refine(isRealDate, 'Use a real date as YYYY-MM-DD');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month as YYYY-MM');

export const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, 'Enter your username').max(100),
  // bcrypt only reads the first 72 bytes
  password: z.string().min(1, 'Enter your password').max(72),
});

/** The rules for a password being chosen. */
const newPassword = z
  .string()
  .min(8, 'Use at least 8 characters')
  // bcrypt only reads the first 72 bytes
  .refine((v) => Buffer.byteLength(v) <= 72, 'Password is too long');

const currentPassword = z.string().min(1, 'Enter your password').max(72);

// Any name and any shape of code are let through, so a wrong one of either gets one answer.
export const resetSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, 'Enter your username').max(100),
  recoveryCode: z.string().trim().min(1, 'Enter your recovery code').max(100),
  newPassword,
});

export const passwordChangeSchema = z.object({ currentPassword, newPassword });

export const recoveryCodeSchema = z.object({ password: currentPassword });

/** Only the three members can create an account, each with a password they choose. */
export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(
      z.enum(USERNAMES, {
        errorMap: () => ({ message: `Username must be one of: ${USERNAMES.join(', ')}` }),
      }),
    ),
  password: newPassword,
});

// Only the browsers' own push services, so the server can't be made to call other addresses.
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'web.push.apple.com'];
const PUSH_HOST_SUFFIXES = ['.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'];

const isPushEndpoint = (value: string): boolean => {
  try {
    const { protocol, hostname, port, username, password } = new URL(value);
    return (
      protocol === 'https:' &&
      !port &&
      !username &&
      !password &&
      (PUSH_HOSTS.includes(hostname) || PUSH_HOST_SUFFIXES.some((s) => hostname.endsWith(s)))
    );
  } catch {
    return false;
  }
};

const endpoint = z
  .string()
  .max(2000)
  .refine(isPushEndpoint, 'Not a browser push service address')
  // Stored in the parsed form, which is what the sender will read it as.
  .transform((value) => new URL(value).href);

const base64url = (min: number, max: number) =>
  z.string().regex(new RegExp(`^[A-Za-z0-9_-]{${min},${max}}={0,2}$`), 'Invalid key');

/** The browser's PushSubscription as JSON; extra fields like expirationTime are dropped. */
export const subscriptionSchema = z.object({
  endpoint,
  keys: z.object({ p256dh: base64url(80, 100), auth: base64url(16, 50) }),
});

export const unsubscribeSchema = z.object({ endpoint });

export const dateParamSchema = z.object({ date });

export const monthQuerySchema = z.object({ month: month.optional() });

export const entriesQuerySchema = z.object({
  from: date.optional(),
  to: date.optional(),
  member: z.enum(USERNAMES).optional(),
});

/**
 * Only the fields sent are changed, so saving topics can never touch the DSA mark.
 * Strict: there is no way to name whose entry this is; it is always the caller's.
 */
export const entryInputSchema = z
  .object({
    dsa: z.enum(DSA_MARKS).nullable().optional(),
    topics: z.array(z.string().trim().min(1, 'A topic can’t be empty').max(80)).max(20).optional(),
    hours: z.number().min(0).max(24).nullable().optional(),
  })
  .strict()
  .refine((v) => v.dsa !== undefined || v.topics !== undefined || v.hours !== undefined, {
    message: 'Send dsa, topics or hours',
  });

export type EntryInput = z.infer<typeof entryInputSchema>;
export type EntriesQuery = z.infer<typeof entriesQuerySchema>;
