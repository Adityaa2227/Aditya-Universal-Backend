// "Send notification": Aditya nudging Priyanka and/or Anushka on demand. The AI and
// web-push are both stubbed; nothing is really sent or really generated.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import webpush from 'web-push';
import { app } from '../src/app';
import { executeFormFillerFallbackText } from '../src/modules/form-filler/form-filler.ai';
import { NOTIFY_TOPICS, SAVAGE_TEXTS } from '../src/modules/study-sync/study-sync.messages';
import {
  StudyEntry,
  StudyLeave,
  StudyMember,
  StudyPushSubscription,
  StudySentNotice,
  StudyVapidKeys,
} from '../src/modules/study-sync/study-sync.model';

vi.mock('../src/modules/form-filler/form-filler.ai', () => ({
  executeFormFillerFallbackText: vi.fn(),
}));

const ai = vi.mocked(executeFormFillerFallbackText);

const API = '/api/v1/study-sync';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1';
const KEYS = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };

const tokenFor = (subject: string) =>
  jwt.sign({ pv: 1 }, 'study-test-secret', { subject, audience: 'study-sync' });
const authAs = (username: string): [string, string] => ['Authorization', `Bearer ${tokenFor(username)}`];

type Row = Record<string, unknown>;
const query = <T>(value: T) => {
  const q = { select: () => q, lean: async () => value };
  return q as never;
};

let send: ReturnType<typeof vi.fn>;
let lastClaimAt: Map<string, Date>;
let docs: Map<string, Row>;

const aiReply = (title = 'AI title', body = 'AI body log karo') =>
  JSON.stringify({ title, body });

beforeEach(() => {
  vi.restoreAllMocks();
  // Only Date is faked: setTimeout/setImmediate stay real, so supertest's actual HTTP
  // round-trip (and the AI helper's own timeout race) keep working normally.
  vi.useFakeTimers({ toFake: ['Date'] });
  ai.mockReset();
  ai.mockResolvedValue({ text: aiReply(), provider: 'test', model: 'test' });

  lastClaimAt = new Map();
  docs = new Map();

  vi.spyOn(StudyMember, 'findOne').mockImplementation((() =>
    query({ passwordChangedAt: new Date(1) })) as never);
  vi.spyOn(StudyPushSubscription, 'createIndexes').mockResolvedValue(undefined as never);
  // One device per member.
  vi.spyOn(StudyPushSubscription, 'find').mockImplementation(((filter: {
    member: { $in: string[] };
  }) => query(filter.member.$in.map((m) => ({ endpoint: `${ENDPOINT}-${m}`, ...KEYS })))) as never);
  vi.spyOn(StudyPushSubscription, 'deleteOne').mockResolvedValue({} as never);
  vi.spyOn(StudyVapidKeys, 'updateOne').mockResolvedValue({} as never);
  vi.spyOn(StudyVapidKeys, 'findById').mockImplementation((() =>
    query({ publicKey: 'public-key', privateKey: 'private-key' })) as never);
  send = vi.spyOn(webpush, 'sendNotification').mockResolvedValue({} as never) as never;

  // No past entries or leave by default: memberFacts() sees a clean slate unless a test
  // overrides these.
  vi.spyOn(StudyEntry, 'find').mockImplementation((() => query([])) as never);
  vi.spyOn(StudyLeave, 'find').mockImplementation((() => query([])) as never);

  // A generic doc store: `{_id, at: {$lte: cutoff}}` is claimCooldown's conditional claim
  // (used for the double-tap guard), everything else is a plain `{_id}` upsert-merge of
  // $set, used by the topic/last-random/history trackers below.
  vi.spyOn(StudySentNotice, 'updateOne').mockImplementation((async (
    filter: Row & { at?: { $lte: Date } },
    update: { $set?: Row },
  ) => {
    const id = filter._id as string;
    if (filter.at?.$lte !== undefined) {
      const cutoff = filter.at.$lte;
      const existing = lastClaimAt.get(id);
      if (existing && existing > cutoff) {
        throw Object.assign(new Error('duplicate'), { code: 11000 });
      }
      lastClaimAt.set(id, new Date());
      return {};
    }
    docs.set(id, { ...(docs.get(id) ?? {}), ...update.$set });
    return {};
  }) as never);
  vi.spyOn(StudySentNotice, 'findById').mockImplementation(((id: string) =>
    query(docs.get(id) ?? null)) as never);
});

afterEach(() => vi.useRealTimers());

/** Clears the "Send notification" double-tap guard (a few seconds) without a real wait. */
const clearDoubleTapGuard = () => {
  vi.setSystemTime(new Date(Date.now() + 6 * 1000));
};

const notify = (as: string, body: object) =>
  request(app)
    .post(`${API}/notify`)
    .set(...authAs(as))
    .send(body);

const sentTo = () => send.mock.calls.map((c) => (c[0] as { endpoint: string }).endpoint);
const payloads = () => send.mock.calls.map((c) => JSON.parse(c[1] as string));
const prompts = () => ai.mock.calls.map((c) => c[0].userPrompt as string);

describe('send notification', () => {
  it('needs a login', async () => {
    expect((await request(app).post(`${API}/notify`).send({ to: ['priyanka'] })).status).toBe(401);
  });

  it('only Aditya may send it', async () => {
    const res = await notify('priyanka', { to: ['aditya'] });
    expect(res.status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects an empty or unknown recipient list', async () => {
    expect((await notify('aditya', { to: [] })).status).toBe(400);
    expect((await notify('aditya', { to: ['mallory'] })).status).toBe(400);
  });

  it('with a context, asks the AI once per recipient and sends what it writes, with no name attached', async () => {
    ai.mockResolvedValueOnce({ text: aiReply('Priyanka roast', 'Padhle yaar'), provider: 't', model: 'm' }).mockResolvedValueOnce(
      { text: aiReply('Anushka roast', 'Chalo DSA kholo'), provider: 't', model: 'm' },
    );
    const res = await notify('aditya', { to: ['priyanka', 'anushka'], context: 'padhle bsdk ke dsa' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      priyanka: { sent: true, title: 'Priyanka roast', body: 'Padhle yaar' },
      anushka: { sent: true, title: 'Anushka roast', body: 'Chalo DSA kholo' },
    });
    expect(sentTo().sort()).toEqual([`${ENDPOINT}-anushka`, `${ENDPOINT}-priyanka`]);
    expect(JSON.stringify(payloads())).not.toContain('Aditya');

    // The AI only ever saw the context and the friend's first name.
    expect(prompts()[0]).toContain('padhle bsdk ke dsa');
    expect(prompts()[0]).toContain('Priyanka');
    expect(prompts()[0]).not.toContain('Anushka');
  });

  it('with a context, tells the AI not to repeat a text it sent this recipient before', async () => {
    const first = await notify('aditya', { to: ['priyanka'], context: 'go study' });
    expect(first.status).toBe(200);
    await clearDoubleTapGuard();
    const second = await notify('aditya', { to: ['priyanka'], context: 'go study again' });
    expect(second.status).toBe(200);
    expect(prompts()[1]).toContain('Do not repeat');
    expect(prompts()[1]).toContain(first.body.data.priyanka.title);
  });

  it('sends to only the recipients named, one is allowed', async () => {
    const res = await notify('aditya', { to: ['priyanka'], context: 'go study' });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data)).toEqual(['priyanka']);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('with no context, the AI writes a fresh, personalized text for each recipient', async () => {
    ai.mockResolvedValueOnce({ text: aiReply('Priyanka pick', 'Chalo khol lo'), provider: 't', model: 'm' }).mockResolvedValueOnce(
      { text: aiReply('Anushka pick', 'DSA time hai'), provider: 't', model: 'm' },
    );
    const res = await notify('aditya', { to: ['priyanka', 'anushka'] });
    expect(res.status).toBe(200);
    expect(res.body.data.priyanka).toMatchObject({ title: 'Priyanka pick', body: 'Chalo khol lo' });
    expect(res.body.data.anushka).toMatchObject({ title: 'Anushka pick', body: 'DSA time hai' });
    expect(JSON.stringify(payloads())).not.toContain('Aditya');

    // Each call carries a topic, whether the recipient has already logged today, and their streak.
    expect(prompts()[0]).toContain('Topic to build the joke around');
    expect(prompts()[0]).toContain('Already logged today');
    expect(prompts()[0]).toContain('Current fire streak');
  });

  it('with no context, never picks the same topic twice in a row for one recipient', async () => {
    let previousTopic: string | undefined;
    for (let i = 0; i < 20; i += 1) {
      await notify('aditya', { to: ['priyanka'] });
      const topicLine = prompts().at(-1)?.split('\n').find((l) => l.startsWith('Topic to build'));
      const topic = NOTIFY_TOPICS.find((t) => topicLine?.includes(t));
      expect(topic).toBeDefined();
      if (previousTopic !== undefined) expect(topic).not.toBe(previousTopic);
      previousTopic = topic;
      await clearDoubleTapGuard();
    }
  });

  it('with no context, falls back to a ready-made text (and still sends, 200) when the AI fails', async () => {
    ai.mockRejectedValueOnce(new Error('all providers failed'));
    const res = await notify('aditya', { to: ['priyanka'] });
    expect(res.status).toBe(200);
    expect(res.body.data.priyanka.sent).toBe(true);
    expect(SAVAGE_TEXTS.map((t) => t.title)).toContain(res.body.data.priyanka.title);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('with no context, falls back to a ready-made text when the AI reply is unusable', async () => {
    ai.mockResolvedValueOnce({ text: 'not json at all', provider: 't', model: 'm' });
    const res = await notify('aditya', { to: ['priyanka'] });
    expect(res.status).toBe(200);
    expect(SAVAGE_TEXTS.map((t) => t.title)).toContain(res.body.data.priyanka.title);
  });

  it('never repeats the same ready-made fallback text twice in a row for one recipient', async () => {
    ai.mockRejectedValue(new Error('AI always down for this test'));
    let previousTitle: string | undefined;
    for (let i = 0; i < 20; i += 1) {
      const res = await notify('aditya', { to: ['priyanka'] });
      const title = res.body.data.priyanka.title as string;
      if (previousTitle !== undefined) expect(title).not.toBe(previousTitle);
      previousTitle = title;
      await clearDoubleTapGuard();
    }
  });

  it('reports sent:false for a friend with no device, without failing the others', async () => {
    vi.spyOn(StudyPushSubscription, 'find').mockImplementation(((filter: { member: { $in: string[] } }) =>
      query(
        filter.member.$in
          .filter((m) => m !== 'anushka')
          .map((m) => ({ endpoint: `${ENDPOINT}-${m}`, ...KEYS })),
      )) as never);
    const res = await notify('aditya', { to: ['priyanka', 'anushka'] });
    expect(res.status).toBe(200);
    expect(res.body.data.priyanka.sent).toBe(true);
    expect(res.body.data.anushka.sent).toBe(false);
  });

  it('guards against a double tap for a few seconds, but not against a real second send', async () => {
    const first = await notify('aditya', { to: ['priyanka'] });
    expect(first.status).toBe(200);
    const second = await notify('aditya', { to: ['priyanka'] });
    expect(second.status).toBe(400);
    expect(send).toHaveBeenCalledTimes(1);

    await clearDoubleTapGuard();
    const third = await notify('aditya', { to: ['priyanka'] });
    expect(third.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('does not use up the nudge limit', async () => {
    for (let i = 0; i < 6; i += 1) {
      await notify('aditya', { to: ['priyanka'] });
      await clearDoubleTapGuard();
    }
    expect(send).toHaveBeenCalledTimes(6);
  });

  it('with a context, sends nothing and reports a clear error when the AI reply is unusable', async () => {
    ai.mockResolvedValueOnce({ text: 'not json at all', provider: 't', model: 'm' });
    const res = await notify('aditya', { to: ['priyanka', 'anushka'], context: 'go study' });
    expect(res.status).toBe(503);
    expect(res.body.error.message).toMatch(/try again/i);
    expect(send).not.toHaveBeenCalled();
  });

  it('with a context, sends nothing when every AI provider fails', async () => {
    ai.mockRejectedValueOnce(new Error('all providers failed'));
    const res = await notify('aditya', { to: ['priyanka'], context: 'go study' });
    expect(res.status).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects a context over 200 characters', async () => {
    const res = await notify('aditya', { to: ['priyanka'], context: 'x'.repeat(201) });
    expect(res.status).toBe(400);
    expect(ai).not.toHaveBeenCalled();
  });
});
