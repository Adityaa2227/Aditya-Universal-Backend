// StudySync tests. No database: the two models are replaced with an in-memory store,
// and vitest.config.ts points MongoDB at an unreachable address anyway.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { app } from '../src/app';
import { env } from '../src/config/env';
import {
  addDays,
  todayInIndia,
  isRealDate,
  monthRange,
} from '../src/modules/study-sync/study-sync.dates';
import { StudyEntry, StudyMember, StudyLeave } from '../src/modules/study-sync/study-sync.model';
import { buildSummary, streaks } from '../src/modules/study-sync/study-sync.stats';

const API = '/api/v1/study-sync';
const CHANGED = new Date('2026-01-01T00:00:00Z');
const PASSWORD = 'test-only-password';

type Row = Record<string, unknown>;
let entries: Row[] = [];
let passwordHash = '';

/** The parts of a Mongoose query the service chains. */
const query = <T>(value: T) => {
  const q = { select: () => q, sort: () => q, lean: async () => value };
  return q as never;
};

beforeAll(async () => {
  passwordHash = await bcrypt.hash(PASSWORD, 4);
});

beforeEach(() => {
  entries = [];
  vi.restoreAllMocks();
  vi.spyOn(StudyMember, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyEntry, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyMember, 'findOne').mockImplementation(((filter: Row) =>
    query({ username: filter.username, passwordHash, passwordChangedAt: CHANGED })) as never);
  vi.spyOn(StudyEntry, 'find').mockImplementation((() => query(entries)) as never);
  vi.spyOn(StudyLeave, 'find').mockImplementation((() => query([])) as never);
  vi.spyOn(StudyLeave, 'updateOne').mockResolvedValue({} as never);
  vi.spyOn(StudyMember, 'find').mockImplementation((() => query([])) as never);
  vi.spyOn(StudyEntry, 'findOne').mockImplementation(((filter: Row) =>
    query(
      entries.find((e) => e.member === filter.member && e.date === filter.date) ?? null,
    )) as never);
  vi.spyOn(StudyEntry, 'findOneAndUpdate').mockImplementation(((
    filter: Row,
    update: { $set: Row; $min?: { firstMarkedAt: Date } },
  ) => {
    let row = entries.find((e) => e.member === filter.member && e.date === filter.date);
    if (!row) {
      row = { ...filter, dsa: null, topics: [], hours: null };
      entries.push(row);
    }
    Object.assign(row, update.$set);
    const stamp = update.$min?.firstMarkedAt;
    if (stamp && (!row.firstMarkedAt || stamp < (row.firstMarkedAt as Date))) {
      row.firstMarkedAt = stamp;
    }
    return query(row);
  }) as never);
});

afterAll(() => vi.restoreAllMocks());

const login = async (username: string): Promise<string> => {
  const res = await request(app).post(`${API}/auth/login`).send({ username, password: PASSWORD });
  return res.body.data.token as string;
};

const bearer = (token: string): [string, string] => ['Authorization', `Bearer ${token}`];

const patch = async (username: string, date: string, body: object) =>
  request(app)
    .patch(`${API}/entries/${date}`)
    .set(...bearer(await login(username)))
    .send(body);

const entry = (
  member: 'aditya' | 'priyanka' | 'anushka',
  date: string,
  dsa: 'fire' | 'clown' | null,
  hours: number | null = null,
  topics: string[] = [],
) => ({ member, date, dsa, hours, topics });

describe('indexes', () => {
  it('declares one unique entry per member per date', () => {
    expect(StudyEntry.schema.indexes()).toContainEqual([
      { member: 1, date: 1 },
      expect.objectContaining({ unique: true }),
    ]);
    expect(StudyMember.schema.indexes()).toContainEqual([
      { username: 1 },
      expect.objectContaining({ unique: true }),
    ]);
  });

  // Order matters: this is the first write of the run, before the indexes are cached.
  it('creates them before the first write, and retries if that fails', async () => {
    const create = vi
      .spyOn(StudyEntry, 'createIndexes')
      .mockRejectedValueOnce(new Error('index build failed') as never)
      .mockResolvedValue(undefined as never);

    expect((await patch('aditya', '2026-01-05', { dsa: 'fire' })).status).toBe(500);
    expect(StudyEntry.findOneAndUpdate).not.toHaveBeenCalled();

    expect((await patch('aditya', '2026-01-05', { dsa: 'fire' })).status).toBe(200);
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe('login and access', () => {
  it('logs a member in, ignoring the username’s case', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({ username: ' Priyanka ', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ username: 'priyanka', name: 'Priyanka' });
    const me = await request(app)
      .get(`${API}/auth/me`)
      .set(...bearer(res.body.data.token));
    expect(me.body.data).toEqual({ username: 'priyanka', name: 'Priyanka' });
  });

  it('rejects a wrong password', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({ username: 'anushka', password: 'nope' });
    expect(res.status).toBe(401);
  });

  const register = (username: string, password = PASSWORD) =>
    request(app).post(`${API}/auth/register`).send({ username, password });

  it('lets a member create their account and logs them in', async () => {
    const save = vi
      .spyOn(StudyMember, 'updateOne')
      .mockResolvedValue({ upsertedCount: 1 } as never);
    const res = await register(' Anushka ');
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ username: 'anushka', name: 'Anushka' });
    expect(res.body.data.token).toBeTruthy();
    // Insert only, and never the plain password.
    const [filter, update] = save.mock.calls[0] as unknown as [Row, Record<string, Row>];
    expect(filter).toEqual({ username: 'anushka' });
    expect(Object.keys(update)).toEqual(['$setOnInsert']);
    expect(JSON.stringify(update)).not.toContain(PASSWORD);
  });

  it('never overwrites an existing account', async () => {
    vi.spyOn(StudyMember, 'updateOne').mockResolvedValue({ upsertedCount: 0 } as never);
    const res = await register('aditya');
    expect(res.status).toBe(409);
    expect(res.body.data).toBeUndefined();
  });

  it('refuses other names and bad passwords', async () => {
    const save = vi.spyOn(StudyMember, 'updateOne');
    for (const res of [
      await register('mallory'),
      await register('aditya', 'short'),
      await register('aditya', 'x'.repeat(73)),
    ]) {
      expect(res.status).toBe(400);
    }
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ['get', '/auth/me'],
    ['get', '/members'],
    ['get', '/entries'],
    ['patch', '/entries/2026-01-05'],
    ['get', '/month'],
    ['get', '/summary'],
  ] as const)('%s %s without a token -> 401', async (method, path) => {
    expect((await request(app)[method](API + path)).status).toBe(401);
  });

  it('rejects tokens that were not issued by this module', async () => {
    const pv = CHANGED.getTime();
    const forged = [
      jwt.sign({ pv }, 'wrong-secret', { subject: 'aditya', audience: 'study-sync' }),
      jwt.sign({ pv }, 'study-test-secret', { subject: 'aditya' }), // no audience
      jwt.sign({ pv }, 'study-test-secret', { subject: 'mallory', audience: 'study-sync' }),
      jwt.sign({ pv: pv - 1 }, 'study-test-secret', {
        subject: 'aditya',
        audience: 'study-sync',
      }), // issued before a password change
    ];
    for (const token of forged) {
      const res = await request(app)
        .get(`${API}/entries`)
        .set(...bearer(token));
      expect(res.status).toBe(401);
    }
  });

  it('falls back to the portfolio secret, without sharing logins with the portfolio', async () => {
    const own = env.STUDYSYNC_JWT_SECRET;
    env.STUDYSYNC_JWT_SECRET = undefined;
    try {
      const token = await login('aditya');
      expect(() => jwt.verify(token, 'test-secret')).not.toThrow();
      const mine = await request(app)
        .get(`${API}/auth/me`)
        .set(...bearer(token));
      expect(mine.status).toBe(200);

      const onPortfolio = await request(app)
        .get('/api/v1/portfolio/contact')
        .set(...bearer(token));
      expect(onPortfolio.status).toBe(401);

      const portfolioToken = jwt.sign({ id: '000000000000000000000000', pv: 0 }, 'test-secret');
      const onStudySync = await request(app)
        .get(`${API}/auth/me`)
        .set(...bearer(portfolioToken));
      expect(onStudySync.status).toBe(401);
    } finally {
      env.STUDYSYNC_JWT_SECRET = own;
    }
  });

  it('answers 503 for this module only when there is no secret at all', async () => {
    const own = env.STUDYSYNC_JWT_SECRET;
    const portfolio = env.PORTFOLIO_JWT_SECRET;
    env.STUDYSYNC_JWT_SECRET = '';
    env.PORTFOLIO_JWT_SECRET = '';
    try {
      const res = await request(app).post(`${API}/auth/login`).send({});
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect((await request(app).get('/api/v1/form-filler/providers')).status).toBe(200);
    } finally {
      env.STUDYSYNC_JWT_SECRET = own;
      env.PORTFOLIO_JWT_SECRET = portfolio;
    }
  });
});

describe('entries', () => {
  it('changes only the caller’s own entry', async () => {
    await patch('aditya', '2026-01-05', { dsa: 'fire' });
    await patch('anushka', '2026-01-05', { dsa: 'clown' });
    expect(entries.map((e) => [e.member, e.dsa])).toEqual([
      ['aditya', 'fire'],
      ['anushka', 'clown'],
    ]);
  });

  it('refuses a body that names a member', async () => {
    const res = await patch('anushka', '2026-01-05', { member: 'aditya', dsa: 'clown' });
    expect(res.status).toBe(400);
    expect(entries).toHaveLength(0);
  });

  it('adding topics or hours leaves the DSA mark alone', async () => {
    await patch('aditya', '2026-01-05', { dsa: 'fire' });
    const res = await patch('aditya', '2026-01-05', { topics: ['System design'], hours: 3 });
    expect(res.body.data).toMatchObject({ dsa: 'fire', topics: ['System design'], hours: 3 });
  });

  it.each([
    ['2026-02-30', { dsa: 'fire' }],
    ['2026-1-5', { dsa: 'fire' }],
    ['2026-01-05', {}],
    ['2026-01-05', { dsa: 'ok' }],
    ['2026-01-05', { hours: 25 }],
    ['2026-01-05', { topics: [''] }],
    ['2999-01-01', { dsa: 'fire' }],
    ['2999-01-01', { hours: 1 }],
  ])('rejects %s %o', async (date, body) => {
    expect((await patch('aditya', date, body)).status).toBe(400);
  });

  it('records the first mark by the server’s clock, and keeps it', async () => {
    await patch('aditya', '2026-01-05', { topics: ['AI'] });
    expect(entries[0].firstMarkedAt).toBeUndefined();

    await patch('aditya', '2026-01-05', { dsa: 'fire' });
    const first = entries[0].firstMarkedAt;
    expect(first).toBeInstanceOf(Date);

    await patch('aditya', '2026-01-05', { dsa: null });
    await new Promise((resolve) => setTimeout(resolve, 3));
    await patch('aditya', '2026-01-05', { dsa: 'clown' });
    expect(entries[0].firstMarkedAt).toEqual(first);

    const forged = { dsa: 'fire', firstMarkedAt: '2026-01-05T06:00:00Z' };
    expect((await patch('aditya', '2026-01-06', forged)).status).toBe(400);
  });

  it('keeps the creation time of a mark saved before this was recorded', async () => {
    const createdAt = new Date('2026-01-05T12:00:00Z');
    entries = [{ member: 'aditya', date: '2026-01-05', dsa: 'fire', topics: [], createdAt }];
    await patch('aditya', '2026-01-05', { dsa: null });
    expect(entries[0].firstMarkedAt).toEqual(createdAt);
  });

  it('keeps a late mark late when the day is edited again', async () => {
    // Topics added while the day was open, then marked after it ended.
    const createdAt = new Date('2026-01-05T12:00:00Z');
    entries = [{ member: 'aditya', date: '2026-01-05', dsa: null, topics: ['AI'], createdAt }];
    await patch('aditya', '2026-01-05', { dsa: 'fire' });
    const late = entries[0].firstMarkedAt as Date;
    expect(late.getTime()).toBeGreaterThan(createdAt.getTime());

    await patch('aditya', '2026-01-05', { hours: 2 });
    expect(entries[0].firstMarkedAt).toEqual(late);
  });

  it('allows planning topics for a future date', async () => {
    expect((await patch('aditya', '2999-01-01', { topics: ['AI'] })).status).toBe(200);
  });

  it('clears a mistaken log back to blank, for today and for a past day, without `leave`', async () => {
    await patch('aditya', todayInIndia(), { dsa: 'fire', hours: 2, topics: ['SQL'] });
    const clearedToday = await patch('aditya', todayInIndia(), { dsa: null, topics: [], hours: null });
    expect(clearedToday.status).toBe(200);
    expect(clearedToday.body.data).toMatchObject({ dsa: null, topics: [], hours: null });

    await patch('aditya', '2026-01-05', { dsa: 'fire', hours: 3, topics: ['DP'] });
    const clearedPast = await patch('aditya', '2026-01-05', { dsa: null, topics: [], hours: null });
    expect(clearedPast.status).toBe(200);
    expect(clearedPast.body.data).toMatchObject({ dsa: null, topics: [], hours: null });
  });

  it('saves a free-text note alongside the mark, keeping line breaks, for today and a past day', async () => {
    const note = 'Arrays revise kiya\nLinked list half done';
    const res = await patch('aditya', todayInIndia(), { dsa: 'fire', note });
    expect(res.status).toBe(200);
    expect(res.body.data.note).toBe(note);

    const past = await patch('aditya', '2026-01-05', { note: '  trimmed at the ends  ' });
    expect(past.status).toBe(200);
    expect(past.body.data.note).toBe('trimmed at the ends');
  });

  it('a note on its own never sets the DSA mark, so it can’t count as logging the day', async () => {
    const res = await patch('aditya', todayInIndia(), { note: 'Just notes, no mark yet' });
    expect(res.status).toBe(200);
    expect(res.body.data.dsa).toBeNull();
  });

  it('null clears a saved note, independently of the DSA mark', async () => {
    await patch('aditya', '2026-01-05', { dsa: 'fire', note: 'some notes' });
    const cleared = await patch('aditya', '2026-01-05', { note: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data).toMatchObject({ dsa: 'fire', note: null });
  });

  it('rejects a note over 1000 characters', async () => {
    const res = await patch('aditya', '2026-01-05', { note: 'x'.repeat(1001) });
    expect(res.status).toBe(400);
  });

  it('limits and orders the date range', async () => {
    const token = await login('aditya');
    for (const q of ['from=2026-02-01&to=2026-01-01', 'from=2020-01-01&to=2026-01-01']) {
      const res = await request(app)
        .get(`${API}/entries?${q}`)
        .set(...bearer(token));
      expect(res.status).toBe(400);
    }
  });

  it('month view lists every day with all three members', async () => {
    entries = [entry('anushka', '2028-02-29', 'fire')];
    const res = await request(app)
      .get(`${API}/month?month=2028-02`)
      .set(...bearer(await login('aditya')));
    expect(res.body.data.days).toHaveLength(29);
    expect(res.body.data.days[28].entries).toMatchObject({
      aditya: null,
      priyanka: null,
      anushka: { dsa: 'fire' },
    });
  });
});

describe('study days end at 5 AM Asia/Kolkata', () => {
  it.each([
    ['2026-03-10T04:59:59+05:30', '2026-03-09'],
    ['2026-03-10T05:00:00+05:30', '2026-03-10'],
    ['2026-03-10T00:00:00+05:30', '2026-03-09'],
    ['2026-04-01T02:00:00+05:30', '2026-03-31'],
    ['2027-01-01T02:00:00+05:30', '2026-12-31'],
    ['2027-01-01T05:00:00+05:30', '2027-01-01'],
  ])('%s belongs to %s', (time, date) => {
    expect(todayInIndia(new Date(time))).toBe(date);
  });
  it('knows real dates and month ends', () => {
    expect(isRealDate('2028-02-29')).toBe(true);
    expect(isRealDate('2026-02-29')).toBe(false);
    expect(monthRange('2026-12')).toEqual({ first: '2026-12-01', last: '2026-12-31' });
  });
});

describe('summary', () => {
  it('keeps a streak while today is unmarked, and ends it on a clown', () => {
    const fire = new Set(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-08', '2026-01-09']);
    expect(streaks(fire, '2026-01-10', false)).toEqual({ current: 2, longest: 3 });
    expect(streaks(fire, '2026-01-10', true)).toEqual({ current: 0, longest: 3 });
    expect(streaks(fire, '2026-01-11', false)).toEqual({ current: 0, longest: 3 });
  });

  const data = [
    entry('aditya', '2026-01-31', 'fire'),
    entry('aditya', '2026-02-01', 'fire', 2, ['SQL', 'sql']),
    entry('aditya', '2026-02-02', 'fire', 1.5),
    entry('priyanka', '2026-02-01', 'fire', 4, ['sql', 'AI']),
    entry('priyanka', '2026-02-02', 'clown', null, ['AI']),
    entry('anushka', '2026-02-01', null, 5, ['AI']),
  ];
  const summary = buildSummary(data, '2026-02', '2026-02-02');

  it('counts x of 3 done today', () => {
    expect(summary.today).toMatchObject({ done: 1, marked: 2, total: 3 });
  });

  it('carries streaks across months and counts fire days only', () => {
    const [aditya, priyanka, anushka] = summary.members;
    expect(aditya).toMatchObject({ currentStreak: 3, fireDays: 2, consistency: 100 });
    expect(priyanka).toMatchObject({ currentStreak: 0, fireDays: 1, consistency: 50 });
    // Anushka hasn't marked today, so only yesterday counts against them.
    expect(anushka).toMatchObject({ currentStreak: 0, daysCounted: 1, consistency: 0 });
  });

  it('ranks by fire days, then hours', () => {
    expect(summary.leaderboard.map((m) => [m.rank, m.username])).toEqual([
      [1, 'aditya'],
      [2, 'priyanka'],
      [3, 'anushka'],
    ]);
  });

  it('shares a rank on a full tie', () => {
    const empty = buildSummary([], '2026-02', '2026-02-02');
    expect(empty.leaderboard.map((m) => m.rank)).toEqual([1, 1, 1]);
    expect(empty.members[0].consistency).toBe(0);
  });

  it('builds the hours trend up to today', () => {
    expect(summary.hoursTrend).toEqual([
      { date: '2026-02-01', aditya: 2, priyanka: 4, anushka: 5 },
      { date: '2026-02-02', aditya: 1.5, priyanka: null, anushka: null },
    ]);
  });

  it('groups topics regardless of case, once per person per day', () => {
    expect(summary.topics).toEqual([
      { topic: 'AI', total: 3, byMember: { aditya: 0, priyanka: 2, anushka: 1 } },
      { topic: 'SQL', total: 2, byMember: { aditya: 1, priyanka: 1, anushka: 0 } },
    ]);
  });
});

describe('penalty jar', () => {
  const ist = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`);
  /** An entry first marked at a given India time (by default, noon that day). */
  const marked = (date: string, dsa: 'fire' | 'clown' | null, at = ist(date, '12:00')) => ({
    ...entry('aditya', date, dsa),
    firstMarkedAt: at,
  });
  const jar = (
    entries: Parameters<typeof buildSummary>[0],
    today: string,
    since = '2026-03-01',
    month = today.slice(0, 7),
  ) => buildSummary(entries, month, today, { aditya: since }).penalty;

  it('charges ₹10 per clown and ₹20 per missed day, never for today', () => {
    const penalty = jar(
      [marked('2026-03-01', 'fire'), marked('2026-03-02', 'clown')],
      '2026-03-04',
    );
    expect(penalty).toMatchObject({ perClown: 10, perMissed: 20, owesMost: ['aditya'] });
    expect(penalty.members[0]).toEqual({ username: 'aditya', clowns: 1, missed: 1, amount: 30 });
    // No account, no penalty.
    expect(penalty.members[1]).toMatchObject({ clowns: 0, missed: 0, amount: 0 });
  });

  it('ends a day at 5 AM', () => {
    const before = marked('2026-03-01', 'fire', ist('2026-03-02', '04:59'));
    const after = marked('2026-03-01', 'fire', ist('2026-03-02', '05:00'));
    expect(jar([before], '2026-03-02').members[0].amount).toBe(0);
    expect(jar([after], '2026-03-02').members[0]).toMatchObject({ missed: 1, amount: 20 });
  });

  it('charges a day marked late ₹20 in total, whichever the mark', () => {
    for (const dsa of ['fire', 'clown'] as const) {
      const late = marked('2026-03-01', dsa, ist('2026-03-03', '12:00'));
      expect(jar([late], '2026-03-02').members[0]).toMatchObject({
        clowns: 0,
        missed: 1,
        amount: 20,
      });
    }
  });

  it('counts a cleared day and a topics-only day as missed', () => {
    expect(jar([marked('2026-03-01', null)], '2026-03-02').members[0].missed).toBe(1);
  });

  it('uses the creation time for entries saved before this was recorded', () => {
    const old = (at: Date) => ({ ...entry('aditya', '2026-03-01', 'fire'), createdAt: at });
    expect(jar([old(ist('2026-03-01', '23:00'))], '2026-03-02').members[0].amount).toBe(0);
    expect(
      jar([old(ist('2026-03-05', '23:00'))], '2026-03-06', '2026-03-01').members[0],
    ).toMatchObject({ missed: 5 });
  });

  it('starts on the join day, and each month from zero', () => {
    expect(jar([], '2026-03-05', '2026-03-04').members[0].missed).toBe(1);
    expect(jar([], '2026-04-01', '2026-03-01').members[0].missed).toBe(0);
    expect(jar([], '2026-04-01', '2026-03-01', '2026-03').members[0].missed).toBe(31);
    expect(jar([], '2026-04-01', '2026-03-01').owesMost).toEqual([]);
  });
});

describe('days off', () => {
  // A stand-in for the collection, applying the same "room left" filter.
  let months: Map<string, { _id: string; member: string; dates: string[] }>;

  beforeEach(() => {
    months = new Map();
    vi.spyOn(StudyLeave, 'find').mockImplementation((() => query([...months.values()])) as never);
    vi.spyOn(StudyLeave, 'updateOne').mockImplementation((async (
      filter: { _id: string; $or?: [{ dates: string }, unknown] },
      update: {
        $addToSet?: { dates: string };
        $pull?: { dates: string };
        $setOnInsert?: { member: string };
      },
    ) => {
      const row = months.get(filter._id);
      if (update.$pull) {
        if (row) row.dates = row.dates.filter((d) => d !== update.$pull?.dates);
        return {};
      }
      const date = update.$addToSet!.dates;
      if (!row) {
        months.set(filter._id, {
          _id: filter._id,
          member: update.$setOnInsert!.member,
          dates: [date],
        });
      } else if (!row.dates.includes(date)) {
        if (row.dates.length >= 4) throw Object.assign(new Error('duplicate'), { code: 11000 });
        row.dates.push(date);
      }
      return {};
    }) as never);
  });

  const taken = () => [...months.values()].flatMap((m) => m.dates).sort();
  const today = todayInIndia();
  const later = (n: number) => addDays(today, n);

  it('can be set and removed for an open day, and entries say so', async () => {
    const set = await patch('aditya', today, { leave: true });
    expect(set.body.data.leave).toBe(true);
    expect((await patch('aditya', today, { leave: false })).body.data.leave).toBe(false);
    expect(taken()).toEqual([]);
  });

  it('cannot be set or removed once the day has ended', async () => {
    const res = await patch('aditya', later(-1), { leave: true });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('5 AM');
    expect((await patch('aditya', later(-1), { leave: false })).status).toBe(400);
    expect(taken()).toEqual([]);
  });

  it('allows four a month, even for requests at once', async () => {
    const { first } = monthRange(addDays(monthRange(today.slice(0, 7)).last, 1).slice(0, 7));
    const auth = bearer(await login('aditya'));
    const results = await Promise.all(
      [0, 1, 2, 3, 4, 5].map((n) =>
        request(app)
          .patch(`${API}/entries/${addDays(first, n)}`)
          .set(...auth)
          .send({ leave: true }),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(4);
    expect(results.find((r) => r.status === 400)?.body.error.message).toBe(
      'You’ve used all 4 days off this month.',
    );
    expect(taken()).toHaveLength(4);
    // Each person has their own four.
    expect((await patch('priyanka', first, { leave: true })).status).toBe(200);
  });

  it('is given back by a mark, and never combined with one', async () => {
    expect((await patch('aditya', today, { leave: true, dsa: 'fire' })).status).toBe(400);
    await patch('aditya', today, { leave: true });
    const marked = await patch('aditya', today, { dsa: 'clown' });
    expect(marked.body.data.leave).toBe(false);
    expect(taken()).toEqual([]);
    expect((await patch('aditya', today, { leave: true })).status).toBe(400);
    expect((await patch('aditya', today, { leave: true, dsa: null })).status).toBe(400);
  });

  it('stops a past day off from being marked', async () => {
    months.set('x', { _id: 'x', member: 'aditya', dates: [later(-2)] });
    const res = await patch('aditya', later(-2), { dsa: 'fire' });
    expect(res.status).toBe(400);
  });

  const off = (...dates: string[]) => new Set(dates.map((d) => `aditya|${d}`));

  it('neither breaks nor adds to a streak', () => {
    const fires = new Set(['2026-03-01', '2026-03-02', '2026-03-05']);
    const days = new Set(['2026-03-03', '2026-03-04']);
    expect(streaks(fires, '2026-03-05', true, days)).toEqual({ current: 3, longest: 3 });
    expect(streaks(fires, '2026-03-07', false, new Set([...days, '2026-03-06']))).toEqual({
      current: 3,
      longest: 3,
    });
    expect(streaks(fires, '2026-03-05', true)).toEqual({ current: 1, longest: 2 });
  });

  it('costs nothing and is left out of the days counted', () => {
    const summary = buildSummary(
      [entry('aditya', '2026-03-01', 'fire')],
      '2026-03',
      '2026-03-04',
      { aditya: '2026-03-01' },
      off('2026-03-02', '2026-03-03', '2026-03-04'),
    );
    expect(summary.penalty.members[0]).toMatchObject({ missed: 1, amount: 20 }); // the 1st, unstamped
    expect(summary.members[0]).toMatchObject({
      daysCounted: 1,
      consistency: 100,
      currentStreak: 1,
      leave: { used: 3, limit: 4 },
    });
    expect(summary.members[1].leave).toEqual({ used: 0, limit: 4 });
    expect(summary.today.members[0].leave).toBe(true);
  });
});
