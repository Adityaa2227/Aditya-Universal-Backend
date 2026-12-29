// Task deadlines, India time. A study day ends at 5 AM, so a time before 5 AM belongs to
// the night after the date, and a date with no time ends at 5 AM the next morning.

import { addDays, DAY_STARTS_AT_HOUR } from './study-sync.dates';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const indiaTime = (date: string, time: string): Date => new Date(`${date}T${time}:00+05:30`);

/** The calendar date and hour in India (not the study day). */
export const indiaClock = (at: Date): { date: string; hour: number } => {
  const local = new Date(at.getTime() + IST_OFFSET_MS);
  return { date: local.toISOString().slice(0, 10), hour: local.getUTCHours() };
};

export const dueAt = (dueDate: string, dueTime: string | null): Date => {
  const end = `0${DAY_STARTS_AT_HOUR}:00`;
  if (!dueTime) return indiaTime(addDays(dueDate, 1), end);
  return indiaTime(dueTime < end ? addDays(dueDate, 1) : dueDate, dueTime);
};
