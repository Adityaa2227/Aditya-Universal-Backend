// Notification texts, Hinglish. Friendly, never insulting, no gendered wording, and
// every one asks for the log.

import { PENALTY_PER_MISSED } from './study-sync.stats';

export interface NotificationText {
  title: string;
  body: string;
}

/** Reminder hours, Asia/Kolkata, in study-day order: 12, 1 and 2 AM belong to the day before. */
export const STUDY_HOURS = [11, 13, 16, 18, 20] as const; // "go study"
export const LOG_HOURS = [22, 23, 0, 1, 2] as const; // "log your day"
export const REMINDER_HOURS = [...STUDY_HOURS, ...LOG_HOURS] as const;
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
    { title: 'Aaj 🔥 ya 🤡?', body: 'Faisla abhi tumhare haath mein hai. Aaj ka din log karo.' },
    {
      title: '10 baj gaye, hisaab do 🧾',
      body: 'Padha ya nahi? 🔥 ya 🤡, jo bhi ho, log kar do.',
    },
    {
      title: 'Daily report pending 📋',
      body: 'Ek tap ka kaam hai: aaj ka 🔥 ya 🤡 log karo.',
    },
    {
      title: `₹${PENALTY_PER_MISSED} bachane ka time 💸`,
      body: 'Aaj ka din 5 AM se pehle log karo, warna jar bharega.',
    },
  ],
  23: [
    { title: 'Order rating baaki hai ⭐', body: 'Aaj ka din kaisa gaya? 🔥 ya 🤡 log karo.' },
    { title: 'Din khatam hone wala hai 🌆', body: 'Sone se pehle aaj ka 🔥 ya 🤡 log kar do.' },
    { title: 'Log button akela hai 🥺', body: 'Usko bhi thoda pyaar do. Aaj ka din log karo.' },
    { title: 'Scroll ke beech 10 second 📱', body: 'App kholo, 🔥 ya 🤡 dabao, log ho gaya.' },
  ],
  0: [
    { title: '12 baje ka attendance 🕛', body: 'Raat ke ullu, aaj ka din log karna baaki hai.' },
    { title: 'Midnight craving? 🍜', body: 'Maggi banne tak aaj ka 🔥 ya 🤡 log kar do.' },
    {
      title: 'Date badli, din nahi 🌙',
      body: '5 AM tak kal wali date hi chalegi. Abhi log karo.',
    },
    {
      title: `₹${PENALTY_PER_MISSED} ki Maggi ya penalty? 🍜`,
      body: 'Log karo aur paise bachao. Deadline 5 AM.',
    },
  ],
  1: [
    { title: '1 baje ka check-in 🦉', body: 'Jaag rahe ho toh aaj ka din log kar do.' },
    { title: 'Yaad hai na? 👀', body: 'Aaj ka 🔥 ya 🤡 abhi tak khali hai. Log karo.' },
    { title: 'Streak so nahi paa rahi 😵', body: 'Usko sula do: aaj ka din log karo.' },
    { title: 'Ek tap, phir neend 😴', body: '🔥 ya 🤡 log karo, phir chain se so jao.' },
  ],
  2: [
    { title: 'Sone se pehle last order 🛵', body: '1x aaj ka log, jaldi deliver karo. 🔥 ya 🤡?' },
    { title: '5 baje din khatam ⏰', body: 'Sone ke baad bhool jaoge. Abhi aaj ka din log karo.' },
    { title: 'Last call! 📣', body: 'Aaj raat ka aakhri reminder. 🔥 ya 🤡 log karo.' },
    {
      title: `₹${PENALTY_PER_MISSED} darwaze pe hai 🚨`,
      body: '5 AM se pehle log nahi kiya toh jar mein jayega.',
    },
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

/**
 * Ready-made, for "Send notification" with no context typed in, only as a fallback when the
 * AI can't write one. Written savage on purpose (unlike the rest of this file): that feature's
 * whole point is a friend-group roast, not a polite reminder. Carries no name, sender or
 * otherwise - it reads like any other notice. Gender-neutral throughout (no "gaya/gayi",
 * "raha/rahi hai" about the reader); reels gets at most one line, same as the rest of the file.
 */
export const SAVAGE_TEXTS: NotificationText[] = [
  { title: 'Oye nalayak! 📵', body: 'Reels band kar aur DSA khol. Ek problem solve kar, phir log kar.' },
  { title: 'Abe DSA yaad hai na? 🙄', body: 'Itna bhi busy nahi hai tu. Ek question khol aur log kar.' },
  { title: 'Padhle bsdk 😤', body: 'Mummy ko pata chala toh gayi izzat. Ek question khol aur log kar.' },
  { title: 'Chomu mat ban 🤡', body: 'Streak todne ka mann hai kya? DSA khol, solve kar, log kar.' },
  { title: 'Placement aa rahe hai, tu free hai kya? 😴', body: 'Uth, ek array solve kar. Log karna mat bhoolna.' },
  { title: 'Neighbours bhi tujhse better padh rahe 🙃', body: 'Izzat bacha le, ek DSA problem nikaal aur log kar.' },
  { title: 'Bhai kaam dhanda kuch hai? 🫠', body: 'DSA padhne ka time nikaal, warna jar bharega. Chalo abhi.' },
  { title: 'Streak ka RIP mat karwa 💀', body: 'Ek problem solve kar aur izzat bacha le. Log kar.' },
  { title: 'Excuse factory band kar 🏭', body: 'Bahane kaafi ho gaye. Ab DSA khol aur solve kar.' },
  { title: 'Clown ban-ne ka shauk hai kya? 🤡', body: 'Aaj serious ho ja. Ek question nikaal aur log kar.' },
  { title: 'Interview wale intezaar nahi karenge ⏳', body: 'Der mat kar, DSA khol aur ek problem solve kar.' },
  { title: 'Jar mein paisa daalna hai kya? 💸', body: 'Nahi toh ek problem solve kar aur log kar.' },
  { title: 'Bas ek excuse aur chahiye tha na? 🙄', body: 'Nahi milega. Ab DSA khol aur log kar de.' },
  { title: 'Procrastination ka naya record 🏆', body: 'Tod de usko bhi. Ek question solve kar aur log kar.' },
  { title: 'Ye bahana bhi purana ho gaya 😏', body: 'Ek array utha aur abhi solve kar.' },
  { title: 'Mummy poochegi padhai kaisi chal rahi 👩', body: 'Jhooth mat bol, sach mein padh le. DSA khol.' },
  { title: 'Aaj bhi kal pe taal diya kya? ⏳', body: 'Kal kabhi nahi aata. Abhi ek problem solve kar.' },
  { title: 'Lazy champion ki trophy wapas kar de 🏅', body: 'Ek question solve kar aur log kar.' },
  { title: 'DSA abhi bhi wait kar raha hai tera 🕰️', body: 'Patience khatam ho rahi hai. Khol aur solve kar.' },
  { title: 'Confidence hai, preparation kahan hai 😬', body: 'Dono chahiye. Pehle ek question solve kar.' },
  { title: 'Group mein sabse peeche mat reh 📉', body: 'Ek problem solve kar aur race mein wapas aa.' },
  { title: 'Bahane ki degree ho gayi teri 🎓', body: 'Ab practical kar: DSA khol aur solve kar.' },
  { title: 'Overthinking band, DSA on 🔛', body: 'Bas soch mat, solve kar aur log kar de.' },
  { title: 'Dimag chal raha hai, haath nahi 🧠', body: 'Dono chalaa. Ek problem solve kar aur log kar.' },
  { title: 'Aaj bhi zero problem solve kiya? 0️⃣', body: 'Sharam aani chahiye. Ek question abhi solve kar.' },
  { title: 'Tu bhi SDE ban sakta hai, trust kar 💪', body: 'Bas aaj se shuru kar. Ek problem solve kar.' },
  { title: 'Excuses ka stock khatam ho gaya 📅', body: 'Ab DSA khol aur solve kar.' },
  { title: 'Chutti ka mood hai, par chutti nahi hai 🏖️', body: 'Ek problem solve kar aur log kar.' },
  { title: 'Snooze bahut ho gaya, ab solve kar ⏰', body: 'DSA khol, ek question nipta, log kar.' },
  { title: 'Leaderboard mein tera naam neeche hai 📊', body: 'Upar aana hai toh ek problem solve kar.' },
];

/**
 * Topics for "Send notification" with no context: the server picks one per send (never the
 * same one twice in a row for the same recipient) and hands it to the AI, so an empty-box
 * send stays varied instead of circling back to one favourite subject.
 */
export const NOTIFY_TOPICS = [
  'food delivery apps, Zomato/Swiggy style',
  'cricket commentary',
  'a Bollywood movie line',
  'chai time',
  'placements and interviews',
  'the group streak and the penalty jar',
  'exam-night energy',
  'a DSA pun (arrays, recursion, stack overflow)',
] as const;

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

// Task texts. `{task}` is the task's title, `{count}` how many are pending, `{list}` the
// ones to look at first, `{time}` the deadline and `{name}` the friend.

export const TASK_DAILY_TEXTS: NotificationText[] = [
  { title: '{count} task pending 📝', body: '{list}. Aaj nipta do!' },
  { title: 'Aaj ka to-do 📋 ({count})', body: '{list}. Ek ek karke khatam karo.' },
  { title: 'Order pending: {count} task 🛵', body: '{list}. Deliver karo!' },
];

export const TASK_EVENING_TEXTS: NotificationText[] = [
  { title: 'Kal deadline hai ⏳', body: '{task}. Aaj thoda nipta lo.' },
  { title: 'Heads up! 📌', body: 'Kal due: {task}. Abhi shuru karo.' },
  { title: 'Kal ka order 🛵', body: '{task} kal deliver karna hai. Taiyari karo.' },
];

export const TASK_SOON_TEXTS: NotificationText[] = [
  { title: 'Deadline paas hai 🚨', body: '{task}, {time} tak. Lag jao!' },
  { title: 'Tick tock ⏰', body: '{time} baje tak: {task}. Jaldi karo.' },
  { title: 'Last stretch 🏁', body: '{task} ki deadline {time} hai. Khatam karo.' },
];

export const TASK_REMIND_TEXTS: NotificationText[] = [
  { title: '{name} ka reminder 👀', body: 'Pending: {task}. Nipta do!' },
  { title: 'Knock knock 🚪', body: '{name} ka sawaal: {task} ho gaya kya?' },
  { title: 'Ping from {name} 📌', body: '{task} abhi pending hai.' },
  { title: 'Oye, task! ⏰', body: '{name} ki taraf se reminder: {task}.' },
];

/** A title fit for a notification: one line, cut to length. */
export const shortTitle = (title: string, max = 60): string => {
  const chars = Array.from(title.replace(/[\s\p{Cc}]+/gu, ' ').trim());
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};

/** Fills the `{…}` slots in one pass, so nothing inside a task title is expanded. */
export const fill = (text: NotificationText, values: Record<string, string>): NotificationText => {
  const put = (s: string) => s.replace(/\{(\w+)\}/g, (slot, key: string) => values[key] ?? slot);
  return { title: put(text.title), body: put(text.body) };
};
