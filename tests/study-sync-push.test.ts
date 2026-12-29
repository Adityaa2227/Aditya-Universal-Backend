// StudySync notifications. The models and web-push are stubbed: nothing is really sent.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import webpush from 'web-push';
import { app } from '../src/app';
import { todayInIndia } from '../src/modules/study-sync/study-sync.dates';
import {
  StudyDayTexts,
  StudyEntry,
  StudyMember,
  StudyPushSubscription,
  StudySentNotice,
  StudyVapidKeys,
  StudyLeave,
} from '../src/modules/study-sync/study-sync.model';
import {
  dueReminderHour,
  notifyLogged,
  sendDueReminders,
  sendWeeklyResult,
  weeklyResult,
  sendNudge,
} from '../src/modules/study-sync/study-sync.notifications';
import {
  FRIEND_LOGGED_TEXTS,
  LOG_HOURS,
  REMINDER_TEXTS,
} from '../src/modules/study-sync/study-sync.messages';
import { PENALTY_PER_MISSED } from '../src/modules/study-sync/study-sync.stats';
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
let lastTitle: string | undefined;
let marked: Row[];
let send: ReturnType<typeof vi.fn>;
let remove: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.restoreAllMocks();
  notices = new Set();
  lastTitle = undefined;
  vi.spyOn(StudyDayTexts, 'findById').mockImplementation((() => query(null)) as never);
  vi.spyOn(StudySentNotice, 'findOne').mockImplementation((() => {
    const q = { sort: () => q, lean: async () => (lastTitle ? { title: lastTitle } : null) };
    return q;
  }) as never);
  vi.spyOn(StudySentNotice, 'updateOne').mockResolvedValue({} as never);
  marked = [];
  vi.spyOn(StudyMember, 'findOne').mockImplementation((() =>
    query({ passwordChangedAt: new Date(1) })) as never);
  vi.spyOn(StudyEntry, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyMember, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyPushSubscription, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyEntry, 'find').mockImplementation((() => query(marked)) as never);
  vi.spyOn(StudyLeave, 'find').mockImplementation((() => query([])) as never);
  vi.spyOn(StudyLeave, 'updateOne').mockResolvedValue({} as never);
  vi.spyOn(StudyEntry, 'findOne').mockImplementation((() => query(null)) as never);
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

  it('pushes the others to log, naming the friend, once a day', async () => {
    await save(todayInIndia(), { dsa: 'fire' });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(sentTo().sort()).toEqual([`${ENDPOINT}-aditya`, `${ENDPOINT}-anushka`]);
    for (const payload of payloads()) {
      expect(payload.body).toContain('Priyanka ne');
      expect(payload.tag).toBe(`logged-priyanka-${todayInIndia()}`);
    }

    await notifyLogged('priyanka', todayInIndia(), 'clown', []);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('tells the last one left, and only cheers to whoever has logged', async () => {
    marked = [{ member: 'aditya', dsa: 'fire' }];
    await notifyLogged('priyanka', '2026-03-10', 'fire', ['SQL']);
    const byDevice = Object.fromEntries(sentTo().map((e, i) => [e, payloads()[i]]));
    expect(byDevice[`${ENDPOINT}-aditya`]).toMatchObject({
      title: 'Priyanka ne bhi log kar diya 🔥',
      body: 'Topics: SQL',
    });
    expect(byDevice[`${ENDPOINT}-anushka`].title).toBe('Sirf tumhara log baaki hai 😬');
  });

  it('does not mention the mark when a friend marks clown', async () => {
    await notifyLogged('aditya', '2026-03-10', 'clown', []);
    expect(send).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(payloads())).not.toContain('🤡');
    for (const text of FRIEND_LOGGED_TEXTS) expect(text.body).toContain('{name}');
  });

  it('does not notify again when a cleared log is marked a second time the same day', async () => {
    await save(todayInIndia(), { dsa: 'fire' });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    await save(todayInIndia(), { dsa: null, topics: [], hours: null });
    expect(send).toHaveBeenCalledTimes(2); // clearing never notifies

    await save(todayInIndia(), { dsa: 'fire' });
    expect(send).toHaveBeenCalledTimes(2); // same day already claimed, so no second round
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
    ).resolves.toBe(0);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith({ endpoint: `${ENDPOINT}-aditya` });
  });
});

describe('reminders', () => {
  // The study day of 10 March runs to 5 AM on the 11th.
  const at = (time: string, day = 10) => new Date(`2026-03-${day}T${time}:00+05:30`);

  it.each([
    ['10:59', 10, null],
    ['11:00', 10, 11],
    ['13:00', 10, 13],
    ['17:59', 10, 16],
    ['18:00', 10, 18],
    ['20:00', 10, 20],
    ['21:59', 10, 20],
    ['22:00', 10, 22],
    ['23:00', 10, 23],
    ['23:59', 10, 23],
    ['00:00', 11, 0],
    ['00:59', 11, 0],
    ['01:00', 11, 1],
    ['01:59', 11, 1],
    ['02:00', 11, 2],
    ['02:59', 11, 2],
    ['03:00', 11, null],
    ['05:00', 11, null],
  ])('at %s on the %ith the due reminder is %s', (time, day, hour) => {
    expect(dueReminderHour(at(time, day))).toBe(hour);
  });

  it('goes only to members who have not marked, once per time', async () => {
    marked = [
      { member: 'aditya', dsa: 'clown' },
      { member: 'priyanka', dsa: null },
    ];
    await sendDueReminders(at('17:05'));
    await sendDueReminders(at('17:06'));
    expect(sentTo()).toEqual([`${ENDPOINT}-priyanka`, `${ENDPOINT}-anushka`]);
  });

  it('counts 2 AM as the previous study day, skipping earlier missed ones', async () => {
    await sendDueReminders(at('02:30', 11));
    expect([...notices]).toEqual([
      'reminder:aditya:2026-03-10:2',
      'reminder:priyanka:2026-03-10:2',
      'reminder:anushka:2026-03-10:2',
    ]);
    expect(StudyEntry.find).toHaveBeenCalledWith({ date: '2026-03-10' });
  });

  it('never repeats the title a member got last', async () => {
    await sendDueReminders(at('11:00'));
    const first = payloads()[0].title as string;
    notices.clear();
    send.mockClear();
    lastTitle = first;
    await sendDueReminders(at('11:00'));
    expect(payloads()[0].title).not.toBe(first);
  });

  it('asks to log at night, with a different text each time', async () => {
    for (const [time, day] of [
      ['22:00', 10],
      ['23:00', 10],
      ['00:00', 11],
      ['01:00', 11],
      ['02:00', 11],
    ] as const) {
      await sendDueReminders(at(time, day));
    }
    expect(send).toHaveBeenCalledTimes(15); // five times, three members
    const mine = payloads().filter((_, i) => i % 3 === 0);
    expect(new Set(mine.map((p) => p.title)).size).toBe(5);
    for (const hour of LOG_HOURS) {
      for (const text of REMINDER_TEXTS[hour]) expect(text.body.toLowerCase()).toContain('log');
    }
    const night = JSON.stringify(LOG_HOURS.map((h) => REMINDER_TEXTS[h]));
    expect(night).toContain(`₹${PENALTY_PER_MISSED}`);
  });

  it('has about 40 different texts, each asking for the log', () => {
    const all = Object.values(REMINDER_TEXTS).flat();
    expect(all.length).toBeGreaterThanOrEqual(40);
    expect(new Set(all.map((t) => t.title)).size).toBe(all.length);
    for (const text of all) expect(text.body.toLowerCase()).toContain('log');
  });
});

describe('nudge', () => {
  let cooldowns: Set<string>;

  beforeEach(() => {
    cooldowns = new Set();
    vi.spyOn(StudySentNotice, 'updateOne').mockImplementation((async ({ _id }: { _id: string }) => {
      if (cooldowns.has(_id)) throw Object.assign(new Error('duplicate'), { code: 11000 });
      cooldowns.add(_id);
    }) as never);
    vi.spyOn(StudySentNotice, 'deleteOne').mockImplementation((async ({ _id }: { _id: string }) => {
      cooldowns.delete(_id);
    }) as never);
  });

  beforeEach(() => {
    vi.spyOn(StudySentNotice, 'find').mockImplementation((() =>
      query([{ at: new Date(Date.now() - 45.5 * 60 * 1000) }])) as never);
  });

  const nudge = (to: string) =>
    request(app)
      .post(`${API}/nudge/${to}`)
      .set(...auth);

  it('needs a login', async () => {
    expect((await request(app).post(`${API}/nudge/aditya`)).status).toBe(401);
  });

  it('allows four an hour, each with its own text and tag', async () => {
    for (let i = 0; i < 4; i += 1) {
      expect((await nudge('aditya')).body.data).toEqual({ sent: true });
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const fifth = await nudge('aditya');
    expect(fifth.status).toBe(429);
    expect(fifth.body.error.message).toBe(
      'You can nudge Aditya 4 times an hour. Try again in about 15 minutes.',
    );
    expect(send).toHaveBeenCalledTimes(4);
    for (const key of ['title', 'body', 'tag']) {
      expect(new Set(payloads().map((p) => p[key])).size).toBe(4);
    }
    for (const payload of payloads()) expect(payload.body).toContain('Priyanka');
    // Another friend has their own allowance.
    expect((await nudge('anushka')).status).toBe(200);
  });

  it('can’t be slipped past by requests arriving together', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => nudge('aditya')));
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 429, 429]);
  });

  it('does not count a nudge that reached no device', async () => {
    send.mockRejectedValueOnce(Object.assign(new Error('busy'), { statusCode: 500 }) as never);
    expect((await nudge('aditya')).body.data).toEqual({ sent: false });
    vi.spyOn(StudyPushSubscription, 'find').mockImplementationOnce((() => query([])) as never);
    expect((await nudge('aditya')).body.data).toEqual({ sent: false });
    expect((await nudge('aditya')).body.data).toEqual({ sent: true });
    expect(cooldowns.size).toBe(1);
  });

  it('refuses yourself and unknown names', async () => {
    expect((await nudge('priyanka')).status).toBe(400);
    expect((await nudge('mallory')).status).toBe(404);
  });
});

describe('weekly winner', () => {
  it('names the winner and the clown, sharing ties', () => {
    expect(weeklyResult({ aditya: 3, priyanka: 6, anushka: 4 })).toEqual({
      title: '🏆 Week ka winner: Priyanka (6 🔥)',
      body: '🤡 Week ka clown: Aditya (3 🔥). Agle hafte badla lo!',
    });
    expect(weeklyResult({ aditya: 5, priyanka: 5, anushka: 1 }).title).toBe(
      '🏆 Week ka winner: Aditya & Priyanka (5 🔥)',
    );
    expect(weeklyResult({ aditya: 4, priyanka: 4, anushka: 4 }).body).not.toContain('clown');
    expect(weeklyResult({ aditya: 0, priyanka: 0, anushka: 0 }).title).toContain('koi winner nahi');
  });

  // 9 March 2026 is a Monday.
  const at = (day: string, time: string) => new Date(`2026-03-${day}T${time}:00+05:30`);

  it('goes to all three once, about Monday to Sunday', async () => {
    marked = [{ member: 'aditya', dsa: 'fire' }];
    await sendWeeklyResult(at('09', '12:00'));
    await sendWeeklyResult(at('09', '23:59'));
    expect(send).toHaveBeenCalledTimes(3);
    expect(StudyEntry.find).toHaveBeenCalledWith({
      date: { $gte: '2026-03-02', $lte: '2026-03-08' },
    });
  });

  it.each([
    ['09', '11:59'],
    ['10', '00:00'],
    ['10', '04:00'],
    ['10', '12:00'],
    ['08', '12:00'],
  ])('sends nothing on March %s at %s', async (day, time) => {
    marked = [{ member: 'aditya', dsa: 'fire' }];
    await sendWeeklyResult(at(day, time));
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing for a week with no entries', async () => {
    await sendWeeklyResult(at('09', '13:00'));
    expect(send).not.toHaveBeenCalled();
    expect(notices.size).toBe(0);
  });
});

describe('on a day off', () => {
  const day = (date: string) => [{ _id: 'x', member: 'anushka', dates: [date] }];
  const takeDay = (date: string) =>
    vi.spyOn(StudyLeave, 'find').mockImplementation((() => query(day(date))) as never);

  it('sends no reminder', async () => {
    takeDay('2026-03-10');
    await sendDueReminders(new Date('2026-03-10T23:00:00+05:30'));
    expect(sentTo()).toEqual([`${ENDPOINT}-aditya`, `${ENDPOINT}-priyanka`]);
  });

  it('sends no hurry-up, and does not claim everyone else has logged', async () => {
    takeDay('2026-03-10');
    marked = [{ member: 'priyanka', dsa: 'fire' }];
    await notifyLogged('priyanka', '2026-03-10', 'fire', []);
    expect(sentTo()).toEqual([`${ENDPOINT}-aditya`]);
    expect(FRIEND_LOGGED_TEXTS.map((t) => t.title)).toContain(payloads()[0].title);
  });

  it('turns a nudge away without using one', async () => {
    takeDay(todayInIndia());
    await expect(sendNudge('aditya', 'anushka')).rejects.toThrow('on a day off');
    expect(send).not.toHaveBeenCalled();
    expect(StudySentNotice.create).not.toHaveBeenCalled();
  });

  it('is left out of the weekly comparison', () => {
    const fires = { aditya: 4, priyanka: 3, anushka: 3 };
    // 3 of 3 days beats 4 of 7.
    const result = weeklyResult(fires, { anushka: 4 });
    expect(result.title).toContain('Anushka (3 🔥)');
    expect(result.body).toContain('Priyanka (3 🔥)');
    // A whole week off: neither winner nor clown.
    expect(weeklyResult({ aditya: 5, priyanka: 2, anushka: 0 }, { anushka: 7 }).body).toContain(
      'Priyanka',
    );
  });
});
