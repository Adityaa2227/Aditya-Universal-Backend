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
  password: z
    .string()
    .min(8, 'Use at least 8 characters')
    // bcrypt only reads the first 72 bytes
    .refine((v) => Buffer.byteLength(v) <= 72, 'Password is too long'),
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
    // Line breaks are kept (only the whole string's leading/trailing whitespace is trimmed).
    note: z.string().trim().max(1000).nullable().optional(),
    leave: z.boolean().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (Object.values(v).every((value) => value === undefined)) {
      fail('Send dsa, topics, hours, note or leave');
    }
    if (v.leave && v.dsa) fail('A day off can’t also have a 🔥 or 🤡');
  });

export const refineNoteSchema = z.object({ text: z.string().trim().min(1).max(1000) }).strict();

const title = z.string().trim().min(1, 'Give the task a title').max(120);
const dueTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time as HH:mm');

export const createTaskSchema = z
  .object({ title, dueDate: date.nullable().optional(), dueTime: dueTime.nullable().optional() })
  .strict()
  .superRefine((v, ctx) => {
    if (v.dueTime && !v.dueDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A time needs a date' });
    }
  });

export const updateTaskSchema = z
  .object({
    title: title.optional(),
    dueDate: date.nullable().optional(),
    dueTime: dueTime.nullable().optional(),
    done: z.boolean().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (Object.values(v).every((value) => value === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Send title, dueDate, dueTime or done',
      });
    }
  });

export const taskParamSchema = z.object({ id: z.string().max(40) });

export const notifySchema = z
  .object({
    to: z.array(z.enum(USERNAMES)).min(1).max(USERNAMES.length),
    context: z.string().trim().max(200).optional(),
  })
  .strict();

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type EntryInput = z.infer<typeof entryInputSchema>;
export type EntriesQuery = z.infer<typeof entriesQuerySchema>;
export type NotifyInput = z.infer<typeof notifySchema>;
export type RefineNoteInput = z.infer<typeof refineNoteSchema>;
