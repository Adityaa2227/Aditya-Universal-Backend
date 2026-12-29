// StudySync dates are calendar days in India, stored as "YYYY-MM-DD" strings.

const IST = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export const todayInIndia = (now = new Date()): string => IST.format(now);

const toUtc = (date: string): Date => new Date(`${date}T00:00:00Z`);

export const addDays = (date: string, days: number): string => {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Rejects shapes like "2026-1-5" and days that don't exist, like "2026-02-30". */
export const isRealDate = (date: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = toUtc(date);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
};

/** Every date from `from` to `to`, both included. Empty when `from` is after `to`. */
export const datesBetween = (from: string, to: string): string[] => {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
};

/** First and last date of a "YYYY-MM" month. */
export const monthRange = (month: string): { first: string; last: string } => {
  const [year, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
  return { first: `${month}-01`, last };
};
