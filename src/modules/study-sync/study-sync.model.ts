import { Schema, model } from 'mongoose';
import { USERNAMES, Username } from './study-sync.members';

export const DSA_MARKS = ['fire', 'clown'] as const;
export type DsaMark = (typeof DSA_MARKS)[number];

export interface IStudyMember {
  username: Username;
  passwordHash: string;
  passwordChangedAt: Date; // tokens issued for an earlier password are rejected
}

export interface IStudyEntry {
  member: Username;
  date: string; // YYYY-MM-DD, Asia/Kolkata
  dsa: DsaMark | null;
  topics: string[]; // extra study, never affects the DSA mark
  hours: number | null;
}

const memberSchema = new Schema<IStudyMember>(
  {
    username: { type: String, enum: USERNAMES, required: true },
    passwordHash: { type: String, required: true },
    passwordChangedAt: { type: Date, required: true },
  },
  { timestamps: true, versionKey: false },
);
memberSchema.index({ username: 1 }, { unique: true });

const entrySchema = new Schema<IStudyEntry>(
  {
    member: { type: String, enum: USERNAMES, required: true },
    date: { type: String, required: true },
    dsa: { type: String, enum: [...DSA_MARKS, null], default: null },
    topics: { type: [String], default: [] },
    hours: { type: Number, min: 0, max: 24, default: null },
  },
  { timestamps: true, versionKey: false },
);
entrySchema.index({ member: 1, date: 1 }, { unique: true });

export const StudyMember = model<IStudyMember>('StudySyncMember', memberSchema);
export const StudyEntry = model<IStudyEntry>('StudySyncEntry', entrySchema);

let indexes: Promise<void> | null = null;

/**
 * The main connection has autoIndex off in production (config/database.ts), so the
 * unique indexes have to be created here. Runs once per process; retries after a failure.
 */
export const ensureStudySyncIndexes = (): Promise<void> => {
  indexes ??= Promise.all([StudyMember.createIndexes(), StudyEntry.createIndexes()]).then(
    () => undefined,
    (err) => {
      indexes = null;
      throw err;
    },
  );
  return indexes;
};
