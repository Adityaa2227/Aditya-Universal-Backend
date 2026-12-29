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

export interface IPushSubscription {
  endpoint: string;
  member: Username;
  p256dh: string;
  auth: string;
}

/** The server's VAPID key pair, created once. A single document with _id "vapid". */
export interface IVapidKeys {
  _id: string;
  publicKey: string;
  privateKey: string;
}

/** A notification already handled. The _id is what was sent, so it can't be sent twice. */
export interface ISentNotice {
  _id: string;
  title?: string; // a reminder's title, so the next one differs
  at?: Date; // when a nudge was last sent, for its cooldown
  createdAt: Date;
}

const subscriptionSchema = new Schema<IPushSubscription>(
  {
    endpoint: { type: String, required: true },
    member: { type: String, enum: USERNAMES, required: true },
    p256dh: { type: String, required: true },
    auth: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);
subscriptionSchema.index({ endpoint: 1 }, { unique: true });
subscriptionSchema.index({ member: 1 });

const vapidSchema = new Schema<IVapidKeys>(
  {
    _id: { type: String, required: true },
    publicKey: { type: String, required: true },
    privateKey: { type: String, required: true },
  },
  { versionKey: false },
);

const noticeSchema = new Schema<ISentNotice>(
  { _id: { type: String, required: true }, title: { type: String }, at: { type: Date } },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

export const StudyPushSubscription = model<IPushSubscription>(
  'StudySyncPushSubscription',
  subscriptionSchema,
);
export const StudyVapidKeys = model<IVapidKeys>('StudySyncVapidKeys', vapidSchema);
export const StudySentNotice = model<ISentNotice>('StudySyncSentNotice', noticeSchema);

let pushIndexes: Promise<void> | null = null;

/** Kept apart from the entry indexes, so a push problem can never stop an entry being saved. */
export const ensurePushIndexes = (): Promise<void> => {
  pushIndexes ??= StudyPushSubscription.createIndexes().then(
    () => undefined,
    (err) => {
      pushIndexes = null;
      throw err;
    },
  );
  return pushIndexes;
};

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
