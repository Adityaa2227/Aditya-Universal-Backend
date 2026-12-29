// Creates the three StudySync accounts, or resets their passwords.
// Run with: npm run studysync:create-users
// It writes to whatever MONGODB_URI points at. Passwords are typed in when it runs;
// they are never read from arguments, files or environment variables.

import readline from 'readline';
import { Writable } from 'stream';
import { env } from '../src/config/env';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { MEMBERS } from '../src/modules/study-sync/study-sync.members';
import { ensureStudySyncIndexes, StudyMember } from '../src/modules/study-sync/study-sync.model';
import { StudySyncService } from '../src/modules/study-sync/study-sync.service';

let hidden = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
// Ctrl+C: leave at once, the open database connection would otherwise keep the script alive.
rl.on('SIGINT', () => process.exit(130));

const ask = (question: string, secret = false): Promise<string> =>
  new Promise((resolve) => {
    hidden = false;
    rl.question(question, (answer) => {
      if (secret) process.stdout.write('\n');
      hidden = false;
      resolve(answer);
    });
    hidden = secret; // the question is already printed; hide what gets typed
  });

/** Returns the new password, or null to leave an existing account as it is. */
const askPassword = async (name: string, exists: boolean): Promise<string | null> => {
  for (;;) {
    const hint = exists ? ' (Enter keeps the current one)' : '';
    const password = await ask(`New password for ${name}${hint}: `, true);
    if (!password && exists) return null;
    if (password.length < 8 || Buffer.byteLength(password) > 72) {
      console.log('Use 8 to 72 characters.');
      continue;
    }
    if (password !== (await ask('Type it again: ', true))) {
      console.log('Those did not match.');
      continue;
    }
    return password;
  }
};

const main = async (): Promise<void> => {
  if (!process.stdin.isTTY) throw new Error('Run this in an interactive terminal.');

  const host = env.MONGODB_URI.replace(/^.*?\/\/(?:[^@/]*@)?/, '').split(/[/?]/)[0];
  if ((await ask(`Write StudySync accounts to ${host}? (yes/no) `)).trim() !== 'yes') return;

  await connectDatabase();
  await ensureStudySyncIndexes();
  for (const { username, name } of MEMBERS) {
    const exists = Boolean(await StudyMember.exists({ username }));
    const password = await askPassword(name, exists);
    if (password === null) continue;
    await StudySyncService.setPassword(username, password);
    console.log(`${exists ? 'Updated' : 'Created'} ${username}`);
  }
};

main()
  .catch((err: Error) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    rl.close();
    await disconnectDatabase();
  });
