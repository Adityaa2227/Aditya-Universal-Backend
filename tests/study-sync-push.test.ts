// StudySync notifications. The models and web-push are stubbed: nothing is really sent.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import webpush from 'web-push';
import { app } from '../src/app';
import { todayInIndia } from '../src/modules/study-sync/study-sync.dates';
import {
  StudyEntry,
  StudyMember,
  StudyPushSubscription,
  StudySentNotice,
  StudyVapidKeys,
} from '../src/modules/study-sync/study-sync.model';
import {
  dueReminderHour,
  notifyLogged,
  sendDueReminders,
} from '../src/modules/study-sync/study-sync.notifications';
import { sendToMembers } from '../src/modules/study-sync/study-sync.push';

const API = '/api/v1/study-sync';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1';
const KEYS = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
const token = jwt.sign({ pv: 1 }, 'study-test-secret', {
  subject: 'priyanka',
  audience: 'study-sync',
});
const auth: [string, string] = ['Authorization', `Bearer ${token}`];

type Row = Record<string, unknown>;
const query = <T>(value: T) => {
  const q = { select: () => q, lean: async () => value };
  return q as never;
};

let notices: Set<string>;
let marked: Row[];
let send: ReturnType<typeof vi.fn>;
let remove: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.restoreAllMocks();
  notices = new Set();
  marked = [];
  vi.spyOn(StudyMember, 'findOne').mockImplementation((() =>
    query({ passwordChangedAt: new Date(1) })) as never);
  vi.spyOn(StudyEntry, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyMember, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyPushSubscription, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyEntry, 'find').mockImplementation((() => query(marked)) as never);
  vi.spyOn(StudyEntry, 'findOneAndUpdate').mockImplementation((() =>
    query({ topics: ['SQL'] })) as never);
  vi.spyOn(StudyVapidKeys, 'updateOne').mockResolvedValue({} as never);
  vi.spyOn(StudyVapidKeys, 'findById').mockImplementation((() =>
    query({ publicKey: 'public-key', privateKey: 'private-key' })) as never);
  vi.spyOn(StudySentNotice, 'create').mockImplementation((async ({ _id }: { _id: string }) => {
    if (notices.has(_id)) throw Object.assign(new Error('duplicate'), { code: 11000 });
    notices.add(_id);
  }) as never);
  // One device per member.
  vi.spyOn(StudyPushSubscription, 'find').mockImplementation(((filter: {
    member: { $in: string[] };
  }) => query(filter.member.$in.map((m) => ({ endpoint: `${ENDPOINT}-${m}`, ...KEYS })))) as never);
  remove = vi.spyOn(StudyPushSubscription, 'deleteOne').mockResolvedValue({} as never) as never;
  send = vi.spyOn(webpush, 'sendNotification').mockResolvedValue({} as never) as never;
});

const sentTo = () => send.mock.calls.map((c) => (c[0] as { endpoint: string }).endpoint);
const payloads = () => send.mock.calls.map((c) => JSON.parse(c[1] as string));

describe('subscriptions', () => {
  it('needs a login', async () => {
    expect((await request(app).get(`${API}/push/public-key`)).status).toBe(401);
    expect((await request(app).post(`${API}/push/subscribe`)).status).toBe(401);
    expect((await request(app).delete(`${API}/push/subscribe`)).status).toBe(401);
  });

  it('returns only the public key', async () => {
    const res = await request(app)
      .get(`${API}/push/public-key`)
      .set(...auth);
    expect(res.body.data).toEqual({ publicKey: 'public-key' });
    expect(res.text).not.toContain('private-key');
    expect(StudyVapidKeys.updateOne).toHaveBeenCalledWith(
      { _id: 'vapid' },
      { $setOnInsert: expect.any(Object) },
      { upsert: true },
    );
  });

  it('saves a device for the logged-in member, and removes only their own', async () => {
    const save = vi.spyOn(StudyPushSubscription, 'updateOne').mockResolvedValue({} as never);
    const body = { endpoint: ENDPOINT, expirationTime: null, keys: KEYS };
    const res = await request(app)
      .post(`${API}/push/subscribe`)
      .set(...auth)
      .send(body);
    expect(res.status).toBe(200);
    expect(save.mock.calls[0].slice(0, 2)).toEqual([
      { endpoint: ENDPOINT },
      { $set: { member: 'priyanka', ...KEYS } },
    ]);

    await request(app)
      .delete(`${API}/push/subscribe`)
      .set(...auth)
      .send({ endpoint: ENDPOINT });
    expect(remove).toHaveBeenCalledWith({ endpoint: ENDPOINT, member: 'priyanka' });
  });

  it.each([
    'http://fcm.googleapis.com/x',
    'https://example.com/x',
    'https://127.0.0.1/x',
    'https://fcm.googleapis.com.evil.com/x',
    'https://fcm.googleapis.com:8443/x',
    'https://user@fcm.googleapis.com/x',
    'https://evilpush.apple.com.attacker.net/x',
  ])('refuses %s', async (endpoint) => {
    const res = await request(app)
      .post(`${API}/push/subscribe`)
      .set(...auth)
      .send({ endpoint, keys: KEYS });
    expect(res.status).toBe(400);
  });

  it.each([
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://web.push.apple.com/x',
    'https://wns2-bl2p.notify.windows.com/w/?token=x',
  ])('accepts %s', async (endpoint) => {
    vi.spyOn(StudyPushSubscription, 'updateOne').mockResolvedValue({} as never);
    const res = await request(app)
      .post(`${API}/push/subscribe`)
      .set(...auth)
      .send({ endpoint, keys: KEYS });
    expect(res.status).toBe(200);
  });
});

describe('when someone logs', () => {
  const save = (date: string, body: object) =>
    request(app)
      .patch(`${API}/entries/${date}`)
      .set(...auth)
      .send(body);

  it('tells the other two, once a day', async () => {
    await save(todayInIndia(), { dsa: 'fire' });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(sentTo()).toEqual([`${ENDPOINT}-aditya`, `${ENDPOINT}-anushka`]);
    expect(payloads()[0]).toEqual({
      title: 'Priyanka logged today: 🔥',
      body: 'Topics: SQL',
      url: '/',
      tag: `logged-priyanka-${todayInIndia()}`,
    });

    await notifyLogged('priyanka', todayInIndia(), 'clown', []);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('says nothing for a past day, or for topics alone', async () => {
    await save('2026-01-05', { dsa: 'fire' });
    await save(todayInIndia(), { topics: ['AI'] });
    expect(StudySentNotice.create).not.toHaveBeenCalled();
  });

  it('saves the entry even when pushing fails or hangs', async () => {
    send.mockReturnValue(new Promise(() => {}) as never);
    expect((await save(todayInIndia(), { dsa: 'fire' })).status).toBe(200);
    vi.spyOn(StudySentNotice, 'create').mockRejectedValue(new Error('database down') as never);
    expect((await save(todayInIndia(), { dsa: 'fire' })).status).toBe(200);
  });

  it('drops dead devices and survives other errors', async () => {
    send
      .mockRejectedValueOnce(Object.assign(new Error('gone'), { statusCode: 410 }) as never)
      .mockRejectedValueOnce(Object.assign(new Error('busy'), { statusCode: 500 }) as never);
    await expect(
      sendToMembers(['aditya', 'anushka'], { title: 't', body: 'b', url: '/', tag: 'x' }),
    ).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith({ endpoint: `${ENDPOINT}-aditya` });
  });
});

describe('reminders', () => {
  // 2026-03-10 at the given India time.
  const at = (time: string) => new Date(`2026-03-10T${time}:00+05:30`);

  it.each([
    ['09:59', null],
    ['10:00', 10],
    ['14:59', 10],
    ['21:00', 20],
    ['22:59', 22],
    ['23:00', null],
    ['00:30', null],
  ])('at %s the due reminder is %s', (time, hour) => {
    expect(dueReminderHour(at(time))).toBe(hour);
  });

  it('goes only to members who have not marked, once per time', async () => {
    marked = [
      { member: 'aditya', dsa: 'clown' },
      { member: 'priyanka', dsa: null },
    ];
    await sendDueReminders(at('15:05'));
    await sendDueReminders(at('15:06'));
    expect(sentTo()).toEqual([`${ENDPOINT}-priyanka`, `${ENDPOINT}-anushka`]);
  });

  it('sends only the latest missed one after waking late', async () => {
    await sendDueReminders(at('21:30'));
    expect([...notices]).toEqual([
      'reminder:aditya:2026-03-10:20',
      'reminder:priyanka:2026-03-10:20',
      'reminder:anushka:2026-03-10:20',
    ]);
  });
});
