// Tasks and their notifications. Models and web push are in-memory stand-ins.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import webpush from 'web-push';
import { app } from '../src/app';
import { signMemberToken } from '../src/modules/study-sync/study-sync.auth';
import { dueAt } from '../src/modules/study-sync/study-sync.deadline';
import {
  StudyEntry,
  StudyLeave,
  StudyMember,
  StudyPushSubscription,
  StudySentNotice,
  StudyTask,
  StudyVapidKeys,
} from '../src/modules/study-sync/study-sync.model';
import { sendTaskReminders } from '../src/modules/study-sync/study-sync.task-notices';

const API = '/api/v1/study-sync/tasks';

type Row = Record<string, any>;
let tasks: Row[];
let notices: Set<string>;
let leave: Row[];
let send: ReturnType<typeof vi.fn>;
let nextId: number;

const query = <T>(value: T) => {
  const q = { select: () => q, sort: () => q, lean: async () => value };
  return q as never;
};
const ist = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`);
const byId = (id: unknown) => tasks.find((t) => t._id === id);

const task = (over: Row = {}): Row => {
  nextId += 1;
  const row = {
    _id: nextId.toString(16).padStart(24, '0'),
    member: 'aditya',
    title: `Task ${nextId}`,
    dueDate: null,
    dueTime: null,
    done: false,
    doneAt: null,
    remindFrom: ist('2026-03-01', '12:00'),
    createdAt: ist('2026-03-01', '12:00'),
    ...over,
  };
  tasks.push(row);
  return row;
};

beforeEach(() => {
  vi.restoreAllMocks();
  tasks = [];
  notices = new Set();
  leave = [];
  nextId = 0;
  vi.spyOn(StudyTask, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyMember, 'findOne').mockImplementation((() =>
    query({ passwordChangedAt: new Date(0) })) as never);
  vi.spyOn(StudyTask, 'find').mockImplementation(((filter: Row) =>
    query(filter.done === false ? tasks.filter((t) => !t.done) : tasks)) as never);
  vi.spyOn(StudyTask, 'findById').mockImplementation(((id: string) =>
    query(byId(id) ?? null)) as never);
  vi.spyOn(StudyTask, 'create').mockImplementation((async (doc: Row) =>
    task({ ...doc, createdAt: new Date() })) as never);
  vi.spyOn(StudyTask, 'countDocuments').mockImplementation(
    (async (filter: Row) =>
      tasks.filter((t) => t.member === filter.member && !t.done).length) as never,
  );
  vi.spyOn(StudyTask, 'findOneAndUpdate').mockImplementation(((filter: Row, update: Row) =>
    query(Object.assign(byId(filter._id)!, update.$set))) as never);
  vi.spyOn(StudyTask, 'updateOne').mockImplementation((async (filter: Row, update: Row) =>
    Object.assign(byId(filter._id)!, update.$set)) as never);
  vi.spyOn(StudyTask, 'deleteOne').mockImplementation((async (filter: Row) => {
    tasks = tasks.filter((t) => t._id !== filter._id);
  }) as never);

  vi.spyOn(StudyEntry, 'find').mockImplementation((() => query([])) as never);
  vi.spyOn(StudyLeave, 'find').mockImplementation((() => query(leave)) as never);
  vi.spyOn(StudySentNotice, 'create').mockImplementation((async ({ _id }: Row) => {
    if (notices.has(_id)) throw Object.assign(new Error('duplicate'), { code: 11000 });
    notices.add(_id);
  }) as never);
  vi.spyOn(StudySentNotice, 'updateOne').mockImplementation((async ({ _id }: Row) => {
    if (notices.has(_id)) throw Object.assign(new Error('duplicate'), { code: 11000 });
    notices.add(_id);
  }) as never);
  vi.spyOn(StudySentNotice, 'find').mockImplementation((() => query([])) as never);
  vi.spyOn(StudySentNotice, 'deleteOne').mockResolvedValue({} as never);
  vi.spyOn(StudyPushSubscription, 'find').mockImplementation(((filter: Row) =>
    query(
      filter.member.$in.map((m: string) => ({ endpoint: m, p256dh: 'p', auth: 'a' })),
    )) as never);
  vi.spyOn(StudyVapidKeys, 'updateOne').mockResolvedValue({} as never);
  vi.spyOn(StudyVapidKeys, 'findById').mockImplementation((() =>
    query({ publicKey: 'p', privateKey: 'k' })) as never);
  send = vi.spyOn(webpush, 'sendNotification').mockResolvedValue({} as never) as never;
});

const sent = () =>
  send.mock.calls.map((c) => ({
    to: (c[0] as { endpoint: string }).endpoint,
    ...(JSON.parse(c[1] as string) as { title: string; body: string; tag: string }),
  }));
const as = (
  member: 'aditya' | 'priyanka',
  method: 'get' | 'post' | 'patch' | 'delete',
  path = '',
) =>
  request(app)
    [method](`${API}${path}`)
    .set('Authorization', `Bearer ${signMemberToken(member, new Date(0))}`);

describe('the task API', () => {
  it('adds, lists for everyone, finishes and deletes', async () => {
    const res = await as('aditya', 'post').send({ title: '  DP sheet  ' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      member: 'aditya',
      title: 'DP sheet',
      dueDate: null,
      dueTime: null,
      done: false,
      doneAt: null,
    });
    const { id } = res.body.data;
    expect((await as('priyanka', 'get')).body.data.tasks).toHaveLength(1);
    const done = await as('aditya', 'patch', `/${id}`).send({ done: true });
    expect(done.body.data.doneAt).toBeTruthy();
    expect((await as('aditya', 'delete', `/${id}`)).status).toBe(200);
    expect(tasks).toHaveLength(0);
  });

  it.each([
    [{ title: '   ' }],
    [{ title: 'x'.repeat(121) }],
    [{ title: 'a', dueTime: '10:00' }],
    [{ title: 'a', dueDate: '2026-02-30' }],
    [{ title: 'a', dueDate: '2026-03-01', dueTime: '24:00' }],
    [{ title: 'a', member: 'priyanka' }],
  ])('refuses %j', async (body) => {
    expect((await as('aditya', 'post').send(body)).status).toBe(400);
  });

  it('keeps time and date together', async () => {
    const t = task({ dueDate: '2026-03-10', dueTime: '18:00' });
    const cleared = await as('aditya', 'patch', `/${t._id}`).send({ dueDate: null });
    expect(cleared.body.data).toMatchObject({ dueDate: null, dueTime: null });
    expect((await as('aditya', 'patch', `/${t._id}`).send({ dueTime: '10:00' })).status).toBe(400);
  });

  it('lets only the owner change a task', async () => {
    const t = task();
    expect((await as('priyanka', 'patch', `/${t._id}`).send({ done: true })).status).toBe(403);
    expect((await as('priyanka', 'delete', `/${t._id}`)).status).toBe(403);
    expect((await as('aditya', 'delete', `/${'f'.repeat(24)}`)).status).toBe(404);
    expect((await as('aditya', 'delete', '/nonsense')).status).toBe(404);
  });

  it('allows 50 pending each', async () => {
    for (let i = 0; i < 50; i += 1) task();
    const finished = task({ done: true, doneAt: new Date() });
    expect((await as('aditya', 'post').send({ title: 'one more' })).status).toBe(400);
    expect((await as('aditya', 'patch', `/${finished._id}`).send({ done: false })).status).toBe(
      400,
    );
    expect(tasks.filter((t) => !t.done)).toHaveLength(50);
    expect((await as('priyanka', 'post').send({ title: 'mine' })).status).toBe(201);
  });
});

describe('a friend’s reminder', () => {
  it('names the sender and the task, four times an hour at most', async () => {
    const t = task({ title: 'Mock {name} $& interview' });
    for (let i = 0; i < 4; i += 1) {
      expect((await as('priyanka', 'post', `/${t._id}/remind`)).body.data).toEqual({ sent: true });
    }
    const fifth = await as('priyanka', 'post', `/${t._id}/remind`);
    expect(fifth.status).toBe(429);
    expect(sent()[0].to).toBe('aditya');
    expect(sent()[0].body).toContain('Mock {name} $& interview');
    expect(`${sent()[0].title} ${sent()[0].body}`).toContain('Priyanka');
    // The same allowance as a plain nudge.
    const nudge = await request(app)
      .post('/api/v1/study-sync/nudge/aditya')
      .set('Authorization', `Bearer ${signMemberToken('priyanka', new Date(0))}`);
    expect(nudge.status).toBe(429);
  });

  it('is only for a friend’s pending task', async () => {
    expect((await as('aditya', 'post', `/${task()._id}/remind`)).status).toBe(400);
    const done = task({ done: true });
    expect((await as('priyanka', 'post', `/${done._id}/remind`)).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('automatic notifications', () => {
  it('puts deadlines on the study day', () => {
    expect(dueAt('2026-03-10', null)).toEqual(ist('2026-03-11', '05:00'));
    expect(dueAt('2026-03-10', '02:00')).toEqual(ist('2026-03-11', '02:00'));
    expect(dueAt('2026-03-10', '05:00')).toEqual(ist('2026-03-10', '05:00'));
  });

  it('rounds up at 10 AM: overdue, then due today, then the oldest undated', async () => {
    task({ title: 'Undated' });
    task({ title: 'Today', dueDate: '2026-03-10' });
    task({ title: 'Late', dueDate: '2026-03-08' });
    await sendTaskReminders(ist('2026-03-10', '09:59'));
    expect(send).not.toHaveBeenCalled();
    await sendTaskReminders(ist('2026-03-10', '10:00'));
    await sendTaskReminders(ist('2026-03-10', '10:01'));
    expect(sent()).toHaveLength(1);
    expect(sent()[0].title).toContain('3');
    expect(sent()[0].body).toContain('Overdue: Late • Aaj due: Today • Pending: Undated');
  });

  it('sends nothing with nothing pending, or for a task added after 10', async () => {
    task({ done: true });
    await sendTaskReminders(ist('2026-03-10', '10:00'));
    task({ createdAt: ist('2026-03-10', '15:00') });
    await sendTaskReminders(ist('2026-03-10', '15:01'));
    expect(send).not.toHaveBeenCalled();
  });

  /** Runs at each time and returns the deadline notices sent. */
  const deadlines = async (...times: [string, string][]) => {
    for (const [date, time] of times) await sendTaskReminders(ist(date, time));
    return sent().filter((s) => !s.tag.startsWith('task-daily'));
  };

  it('warns at 7 PM the evening before and 2 hours ahead, once each', async () => {
    task({ dueDate: '2026-03-10', dueTime: '21:00' });
    expect(await deadlines(['2026-03-09', '18:59'])).toHaveLength(0);
    expect(await deadlines(['2026-03-09', '19:00'], ['2026-03-09', '19:01'])).toHaveLength(1);
    expect(await deadlines(['2026-03-10', '18:59'])).toHaveLength(1);
    const all = await deadlines(['2026-03-10', '19:00'], ['2026-03-10', '19:01']);
    expect(all).toHaveLength(2);
    expect(all[1].body).toContain('21:00');
  });

  it('shares one notification for the same deadline', async () => {
    task({ title: 'A', dueDate: '2026-03-10' });
    task({ title: 'B', dueDate: '2026-03-10' });
    const [only, ...rest] = await deadlines(['2026-03-09', '19:00']);
    expect(only.body).toContain('A +1 aur');
    expect(rest).toHaveLength(0);
  });

  it('moves a reminder out of the quiet hours to just before them', async () => {
    task({ dueDate: '2026-03-10', dueTime: '08:00', remindFrom: ist('2026-03-09', '20:00') });
    expect(await deadlines(['2026-03-10', '02:54'])).toHaveLength(0);
    expect(await deadlines(['2026-03-10', '02:55'])).toHaveLength(1);
    expect(await deadlines(['2026-03-10', '06:00'])).toHaveLength(1);
  });

  it('starts over when the deadline changes, and stops when done', async () => {
    const t = task({ dueDate: '2026-03-10' });
    await deadlines(['2026-03-09', '19:00']);
    Object.assign(t, { dueDate: '2026-03-12', remindFrom: ist('2026-03-09', '20:00') });
    expect(await deadlines(['2026-03-11', '19:00'])).toHaveLength(2);
    Object.assign(t, { dueDate: '2026-03-20', done: true });
    expect(await deadlines(['2026-03-19', '19:00'])).toHaveLength(2);
  });

  it('on a day off skips the round-up but keeps deadline reminders', async () => {
    leave = [{ _id: 'x', member: 'aditya', dates: ['2026-03-10'] }];
    task({ dueDate: '2026-03-10', dueTime: '14:00' });
    await sendTaskReminders(ist('2026-03-10', '12:00'));
    expect(sent().map((s) => s.tag.split('-')[1])).toEqual(['soon']);
  });
});
