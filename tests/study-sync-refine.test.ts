// "Refine with AI" on a day's free-text note. The AI is stubbed; nothing is really
// generated and nothing is saved by this route (the caller decides whether to use it).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/app';
import { executeFormFillerFallbackText } from '../src/modules/form-filler/form-filler.ai';
import { StudyMember, StudySentNotice } from '../src/modules/study-sync/study-sync.model';

vi.mock('../src/modules/form-filler/form-filler.ai', () => ({
  executeFormFillerFallbackText: vi.fn(),
}));

const ai = vi.mocked(executeFormFillerFallbackText);

const API = '/api/v1/study-sync';

const tokenFor = (subject: string) =>
  jwt.sign({ pv: 1 }, 'study-test-secret', { subject, audience: 'study-sync' });
const authAs = (username: string): [string, string] => ['Authorization', `Bearer ${tokenFor(username)}`];

type Row = Record<string, unknown>;
const query = <T>(value: T) => {
  const q = { select: () => q, lean: async () => value };
  return q as never;
};

const aiReply = (refined = '- Arrays revise kiya\n- Linked list half done') =>
  JSON.stringify({ refined });

let lastClaimAt: Map<string, Date>;

beforeEach(() => {
  vi.restoreAllMocks();
  // Only Date is faked: setTimeout/setImmediate stay real, so supertest's actual HTTP
  // round-trip (and the AI helper's own timeout race) keep working normally.
  vi.useFakeTimers({ toFake: ['Date'] });
  ai.mockReset();
  ai.mockResolvedValue({ text: aiReply(), provider: 'test', model: 'test' });

  lastClaimAt = new Map();

  vi.spyOn(StudyMember, 'findOne').mockImplementation((() =>
    query({ passwordChangedAt: new Date(1) })) as never);

  // claimCooldown's real conditional update: `{_id, at: {$lte: cutoff}}` upserted, so it
  // fails (duplicate) while the last claim is newer than the cutoff the caller computed.
  vi.spyOn(StudySentNotice, 'updateOne').mockImplementation((async (
    filter: Row & { at?: { $lte: Date } },
  ) => {
    const id = filter._id as string;
    const cutoff = filter.at?.$lte;
    const existing = lastClaimAt.get(id);
    if (cutoff && existing && existing > cutoff) {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    }
    lastClaimAt.set(id, new Date());
    return {};
  }) as never);
});

afterEach(() => vi.useRealTimers());

/** Clears the refine cooldown (a few seconds) without a real wait. */
const clearCooldown = () => {
  vi.setSystemTime(new Date(Date.now() + 6 * 1000));
};

const refine = (as: string, body: object) =>
  request(app)
    .post(`${API}/entries/refine`)
    .set(...authAs(as))
    .send(body);

describe('refine a day note with AI', () => {
  it('needs a login', async () => {
    expect((await request(app).post(`${API}/entries/refine`).send({ text: 'kuch kiya' })).status).toBe(401);
  });

  it('tidies up the note and returns it, without saving anything', async () => {
    const res = await refine('priyanka', { text: 'arrays kiya, linked list bhi thoda' });
    expect(res.status).toBe(200);
    expect(res.body.data.refined).toBe('- Arrays revise kiya\n- Linked list half done');

    const prompt = ai.mock.calls[0][0].userPrompt as string;
    expect(prompt).toContain('arrays kiya, linked list bhi thoda');
  });

  it('rejects an empty or missing text', async () => {
    expect((await refine('priyanka', { text: '' })).status).toBe(400);
    expect((await refine('priyanka', {})).status).toBe(400);
    expect(ai).not.toHaveBeenCalled();
  });

  it('rejects text over 1000 characters without calling the AI', async () => {
    const res = await refine('priyanka', { text: 'x'.repeat(1001) });
    expect(res.status).toBe(400);
    expect(ai).not.toHaveBeenCalled();
  });

  it('reports a clear error when the AI reply is unusable', async () => {
    ai.mockResolvedValueOnce({ text: 'not json at all', provider: 't', model: 'm' });
    const res = await refine('priyanka', { text: 'kuch kiya aaj' });
    expect(res.status).toBe(503);
    expect(res.body.error.message).toMatch(/try again/i);
  });

  it('reports a clear error when every AI provider fails', async () => {
    ai.mockRejectedValueOnce(new Error('all providers failed'));
    const res = await refine('priyanka', { text: 'kuch kiya aaj' });
    expect(res.status).toBe(503);
  });

  it('guards against a rapid repeat tap, but not a later real one', async () => {
    const first = await refine('priyanka', { text: 'kuch kiya aaj' });
    expect(first.status).toBe(200);
    const second = await refine('priyanka', { text: 'kuch aur' });
    expect(second.status).toBe(400);

    await clearCooldown();
    const third = await refine('priyanka', { text: 'kuch aur' });
    expect(third.status).toBe(200);
  });

  it('keeps each person’s own cooldown separate', async () => {
    const a = await refine('priyanka', { text: 'kuch kiya aaj' });
    expect(a.status).toBe(200);
    const b = await refine('anushka', { text: 'kuch kiya maine bhi' });
    expect(b.status).toBe(200);
  });
});
