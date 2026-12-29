// Reminder texts, Hinglish, one pool per reminder hour. Friendly, never insulting,
// no gendered wording, and every body asks for the log.

export interface ReminderText {
  title: string;
  body: string;
}

export const REMINDER_TEXTS: Record<12 | 17 | 22 | 1, ReminderText[]> = {
  12: [
    {
      title: 'Placement lena hai na? 👀',
      body: 'Toh DSA khol. Reels kahin nahi ja rahi. Baad mein log bhi karna.',
    },
    {
      title: 'Lunch se pehle ek question? 🍱',
      body: 'Solve karo, log karo, phir guilt-free khana.',
    },
    {
      title: 'Aaj ka order: 1 DSA problem 🛵',
      body: 'Delivery time tumhare haath mein. Ho jaye toh log kar dena.',
    },
    { title: 'Array bula raha hai 📞', body: 'Call mat kaato. Ek problem uthao aur log karo.' },
    {
      title: 'Good afternoon, future SDE ☀️',
      body: 'Offer letter ki shuruaat aaj ke question se. Log karna mat bhoolna.',
    },
  ],
  17: [
    { title: 'FAANG jana hai na?', body: 'Ek question se shuru kar. Phir log karna mat bhoolna.' },
    { title: 'Chai + DSA = ❤️', body: 'Cup khatam hone se pehle ek problem. Phir log.' },
    {
      title: 'DSA miss kar raha hai tumhe 💔',
      body: 'Aaj ka 🔥 abhi tak khali hai. Solve karo aur log karo.',
    },
    { title: 'Streak ko bhookh lagi hai 🍕', body: 'Ek solved question khilao, phir log kar do.' },
    {
      title: 'Recruiter nahi rukega ⏳',
      body: 'Graphs, trees, kuch bhi uthao. Ho jaye toh log karo.',
    },
  ],
  22: [
    {
      title: 'Netflix baad mein 🍿',
      body: 'Pehle ek DSA problem, phir episode. Log bhi kar dena.',
    },
    { title: 'Aaj 🔥 ya 🤡?', body: 'Faisla abhi tumhare haath mein hai. Padho aur log karo.' },
    {
      title: 'Night shift shuru 🦉',
      body: 'Ek medium problem, full focus. Khatam karke log karo.',
    },
    {
      title: 'Leaderboard dekh raha hai 👀',
      body: 'Baaki log aage na nikal jayein. Solve karo, log karo.',
    },
    {
      title: 'DP se darr lagta hai? 😏',
      body: 'Ek chhota sa DP question try karo. Phir log karna.',
    },
  ],
  1: [
    { title: 'Raat abhi baaki hai 🌙', body: 'Ek problem solve karo, log karo, phir so jao.' },
    {
      title: 'Ullu mode: ON 🦉',
      body: 'Jaag hi rahe ho toh ek question ho jaye. Log karna mat bhoolna.',
    },
    {
      title: 'Sone se pehle last order 🛵',
      body: '1x DSA problem, extra focus. Deliver karke log karo.',
    },
    { title: 'Phone rakho, stack uthao 📚', body: 'Scroll band, solve chalu. Aur haan, log bhi.' },
    {
      title: '5 baje din khatam ⏰',
      body: 'Aaj ka 🔥 abhi bhi mil sakta hai. Padho aur log karo.',
    },
    { title: 'Sapne mein FAANG? 😴', body: 'Pehle jaagte hue ek question. Phir log karke so jao.' },
  ],
};
