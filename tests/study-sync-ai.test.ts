// AI notification texts. The AI, the models and web-push are all stubbed.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import webpush from 'web-push';
import { executeFormFillerFallbackText } from '../src/modules/form-filler/form-filler.ai';
import { parseTexts, writeDayTexts } from '../src/modules/study-sync/study-sync.ai';
import { REMINDER_TEXTS, ROAST_TEXTS } from '../src/modules/study-sync/study-sync.messages';
import {
  StudyDayTexts,
  StudyEntry,
  StudyPushSubscription,
  StudySentNotice,
  StudyVapidKeys,
  StudyLeave,
} from '../src/modules/study-sync/study-sync.model';
import { notifyLogged, sendDueReminders } from '../src/modules/study-sync/study-sync.notifications';

vi.mock('../src/modules/form-filler/form-filler.ai', () => ({
  executeFormFillerFallbackText: vi.fn(),
}));

const ai = vi.mocked(executeFormFillerFallbackText);
const DATE = '2026-03-10';
const NOON = new Date(`${DATE}T11:00:00+05:30`);

type Row = Record<string, unknown>;
const query = <T>(value: T) => {
  const q = { select: () => q, sort: () => q, lean: async () => value };
  return q as never;
};

let entries: Row[];
let stored: Map<string, Row>;
let send: ReturnType<typeof vi.fn>;

const reply = (title = 'AI title', body = 'AI body, log karo') =>
  JSON.stringify({
    reminders: Array.from({ length: 10 }, (_, i) => ({
      title: `${title} ${i}`,
      body: `${body} ${i}`,
    })),
    nudges: [{ title: 'AI nudge', body: '{name} ne log kar diya. Tum bhi log karo!' }],
  });

beforeEach(() => {
  vi.restoreAllMocks();
  ai.mockReset();
  ai.mockResolvedValue({ text: reply(), provider: 'test', model: 'test' });
  entries = [];
  stored = new Map();
  vi.spyOn(StudyDayTexts, 'createIndexes').mockResolvedValue(undefined as never);
  vi.spyOn(StudyPushSubscription, 'exists').mockImplementation((async ({
    member,
  }: {
    member: string;
  }) => (member === 'aditya' ? {} : null)) as never);
  vi.spyOn(StudyDayTexts, 'updateOne').mockImplementation((async (
    filter: Row,
    update: { $set: Row; $inc?: Row },
  ) => {
    const id = filter._id as string;
    const row = stored.get(id) ?? { attempts: 0, texts: null };
    if (update.$inc) {
      const spent = row.texts || (row.attempts as number) >= 2;
      const tooSoon = row.at && (row.at as Date) > (filter.at as { $lte: Date }).$lte;
      if (spent || tooSoon) throw Object.assign(new Error('duplicate'), { code: 11000 });
      row.attempts = (row.attempts as number) + 1;
    }
    stored.set(id, Object.assign(row, update.$set));
  }) as never);
  vi.spyOn(StudyDayTexts, 'find').mockImplementation((() => query([])) as never);
  vi.spyOn(StudyDayTexts, 'findById').mockImplementation(((id: string) =>
    query(stored.get(id) ?? null)) as never);
  vi.spyOn(StudyEntry, 'find').mockImplementation(((filter: {
    member?: string;
    date: string | { $lt: string };
  }) =>
    query(
      entries.filter(
        (e) =>
          (!filter.member || e.member === filter.member) &&
          (typeof filter.date === 'string'
            ? e.date === filter.date
            : (e.date as string) < filter.date.$lt),
      ),
    )) as never);
  vi.spyOn(StudyLeave, 'find').mockImplementation((() => query([])) as never);
  vi.spyOn(StudyLeave, 'updateOne').mockResolvedValue({} as never);
  vi.spyOn(StudySentNotice, 'create').mockResolvedValue({} as never);
  vi.spyOn(StudySentNotice, 'findOne').mockImplementation((() => query(null)) as never);
  vi.spyOn(StudySentNotice, 'updateOne').mockResolvedValue({} as never);
  vi.spyOn(StudyPushSubscription, 'find').mockImplementation(((filter: {
    member: { $in: string[] };
  }) => query(filter.member.$in.map((m) => ({ endpoint: m, p256dh: 'p', auth: 'a' })))) as never);
  vi.spyOn(StudyVapidKeys, 'updateOne').mockResolvedValue({} as never);
  vi.spyOn(StudyVapidKeys, 'findById').mockImplementation((() =>
    query({ publicKey: 'p', privateKey: 'k' })) as never);
  send = vi.spyOn(webpush, 'sendNotification').mockResolvedValue({} as never) as never;
});

const sentTo = (member: string) =>
  send.mock.calls
    .filter((c) => (c[0] as { endpoint: string }).endpoint === member)
    .map((c) => JSON.parse(c[1] as string));

const prompt = () => ai.mock.calls[0][0].userPrompt;

describe('writing the day’s texts', () => {
  it('asks once per member with a device, and sends only the allowed facts', async () => {
    entries = [{ member: 'aditya', date: '2026-03-09', dsa: 'clown', topics: ['SECRET-TOPIC'] }];
    await writeDayTexts(NOON);
    await writeDayTexts(new Date(NOON.getTime() + 60 * 60 * 1000));
    expect(ai).toHaveBeenCalledTimes(1);
    expect(prompt()).toContain('Aditya');
    expect(prompt()).toContain('clown day');
    expect(prompt()).not.toContain('SECRET-TOPIC');
    expect(prompt()).not.toContain('Priyanka');
  });

  it('tells the AI the ten times and which are about logging', async () => {
    await writeDayTexts(NOON);
    const { systemPrompt, maxTokens } = ai.mock.calls[0][0];
    expect(systemPrompt).toContain('exactly 10 items');
    expect(systemPrompt).toContain('11am, 1pm, 4pm, 6pm, 8pm, 10pm, 11pm, midnight, 1am, 2am');
    expect(systemPrompt).toContain('The last 5 (10pm, 11pm, midnight, 1am, 2am)');
    expect(systemPrompt).toContain('₹20');
    expect(maxTokens).toBe(3500);
  });

  it.each([
    ['fire', 'keep the streak'],
    [undefined, 'not logged'],
  ])('sets the mood after %s', async (dsa, words) => {
    if (dsa) entries = [{ member: 'aditya', date: '2026-03-09', dsa }];
    await writeDayTexts(NOON);
    expect(prompt()).toContain(words);
  });

  it('retries once, later, and then stops', async () => {
    ai.mockRejectedValue(new Error('all providers down'));
    const after = (minutes: number) => new Date(NOON.getTime() + minutes * 60 * 1000);
    await writeDayTexts(NOON);
    await writeDayTexts(after(1));
    expect(ai).toHaveBeenCalledTimes(1);
    await writeDayTexts(after(20));
    await writeDayTexts(after(60));
    expect(ai).toHaveBeenCalledTimes(2);
  });
});

describe('checking the AI reply', () => {
  it('drops long, linked and repeated texts, keeping their slots', () => {
    const texts = parseTexts(
      JSON.stringify({
        reminders: [
          { title: 'x'.repeat(51), body: 'b' },
          { title: 't1', body: 'go to https://bad.example' },
          { title: 't2', body: 'see leetcode.com' },
          { title: 'Old one', body: 'fresh body' },
          { title: 'ok', body: 'log karo' },
          { title: 'ok', body: 'another' },
        ],
        nudges: [
          { title: 'n', body: 'no name here' },
          { title: 'n2', body: '{name} ka 🤡 din' },
        ],
      }),
      [{ title: 'old ONE', body: 'something' }],
    );
    expect(texts?.reminders.map((t) => t?.title ?? null)).toEqual([
      null,
      null,
      null,
      null,
      'ok',
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(texts?.nudges).toEqual([]);
  });

  it('gives up on junk', () => {
    expect(parseTexts('sorry, I cannot', [])).toBeNull();
    expect(parseTexts('{"reminders": "no"}', [])).toBeNull();
  });
});

describe('sending', () => {
  it('uses the AI texts when stored, without calling the AI', async () => {
    await writeDayTexts(NOON);
    ai.mockClear();
    await sendDueReminders(NOON);
    expect(sentTo('aditya')[0].title).toBe('AI title 0');
    expect(REMINDER_TEXTS[11]).toContainEqual(
      expect.objectContaining({ title: sentTo('priyanka')[0].title }),
    );
    await notifyLogged('priyanka', DATE, 'fire', []);
    expect(sentTo('aditya')[1]).toMatchObject({
      title: 'AI nudge',
      body: 'Priyanka ne log kar diya. Tum bhi log karo!',
    });
    expect(ai).not.toHaveBeenCalled();
  });

  it('roasts only the person who was a clown yesterday, when there is no AI text', async () => {
    entries = [{ member: 'anushka', date: '2026-03-09', dsa: 'clown' }];
    await sendDueReminders(NOON);
    const roasts = ROAST_TEXTS.map((t) => t.title);
    expect(roasts).toContain(sentTo('anushka')[0].title);
    expect(roasts).not.toContain(sentTo('aditya')[0].title);
    expect(roasts).not.toContain(sentTo('priyanka')[0].title);
  });
});

describe('the day after a day off', () => {
  it('is neither roasted nor called unlogged', async () => {
    vi.spyOn(StudyLeave, 'find').mockImplementation((() =>
      query([{ _id: 'x', member: 'aditya', dates: ['2026-03-09'] }])) as never);
    await writeDayTexts(NOON);
    expect(prompt()).toContain('Yesterday was a day off');
    expect(prompt()).not.toContain('not logged');
    expect(prompt()).not.toMatch(/sick|exam/i);
  });
});
