// Chutti pass: days off with no penalty and no broken streak. One record per member per
// month holds the dates, so the limit is enforced by a single update.

import { Username } from './study-sync.members';
import { StudyLeave } from './study-sync.model';

export const LEAVE_PER_MONTH = 4;

export const leaveKey = (member: Username, date: string): string => `${member}|${date}`;
const monthId = (member: Username, date: string): string => `${member}:${date.slice(0, 7)}`;

/** Every day off ever taken, as leaveKey()s. Three people, so it stays small. */
export const loadLeave = async (): Promise<Set<string>> => {
  const months = await StudyLeave.find().lean();
  return new Set(months.flatMap((m) => m.dates.map((date) => leaveKey(m.member, date))));
};

/** False if the month's days off are used up. Taking the same day twice costs nothing. */
export const takeLeave = async (member: Username, date: string): Promise<boolean> => {
  // A second try: two first requests of a month can both try to create the record.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await StudyLeave.updateOne(
        {
          _id: monthId(member, date),
          $or: [{ dates: date }, { [`dates.${LEAVE_PER_MONTH - 1}`]: { $exists: false } }],
        },
        { $addToSet: { dates: date }, $setOnInsert: { member } },
        { upsert: true },
      );
      return true;
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
    }
  }
  return false;
};

export const removeLeave = async (member: Username, date: string): Promise<void> => {
  await StudyLeave.updateOne({ _id: monthId(member, date) }, { $pull: { dates: date } });
};
