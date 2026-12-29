// OpenAPI paths for the StudySync module, merged into swagger.ts.

const BASE = '/api/v1/study-sync';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
});

const ok = (description: string, data: unknown) => ({
  description,
  content: { 'application/json': { example: { success: true, data, message: 'Success' } } },
});

const query = (name: string, description: string) => ({
  name,
  in: 'query',
  required: false,
  description,
  schema: { type: 'string' },
});

const task = {
  id: '<task id>',
  member: 'aditya',
  title: 'Finish DP sheet',
  dueDate: '2026-12-31',
  dueTime: '21:00',
  done: false,
  doneAt: null,
  createdAt: '2026-12-29T10:00:00.000Z',
};

const taskId = { name: 'id', in: 'path', required: true, schema: { type: 'string' } };

const entry = {
  member: 'aditya',
  date: '2026-12-29',
  dsa: 'fire',
  topics: ['SQL'],
  hours: 2.5,
  leave: false,
  updatedAt: '2026-12-29T15:30:00.000Z',
};

const secured = (operation: Record<string, unknown>) => ({
  tags: ['StudySync'],
  security: [{ studySyncAuth: [] }],
  ...operation,
  responses: {
    ...(operation.responses as Record<string, unknown>),
    401: error('Missing or expired token'),
    503: error('No JWT secret is configured'),
  },
});

export const studySyncPaths = {
  [`${BASE}/auth/login`]: {
    post: {
      tags: ['StudySync'],
      summary: 'Member login',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['username', 'password'],
              properties: {
                username: { type: 'string', enum: ['aditya', 'priyanka', 'anushka'] },
                password: { type: 'string', format: 'password' },
              },
            },
          },
        },
      },
      responses: {
        200: ok('Logged in', { username: 'aditya', name: 'Aditya', token: '<jwt>' }),
        400: error('Missing username or password'),
        401: error('Wrong username or password'),
        429: error('Too many failed attempts'),
        503: error('No JWT secret is configured'),
      },
    },
  },
  [`${BASE}/auth/register`]: {
    post: {
      tags: ['StudySync'],
      summary: 'Create your account (members only, once)',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['username', 'password'],
              properties: {
                username: { type: 'string', enum: ['aditya', 'priyanka', 'anushka'] },
                password: { type: 'string', format: 'password', minLength: 8 },
              },
            },
          },
        },
      },
      responses: {
        201: ok('Account created', { username: 'aditya', name: 'Aditya', token: '<jwt>' }),
        400: error('Not a member, or password too short or long'),
        409: error('The account already exists'),
        429: error('Too many failed attempts'),
        503: error('No JWT secret is configured'),
      },
    },
  },
  [`${BASE}/auth/me`]: {
    get: secured({
      summary: 'Current member',
      responses: { 200: ok('Member', { username: 'aditya', name: 'Aditya' }) },
    }),
  },
  [`${BASE}/members`]: {
    get: secured({
      summary: 'The three members',
      responses: { 200: ok('Members', [{ username: 'aditya', name: 'Aditya' }]) },
    }),
  },
  [`${BASE}/entries`]: {
    get: secured({
      summary: "Everyone's entries in a date range (default: this month, at most 366 days)",
      parameters: [
        query('from', 'YYYY-MM-DD'),
        query('to', 'YYYY-MM-DD'),
        query('member', 'aditya, priyanka or anushka'),
      ],
      responses: {
        200: ok('Entries', { from: '2026-12-01', to: '2026-12-31', entries: [entry] }),
        400: error('Invalid date, member or range'),
      },
    }),
  },
  [`${BASE}/entries/{date}`]: {
    patch: secured({
      summary: 'Create or change your own entry for a date',
      description:
        'Only the fields sent change. A future date accepts topics and leave, not a mark or hours. ' +
        'leave is your day off (4 a month): set or remove it for today or later, until the day ' +
        'ends at 5 AM. Marking an open day off gives it back. It can’t be sent with a mark.',
      parameters: [
        {
          name: 'date',
          in: 'path',
          required: true,
          description: 'YYYY-MM-DD. The study day ends at 5 AM Asia/Kolkata.',
          schema: { type: 'string', format: 'date' },
        },
      ],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              additionalProperties: false,
              properties: {
                dsa: { type: 'string', enum: ['fire', 'clown'], nullable: true },
                topics: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 80 } },
                hours: { type: 'number', minimum: 0, maximum: 24, nullable: true },
                leave: { type: 'boolean' },
              },
              example: { dsa: 'fire', topics: ['SQL'], hours: 2.5 },
            },
          },
        },
      },
      responses: {
        200: ok('Saved entry', entry),
        400: error(
          'Invalid date or fields, all 4 days off used, a day off on a marked or ended day, ' +
            'or marking a past day off',
        ),
      },
    }),
  },
  [`${BASE}/tasks`]: {
    get: secured({
      summary: 'Everyone’s pending tasks, and those done in the last 7 days',
      responses: { 200: ok('Tasks', { tasks: [task] }) },
    }),
    post: secured({
      summary: 'Add a task of your own (at most 50 pending)',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            example: { title: 'Finish DP sheet', dueDate: '2026-12-31', dueTime: '21:00' },
          },
        },
      },
      responses: {
        201: ok('Added', task),
        400: error('Bad title, date or time, a time with no date, or 50 already pending'),
      },
    }),
  },
  [`${BASE}/tasks/{id}`]: {
    patch: secured({
      summary: 'Change your own task, or mark it done',
      description:
        'dueDate and dueTime are India time. A time before 05:00 means the night after dueDate; ' +
        'no time means 5 AM the next morning.',
      parameters: [taskId],
      requestBody: {
        required: true,
        content: { 'application/json': { example: { done: true } } },
      },
      responses: {
        200: ok('Saved', task),
        400: error('Bad fields, or 50 already pending'),
        403: error('Someone else’s task'),
        404: error('No such task'),
      },
    }),
    delete: secured({
      summary: 'Delete your own task',
      parameters: [taskId],
      responses: {
        200: ok('Deleted', null),
        403: error('Someone else’s task'),
        404: error('No such task'),
      },
    }),
  },
  [`${BASE}/tasks/{id}/remind`]: {
    post: secured({
      summary: 'Remind a friend about their pending task (shares the 4-an-hour nudge limit)',
      parameters: [taskId],
      responses: {
        200: ok('sent is false if no device was reached', { sent: true }),
        400: error('Your own task, or already done'),
        404: error('No such task'),
        409: error('Your friend is on a day off'),
        429: error('4 nudges to this friend used this hour'),
      },
    }),
  },
  [`${BASE}/push/public-key`]: {
    get: secured({
      summary: 'Public key for subscribing to web push',
      responses: { 200: ok('Key', { publicKey: '<base64url VAPID public key>' }) },
    }),
  },
  [`${BASE}/push/subscribe`]: {
    post: secured({
      summary: 'Turn notifications on for this device',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            example: {
              endpoint: 'https://fcm.googleapis.com/fcm/send/<id>',
              keys: { p256dh: '<key>', auth: '<secret>' },
            },
          },
        },
      },
      responses: {
        200: ok('Saved', null),
        400: error('Invalid keys, or not a browser push service'),
      },
    }),
    delete: secured({
      summary: 'Turn notifications off for this device',
      requestBody: {
        required: true,
        content: {
          'application/json': { example: { endpoint: 'https://fcm.googleapis.com/fcm/send/<id>' } },
        },
      },
      responses: { 200: ok('Removed', null), 400: error('Invalid endpoint') },
    }),
  },
  [`${BASE}/nudge/{username}`]: {
    post: secured({
      summary: 'Send "Oye, DSA kiya?" to another member (up to 4 an hour per pair)',
      parameters: [
        {
          name: 'username',
          in: 'path',
          required: true,
          schema: { type: 'string', enum: ['aditya', 'priyanka', 'anushka'] },
        },
      ],
      responses: {
        200: ok('sent is false when no device could be reached', { sent: true }),
        400: error('You can’t nudge yourself'),
        404: error('No such member'),
        429: error('Already sent this member 4 nudges in the last hour'),
      },
    }),
  },
  [`${BASE}/month`]: {
    get: secured({
      summary: 'Planner month view',
      parameters: [query('month', 'YYYY-MM (default: this month)')],
      responses: {
        200: ok('Every day of the month', {
          month: '2026-12',
          today: '2026-12-29',
          members: [{ username: 'aditya', name: 'Aditya' }],
          days: [{ date: '2026-12-29', entries: { aditya: entry, priyanka: null, anushka: null } }],
        }),
        400: error('Invalid month'),
      },
    }),
  },
  [`${BASE}/summary`]: {
    get: secured({
      summary: 'Streaks, consistency, leaderboard, penalty jar, hours trend, topics, today',
      description:
        "Only fire days count. 'today' and streaks are always as of now; the rest is for the month.",
      parameters: [query('month', 'YYYY-MM (default: this month)')],
      responses: {
        200: ok('Summary', {
          month: '2026-12',
          today: {
            date: '2026-12-29',
            done: 1,
            marked: 1,
            total: 3,
            members: [{ username: 'aditya', name: 'Aditya', dsa: 'fire', leave: false }],
          },
          members: [
            {
              username: 'aditya',
              name: 'Aditya',
              currentStreak: 1,
              longestStreak: 1,
              fireDays: 1,
              clownDays: 0,
              daysCounted: 1,
              consistency: 100,
              totalHours: 2.5,
              leave: { used: 1, limit: 4 },
            },
          ],
          leaderboard: [
            {
              rank: 1,
              username: 'aditya',
              name: 'Aditya',
              fireDays: 1,
              consistency: 100,
              totalHours: 2.5,
            },
          ],
          penalty: {
            perClown: 10,
            perMissed: 20,
            members: [{ username: 'aditya', clowns: 0, missed: 0, amount: 0 }],
            owesMost: [],
          },
          hoursTrend: [{ date: '2026-12-29', aditya: 2.5, priyanka: null, anushka: null }],
          topics: [{ topic: 'SQL', total: 1, byMember: { aditya: 1, priyanka: 0, anushka: 0 } }],
        }),
        400: error('Invalid month'),
      },
    }),
  },
};
