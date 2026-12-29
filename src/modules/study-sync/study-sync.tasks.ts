// Personal tasks. Everyone sees them; only the owner changes them. They never touch the
// 🔥/🤡 mark, streaks, leaderboard or penalty jar.

import { isValidObjectId } from 'mongoose';
import { AppError } from '../../core/errors/AppError';
import { Username } from './study-sync.members';
import { IStudyTask, StudyTask } from './study-sync.model';
import { CreateTaskInput, UpdateTaskInput } from './study-sync.validation';

const MAX_PENDING = 50;
const DONE_SHOWN_MS = 7 * 24 * 60 * 60 * 1000;

type StoredTask = IStudyTask & { _id: unknown };

const view = (t: StoredTask) => ({
  id: String(t._id),
  member: t.member,
  title: t.title,
  dueDate: t.dueDate ?? null,
  dueTime: t.dueTime ?? null,
  done: t.done,
  doneAt: t.doneAt ?? null,
  createdAt: t.createdAt,
});

const tooMany = () =>
  AppError.badRequest(`You can have at most ${MAX_PENDING} pending tasks. Finish one first.`);

/** Counted after writing, so requests at once can't get past the limit. */
const overLimit = async (member: Username): Promise<boolean> =>
  (await StudyTask.countDocuments({ member, done: false })) > MAX_PENDING;

export const findTask = async (id: string): Promise<StoredTask> => {
  const task = isValidObjectId(id) ? await StudyTask.findById(id).lean() : null;
  if (!task) throw AppError.notFound('No such task');
  return task;
};

const ownTask = async (member: Username, id: string): Promise<StoredTask> => {
  const task = await findTask(id);
  if (task.member !== member) throw AppError.forbidden('You can only change your own tasks');
  return task;
};

export const listTasks = async (now = new Date()) => {
  const tasks = await StudyTask.find({
    $or: [{ done: false }, { doneAt: { $gte: new Date(now.getTime() - DONE_SHOWN_MS) } }],
  })
    .sort({ createdAt: 1 })
    .lean();
  return { tasks: tasks.map(view) };
};

export const createTask = async (member: Username, input: CreateTaskInput) => {
  const task = await StudyTask.create({
    member,
    title: input.title,
    dueDate: input.dueDate ?? null,
    dueTime: input.dueTime ?? null,
    remindFrom: new Date(),
  });
  if (await overLimit(member)) {
    await StudyTask.deleteOne({ _id: task._id });
    throw tooMany();
  }
  return view(task);
};

export const updateTask = async (member: Username, id: string, input: UpdateTaskInput) => {
  const task = await ownTask(member, id);
  const dueDate = input.dueDate !== undefined ? input.dueDate : (task.dueDate ?? null);
  // Removing the date removes the time with it.
  let dueTime = input.dueTime !== undefined ? input.dueTime : (task.dueTime ?? null);
  if (input.dueDate === null && input.dueTime === undefined) dueTime = null;
  if (dueTime && !dueDate) throw AppError.badRequest('A time needs a date');

  const changes: Partial<IStudyTask> = {};
  if (input.title !== undefined) changes.title = input.title;
  if (dueDate !== (task.dueDate ?? null) || dueTime !== (task.dueTime ?? null)) {
    Object.assign(changes, { dueDate, dueTime, remindFrom: new Date() });
  }
  if (input.done !== undefined && input.done !== task.done) {
    Object.assign(changes, { done: input.done, doneAt: input.done ? new Date() : null });
  }

  const updated = await StudyTask.findOneAndUpdate(
    { _id: id, member },
    { $set: changes },
    { new: true, runValidators: true },
  ).lean();
  if (!updated) throw AppError.notFound('No such task');
  if (changes.done === false && (await overLimit(member))) {
    await StudyTask.updateOne({ _id: id }, { $set: { done: true, doneAt: task.doneAt } });
    throw tooMany();
  }
  return view(updated);
};

export const deleteTask = async (member: Username, id: string): Promise<void> => {
  await ownTask(member, id);
  await StudyTask.deleteOne({ _id: id, member });
};
