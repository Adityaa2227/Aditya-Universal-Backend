// The only three people who can use StudySync. Each creates their own account
// once (POST /auth/register). scripts/create-study-sync-users.ts can reset passwords.

export const MEMBERS = [
  { username: 'aditya', name: 'Aditya' },
  { username: 'priyanka', name: 'Priyanka' },
  { username: 'anushka', name: 'Anushka' },
] as const;

export type Username = (typeof MEMBERS)[number]['username'];

export const USERNAMES = MEMBERS.map((m) => m.username) as [Username, ...Username[]];
