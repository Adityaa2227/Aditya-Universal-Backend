// Password reset and change. The member model is an in-memory stand-in.

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { app } from '../src/app';
import { StudyEntry, StudyMember } from '../src/modules/study-sync/study-sync.model';
import { hashRecoveryCode, newRecoveryCode } from '../src/modules/study-sync/study-sync.recovery';

const API = '/api/v1/study-sync/auth';
const OLD = 'test-only-old-password';
const NEW = 'test-only-new-password';

type Row = Record<string, unknown>;
let members: Map<string, Row>;
let oldHash: string;
let address = 0;

beforeAll(async () => {
  oldHash = await bcrypt.hash(OLD, 4);
});

beforeEach(() => {
  vi.restoreAllMocks();
  members = new Map();
  address += 1; // a fresh per-address limit for each test
  vi.spyOn(StudyMember, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyEntry, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyMember, 'findOne').mockImplementation(((filter: { username: string }) => {
    const q = { select: () => q, lean: async () => members.get(filter.username) ?? null };
    return q;
  }) as never);
  vi.spyOn(StudyMember, 'updateOne').mockImplementation((async (
    filter: Row,
    update: { $set?: Row; $setOnInsert?: Row },
  ) => {
    const name = filter.username as string;
    const row = members.get(name);
    if (update.$setOnInsert) {
      if (row) return { upsertedCount: 0 };
      members.set(name, { username: name, ...update.$setOnInsert });
      return { upsertedCount: 1 };
    }
    if (!row || (filter.recoveryHash && row.recoveryHash !== filter.recoveryHash)) {
      return { modifiedCount: 0 };
    }
    Object.assign(row, update.$set);
    return { modifiedCount: 1 };
  }) as never);
});

const post = (path: string, body: object, token?: string) => {
  const req = request(app).post(`${API}${path}`).set('X-Forwarded-For', `10.0.0.${address}`);
  if (token) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};
const me = (token: string) => request(app).get(`${API}/me`).set('Authorization', `Bearer ${token}`);

/** An account as it was before recovery codes existed. */
const oldAccount = (username: string) =>
  members.set(username, { username, passwordHash: oldHash, passwordChangedAt: new Date(1) });

const login = (username: string, password: string) => post('/login', { username, password });

describe('recovery codes', () => {
  it('are random, readable and forgiving to type', () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(newRecoveryCode()).not.toBe(code);
    expect(hashRecoveryCode('o1l0-ABCD')).toBe(hashRecoveryCode('0110 abcd'));
  });

  it('comes with a new account, and only its hash is stored', async () => {
    const res = await post('/register', { username: 'aditya', password: OLD });
    const code = res.body.data.recoveryCode as string;
    expect(res.status).toBe(201);
    expect(members.get('aditya')?.recoveryHash).toBe(hashRecoveryCode(code));
    expect(JSON.stringify([...members.values()])).not.toContain(code);
  });
});

describe('reset', () => {
  const setUp = async (username: string) =>
    (await post('/register', { username, password: OLD })).body.data as {
      token: string;
      recoveryCode: string;
    };

  it('sets the password, ends old logins and swaps the code', async () => {
    const before = await setUp('priyanka');
    await new Promise((resolve) => setTimeout(resolve, 5));
    const res = await post('/reset', {
      username: ' Priyanka ',
      recoveryCode: before.recoveryCode.toLowerCase().replace(/-/g, ' '),
      newPassword: NEW,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.recoveryCode).not.toBe(before.recoveryCode);
    expect((await me(res.body.data.token)).status).toBe(200);
    expect((await me(before.token)).status).toBe(401);
    expect((await login('priyanka', NEW)).status).toBe(200);
    expect((await login('priyanka', OLD)).status).toBe(401);

    const again = await post('/reset', {
      username: 'priyanka',
      recoveryCode: before.recoveryCode,
      newPassword: OLD,
    });
    expect(again.status).toBe(401);
  });

  it('answers the same for a wrong name and a wrong code, and keeps password rules', async () => {
    const { recoveryCode } = await setUp('aditya');
    const wrongCode = await post('/reset', {
      username: 'aditya',
      recoveryCode: 'nope',
      newPassword: NEW,
    });
    const wrongName = await post('/reset', {
      username: 'mallory',
      recoveryCode,
      newPassword: NEW,
    });
    expect(wrongCode.status).toBe(401);
    expect(wrongName.body).toEqual(wrongCode.body);
    const short = await post('/reset', { username: 'aditya', recoveryCode, newPassword: 'short' });
    expect(short.status).toBe(400);
  });

  const guess = (username: string, from: string) =>
    request(app)
      .post(`${API}/reset`)
      .set('X-Forwarded-For', from)
      .send({ username, recoveryCode: 'nope', newPassword: NEW });

  it('limits tries per name, from any address', async () => {
    for (let i = 0; i < 10; i += 1) {
      expect((await guess('someone', `10.1.0.${i}`)).status).toBe(401);
    }
    expect((await guess('Someone', '10.1.0.99')).status).toBe(429);
    expect((await guess('somebody', '10.1.0.99')).status).toBe(401);
  });

  it('limits tries per address, for any name', async () => {
    for (let i = 0; i < 10; i += 1) {
      expect((await guess(`name-${i}`, '10.2.0.1')).status).toBe(401);
    }
    expect((await guess('name-new', '10.2.0.1')).status).toBe(429);
  });
});

describe('logged in', () => {
  it('changes the password, ending older logins', async () => {
    oldAccount('anushka');
    const { token } = (await login('anushka', OLD)).body.data;
    expect(
      (await post('/password', { currentPassword: 'wrong', newPassword: NEW }, token)).status,
    ).toBe(400);
    const res = await post('/password', { currentPassword: OLD, newPassword: NEW }, token);
    expect(res.status).toBe(200);
    expect((await me(token)).status).toBe(401);
    expect((await me(res.body.data.token)).status).toBe(200);
  });

  it('gives an older account a recovery code', async () => {
    oldAccount('aditya');
    const { token } = (await login('aditya', OLD)).body.data;
    expect((await post('/recovery-code', { password: 'wrong' }, token)).status).toBe(400);
    const res = await post('/recovery-code', { password: OLD }, token);
    expect(members.get('aditya')?.recoveryHash).toBe(hashRecoveryCode(res.body.data.recoveryCode));
    expect((await me(token)).status).toBe(200);
  });

  it('needs a login', async () => {
    expect((await post('/password', {})).status).toBe(401);
    expect((await post('/recovery-code', {})).status).toBe(401);
  });
});
