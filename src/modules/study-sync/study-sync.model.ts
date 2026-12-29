import { Schema, model } from 'mongoose';
import { USERNAMES, Username } from './study-sync.members';

export const DSA_MARKS = ['fire', 'clown'] as const;
export type DsaMark = (typeof DSA_MARKS)[number];

export interface IStudyMember {
  username: Username;
  passwordHash: string;
  passwordChangedAt: Date; // tokens issued for an earlier password are rejected
  createdAt?: Date;
}

export interface IStudyEntry {
  member: Username;
  date: string; // YYYY-MM-DD, Asia/Kolkata
  dsa: DsaMark | null;
  topics: string[]; // extra study, never affects the DSA mark
  hours: number | null;
  note: string | null; // free text, "what did I do today" — never affects the DSA mark either
  firstMarkedAt?: Date; // server time of the first mark; decides if the day was on time
  createdAt?: Date;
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
    note: { type: String, maxlength: 1000, default: null },
    // No default: $min must be able to set it, and a stored null would sort before any date.
    firstMarkedAt: { type: Date },
  },
  { timestamps: true, versionKey: false },
);
entrySchema.index({ member: 1, date: 1 }, { unique: true });

export interface IStudyLeave {
  _id: string; // member:YYYY-MM
  member: Username;
  dates: string[]; // the days off taken that month
}

const leaveSchema = new Schema<IStudyLeave>(
  {
    _id: { type: String, required: true },
    member: { type: String, enum: USERNAMES, required: true },
    dates: { type: [String], default: [] },
  },
  { versionKey: false },
);

export const StudyLeave = model<IStudyLeave>('StudySyncLeave', leaveSchema);
export interface IStudyTask {
  member: Username;
  title: string;
  dueDate: string | null; // study day, YYYY-MM-DD
  dueTime: string | null; // HH:mm, India
  done: boolean;
  doneAt: Date | null;
  remindFrom: Date; // when this deadline was set: reminder times before it are not sent
  createdAt: Date;
}

const taskSchema = new Schema<IStudyTask>(
  {
    member: { type: String, enum: USERNAMES, required: true },
    title: { type: String, required: true, maxlength: 120 },
    dueDate: { type: String, default: null },
    dueTime: { type: String, default: null },
    done: { type: Boolean, default: false },
    doneAt: { type: Date, default: null },
    remindFrom: { type: Date, required: true },
  },
  { timestamps: true, versionKey: false },
);
taskSchema.index({ done: 1, member: 1 });

export const StudyTask = model<IStudyTask>('StudySyncTask', taskSchema);

let taskIndexes: Promise<void> | null = null;

export const ensureTaskIndexes = (): Promise<void> => {
  taskIndexes ??= StudyTask.createIndexes().then(
    () => undefined,
    (err) => {
      taskIndexes = null;
      throw err;
    },
  );
  return taskIndexes;
};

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
  title?: string; // a reminder's title (or a "Send notification" pick/topic), so the next one differs
  at?: Date; // when a nudge was last sent, for its cooldown
  history?: { title: string; body: string }[]; // last few "Send notification" texts sent to one recipient, for anti-repeat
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
  {
    _id: { type: String, required: true },
    title: { type: String },
    at: { type: Date },
    history: { type: [{ title: String, body: String }], default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

export const StudyPushSubscription = model<IPushSubscription>(
  'StudySyncPushSubscription',
  subscriptionSchema,
);
export const StudyVapidKeys = model<IVapidKeys>('StudySyncVapidKeys', vapidSchema);
export const StudySentNotice = model<ISentNotice>('StudySyncSentNotice', noticeSchema);

/** One member's AI-written notification texts for one study day. */
export interface IDayTexts {
  _id: string; // member:date
  member: Username;
  date: string;
  attempts: number;
  at: Date; // last attempt
  texts: {
    reminders: ({ title: string; body: string } | null)[]; // one per reminder hour
    nudges: { title: string; body: string }[]; // for when a friend logs
  } | null;
  createdAt: Date;
}

const TEXTS_KEPT_SECONDS = 14 * 24 * 60 * 60;

const dayTextsSchema = new Schema<IDayTexts>(
  {
    _id: { type: String, required: true },
    member: { type: String, enum: USERNAMES, required: true },
    date: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    at: { type: Date },
    texts: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
dayTextsSchema.index({ createdAt: 1 }, { expireAfterSeconds: TEXTS_KEPT_SECONDS });
dayTextsSchema.index({ member: 1, date: 1 });

export const StudyDayTexts = model<IDayTexts>('StudySyncDayTexts', dayTextsSchema);

let textIndexes: Promise<void> | null = null;

export const ensureTextIndexes = (): Promise<void> => {
  textIndexes ??= StudyDayTexts.createIndexes().then(
    () => undefined,
    (err) => {
      textIndexes = null;
      throw err;
    },
  );
  return textIndexes;
};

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
