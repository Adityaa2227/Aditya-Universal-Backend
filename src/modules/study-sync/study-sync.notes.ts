// "Refine with AI" on a day's free-text note.

import { AppError } from '../../core/errors/AppError';
import { refineNoteText } from './study-sync.ai';
import { Username } from './study-sync.members';
import { claimCooldown } from './study-sync.push';

// A short per-person cooldown against a repeated tap while the AI call is still in
// flight, the same shape as "Send notification"'s double-tap guard — not meant to cap
// genuine, spaced-out use.
const REFINE_COOLDOWN_MS = 5 * 1000;

export const refineNote = async (member: Username, text: string): Promise<string> => {
  if (!(await claimCooldown(`refine:${member}`, REFINE_COOLDOWN_MS, new Date()))) {
    throw AppError.badRequest('Give it a moment to finish, then try again.');
  }
  return refineNoteText(text);
};
