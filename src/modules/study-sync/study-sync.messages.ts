// Notification texts, Hinglish. Friendly, never insulting, no gendered wording, and
// every one asks for the log.

export interface NotificationText {
  title: string;
  body: string;
}

/** Reminder hours, Asia/Kolkata, in study-day order: 12 AM and 2 AM belong to the day before. */
export const REMINDER_HOURS = [11, 13, 16, 18, 20, 22, 0, 2] as const;
export type ReminderHour = (typeof REMINDER_HOURS)[number];

/** One pool per reminder time, so a day never repeats a text. */
export const REMINDER_TEXTS: Record<ReminderHour, NotificationText[]> = {
  11: [
    {
      title: 'Good morning, future SDE ☀️',
      body: 'Offer letter ki shuruaat aaj ke question se. Log karna mat bhoolna.',
    },
    {
      title: 'Placement lena hai na? 👀',
      body: 'Toh DSA khol. Reels kahin nahi ja rahi. Baad mein log bhi karna.',
    },
    {
      title: 'Aaj ka order: 1 DSA problem 🛵',
      body: 'Delivery time tumhare haath mein. Ho jaye toh log kar dena.',
    },
    {
      title: 'Fresh questions, garam garam 🍳',
      body: 'Breakfast ke saath ek problem. Phir log karo.',
    },
  ],
  13: [
    {
      title: 'Lunch se pehle ek question? 🍱',
      body: 'Solve karo, log karo, phir guilt-free khana.',
    },
    { title: 'Array bula raha hai 📞', body: 'Call mat kaato. Ek problem uthao aur log karo.' },
    { title: 'Khana ho gaya? 🍛', body: 'Ab thoda dimaag ko bhi khilao. Ek problem, phir log.' },
    { title: 'Neend aa rahi hai? 😪', body: 'Ek binary search se jagao khud ko. Log bhi karna.' },
  ],
  16: [
    { title: 'Chai + DSA = ❤️', body: 'Cup khatam hone se pehle ek problem. Phir log.' },
    { title: 'FAANG jana hai na?', body: 'Ek question se shuru kar. Phir log karna mat bhoolna.' },
    {
      title: 'Recruiter nahi rukega ⏳',
      body: 'Graphs, trees, kuch bhi uthao. Ho jaye toh log karo.',
    },
    {
      title: '4 baj gaye, question kitne? 🕓',
      body: 'Zero se ek tak ka safar abhi shuru karo. Phir log.',
    },
  ],
  18: [
    {
      title: 'DSA miss kar raha hai tumhe 💔',
      body: 'Aaj ka 🔥 abhi tak khali hai. Solve karo aur log karo.',
    },
    { title: 'Streak ko bhookh lagi hai 🍕', body: 'Ek solved question khilao, phir log kar do.' },
    {
      title: 'Shaam ka snack: linked list 🥪',
      body: 'Halka phulka ek question. Log karna mat bhoolna.',
    },
    {
      title: 'Dream company online hai 💼',
      body: 'Tum bhi ho jao. Ek problem solve karo, log karo.',
    },
  ],
  20: [
    {
      title: 'Netflix baad mein 🍿',
      body: 'Pehle ek DSA problem, phir episode. Log bhi kar dena.',
    },
    {
      title: 'Dinner se pehle deal 🤝',
      body: 'Ek question tumhara, ek roti extra. Phir log karo.',
    },
    {
      title: 'Leaderboard dekh raha hai 👀',
      body: 'Baaki log aage na nikal jayein. Solve karo, log karo.',
    },
    { title: 'Offer letter loading... 📩', body: 'Bas aaj ka question baaki hai. Karke log karo.' },
  ],
  22: [
    { title: 'Aaj 🔥 ya 🤡?', body: 'Faisla abhi tumhare haath mein hai. Padho aur log karo.' },
    {
      title: 'Night shift shuru 🦉',
      body: 'Ek medium problem, full focus. Khatam karke log karo.',
    },
    {
      title: 'DP se darr lagta hai? 😏',
      body: 'Ek chhota sa DP question try karo. Phir log karna.',
    },
    { title: 'Phone rakho, stack uthao 📚', body: 'Scroll band, solve chalu. Aur haan, log bhi.' },
  ],
  0: [
    { title: 'Raat abhi baaki hai 🌙', body: 'Ek problem solve karo, log karo, phir so jao.' },
    {
      title: '12 baje, dimaag tez 🧠',
      body: 'Night owls ka prime time hai. Solve karo aur log karo.',
    },
    { title: 'Midnight craving? 🍜', body: 'Maggi ke saath ek question. Phir log kar dena.' },
    {
      title: 'Ullu mode: ON 🦉',
      body: 'Jaag hi rahe ho toh ek question ho jaye. Log karna mat bhoolna.',
    },
  ],
  2: [
    {
      title: 'Sone se pehle last order 🛵',
      body: '1x DSA problem, extra focus. Deliver karke log karo.',
    },
    {
      title: '5 baje din khatam ⏰',
      body: 'Aaj ka 🔥 abhi bhi mil sakta hai. Padho aur log karo.',
    },
    { title: 'Sapne mein FAANG? 😴', body: 'Pehle jaagte hue ek question. Phir log karke so jao.' },
    { title: 'Last call! 📣', body: 'Streak bachani hai toh ek problem abhi. Phir log karo.' },
  ],
};

/** A friend logged and you haven't. `{name}` is the friend. */
export const FRIEND_LOGGED_TEXTS: NotificationText[] = [
  { title: 'Hurry up! ⏰', body: '{name} ne aaj ka din log kar diya. Ab tumhari baari!' },
  { title: 'Race shuru ho gayi 🏃', body: '{name} ne log kar diya. Tumhara log kab aayega?' },
  {
    title: 'Dekho dekho 👀',
    body: '{name} ne aaj ka log daal diya. DSA kholo aur apna bhi daalo!',
  },
  {
    title: 'Ek order deliver hua 🛵',
    body: '{name} ne log kar diya. Tumhara order abhi pending hai.',
  },
  { title: 'Ding! 🔔', body: '{name} ne aaj ka log kar diya. Ek question karo, phir log karo.' },
  { title: 'Peeche mat raho 📈', body: '{name} ne log kar diya. Ab tumhara number, log karo!' },
];

/** You are the only one who hasn't logged. */
export const LAST_ONE_TEXT: NotificationText = {
  title: 'Sirf tumhara log baaki hai 😬',
  body: 'Baaki dono ne log kar diya. Jaldi karo!',
};

/** For the day after a clown mark, when there is no AI text. */
export const ROAST_TEXTS: NotificationText[] = [
  {
    title: 'Kal ka 🤡 yaad hai? 👀',
    body: 'Aaj badla lene ka din hai. Ek problem solve karo aur 🔥 log karo.',
  },
  {
    title: 'Kal DSA ko ghost kiya 👻',
    body: 'Aaj reply toh banta hai. Question kholo, phir log karo.',
  },
  {
    title: 'Kal ka order cancel ho gaya 🛵',
    body: 'Aaj dobara try karo: 1 DSA problem. Deliver karke log karo.',
  },
  {
    title: 'Clown wali cap utaar do 🎪',
    body: 'Ek solved question aur izzat wapas. Phir log karo.',
  },
  { title: 'Kal chhutti thi kya? 🏖️', body: 'Aaj attendance lagao. Padho aur log karo.' },
  { title: 'Array ne kal wait kiya 🥲', body: 'Aaj mana mat karna. Ek problem, phir log.' },
  {
    title: 'Ek 🤡 kaafi hai na? 😏',
    body: 'Do ho gaye toh trend ban jayega. Aaj padho aur log karo.',
  },
  { title: 'Comeback ka time hai 🎬', body: 'Kal flop, aaj hit. DSA kholo aur log karo.' },
];

/** One member nudging another. `{name}` is the sender. */
export const NUDGE_TEXTS: NotificationText[] = [
  { title: 'Oye, DSA kiya? 👀', body: '{name} ka sawaal hai. Jawab log karke do!' },
  { title: 'Knock knock 🚪', body: '{name} hai darwaze pe. DSA kholo aur log karo.' },
  { title: 'Attendance check ✋', body: '{name} ne yaad kiya. Ek question solve karo, phir log.' },
  { title: 'Ping! Padhai time 📚', body: '{name} ki taraf se reminder: DSA karo aur log karo.' },
  { title: 'Order: 1 DSA question 🛵', body: '{name} ne bheja hai. Deliver karke log karo.' },
  { title: 'Kahan ho? 🔍', body: '{name} ko tumhare 🔥 ka intezaar hai. Padho aur log karo.' },
];
