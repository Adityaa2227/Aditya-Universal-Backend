// The only three people who can use StudySync. There is no sign-up: accounts are
// created by scripts/create-study-sync-users.ts.

export const MEMBERS = [
  { username: 'aditya', name: 'Aditya' },
  { username: 'priyanka', name: 'Priyanka' },
  { username: 'anushka', name: 'Anushka' },
] as const;

export type Username = (typeof MEMBERS)[number]['username'];

export const USERNAMES = MEMBERS.map((m) => m.username) as [Username, ...Username[]];
