// Summary maths, kept free of the database so it can be tested on plain data.
// Only fire days count for streaks, consistency and ranking.

import { addDays, datesBetween, monthRange, todayInIndia } from './study-sync.dates';
import { MEMBERS, Username } from './study-sync.members';
import type { IStudyEntry } from './study-sync.model';

type Entry = Pick<
  IStudyEntry,
  'member' | 'date' | 'dsa' | 'topics' | 'hours' | 'firstMarkedAt' | 'createdAt'
>;

/** Rupees owed to the jar. It is only counted: no money moves through the app. */
export const PENALTY_PER_CLOWN = 10;
export const PENALTY_PER_MISSED = 20;

/** Marked before its study day ended. Older entries only have their creation time. */
const onTime = (entry: Entry): boolean => {
  const markedAt = entry.firstMarkedAt ?? entry.createdAt;
  return Boolean(markedAt) && todayInIndia(markedAt) <= entry.date;
};

const round = (n: number): number => Math.round(n * 100) / 100;

/**
 * Current streak: fire days in a row ending today. An unmarked today doesn't break it
 * (the day isn't over), a clown does.
 */
export const streaks = (
  fireDates: Set<string>,
  today: string,
  todayMarked: boolean,
): { current: number; longest: number } => {
  let longest = 0;
  for (const date of fireDates) {
    if (date > today || fireDates.has(addDays(date, -1))) continue; // not the start of a run
    let length = 1;
    while (fireDates.has(addDays(date, length))) length += 1;
    longest = Math.max(longest, length);
  }

  let current = 0;
  let day = !fireDates.has(today) && !todayMarked ? addDays(today, -1) : today;
  while (fireDates.has(day)) {
    current += 1;
    day = addDays(day, -1);
  }
  return { current, longest };
};

/** `entries` must be every entry up to today: streaks look across months. */
export const buildSummary = (
  entries: Entry[],
  month: string,
  today: string,
  joined: Partial<Record<Username, string>> = {},
) => {
  const { first, last } = monthRange(month);
  const until = last < today ? last : today;
  // Consistency counts from the day the group started, the same day for all three.
  const started = entries.reduce((min, e) => (e.date < min ? e.date : min), today);
  const countFrom = started > first ? started : first;

  const byKey = new Map(entries.map((e) => [`${e.member}|${e.date}`, e]));
  const inMonth = entries.filter((e) => e.date >= first && e.date <= until);

  const members = MEMBERS.map(({ username, name }) => {
    const fireDates = new Set(
      entries.filter((e) => e.member === username && e.dsa === 'fire').map((e) => e.date),
    );
    const mine = inMonth.filter((e) => e.member === username);
    const todayMarked = Boolean(byKey.get(`${username}|${today}`)?.dsa);
    const { current, longest } = streaks(fireDates, today, todayMarked);

    const fireDays = mine.filter((e) => e.dsa === 'fire').length;
    const days = datesBetween(countFrom, until).filter(
      (d) => d !== today || Boolean(byKey.get(`${username}|${d}`)?.dsa),
    ).length;

    return {
      username,
      name,
      currentStreak: current,
      longestStreak: longest,
      fireDays,
      clownDays: mine.filter((e) => e.dsa === 'clown').length,
      daysCounted: days,
      consistency: days ? Math.round((fireDays / days) * 100) : 0,
      totalHours: round(mine.reduce((sum, e) => sum + (e.hours ?? 0), 0)),
    };
  });

  // Most fire days first, more hours breaks a tie, a full tie shares the rank.
  const ordered = [...members].sort(
    (a, b) => b.fireDays - a.fireDays || b.totalHours - a.totalHours,
  );
  const leaderboard = ordered.map((m) => ({
    rank: 1 + ordered.findIndex((o) => o.fireDays === m.fireDays && o.totalHours === m.totalHours),
    username: m.username,
    name: m.name,
    fireDays: m.fireDays,
    consistency: m.consistency,
    totalHours: m.totalHours,
  }));

  // From this month's entries, starting the day each member signed up. A day not marked
  // before it ended is "missed", even if marked later.
  const owed = MEMBERS.map(({ username }) => {
    let clowns = 0;
    let missed = 0;
    const since = joined[username];
    const from = since && since > first ? since : first;
    for (const date of since ? datesBetween(from, until) : []) {
      const entry = byKey.get(`${username}|${date}`);
      if (entry?.dsa && onTime(entry)) {
        if (entry.dsa === 'clown') clowns += 1;
      } else if (date < today) {
        missed += 1;
      }
    }
    const amount = clowns * PENALTY_PER_CLOWN + missed * PENALTY_PER_MISSED;
    return { username, clowns, missed, amount };
  });
  const most = Math.max(...owed.map((m) => m.amount));
  const penalty = {
    perClown: PENALTY_PER_CLOWN,
    perMissed: PENALTY_PER_MISSED,
    members: owed,
    owesMost: most ? owed.filter((m) => m.amount === most).map((m) => m.username) : [],
  };

  const hoursTrend = datesBetween(first, until).map((date) => ({
    date,
    ...(Object.fromEntries(
      MEMBERS.map((m) => [m.username, byKey.get(`${m.username}|${date}`)?.hours ?? null]),
    ) as Record<Username, number | null>),
  }));

  // Topics are free text: "SQL" and "sql" are one topic, counted once per person per day.
  const topics = new Map<
    string,
    { topic: string; total: number; byMember: Record<string, number> }
  >();
  for (const entry of inMonth) {
    const seen = new Set<string>();
    for (const topic of entry.topics) {
      const key = topic.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const row = topics.get(key) ?? {
        topic,
        total: 0,
        byMember: Object.fromEntries(MEMBERS.map((m) => [m.username, 0])),
      };
      row.total += 1;
      row.byMember[entry.member] += 1;
      topics.set(key, row);
    }
  }

  const todayMembers = MEMBERS.map(({ username, name }) => ({
    username,
    name,
    dsa: byKey.get(`${username}|${today}`)?.dsa ?? null,
  }));

  return {
    month,
    today: {
      date: today,
      done: todayMembers.filter((m) => m.dsa === 'fire').length,
      marked: todayMembers.filter((m) => m.dsa !== null).length,
      total: MEMBERS.length,
      members: todayMembers,
    },
    members,
    leaderboard,
    penalty,
    hoursTrend,
    topics: [...topics.values()].sort(
      (a, b) => b.total - a.total || a.topic.localeCompare(b.topic),
    ),
  };
};
