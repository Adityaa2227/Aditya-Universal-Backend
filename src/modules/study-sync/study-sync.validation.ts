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
