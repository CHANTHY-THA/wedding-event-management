import 'dotenv/config';
import { deleteUserSessions } from '../auth/sessions.js';
import { hashPassword, MIN_PASSWORD_LENGTH } from '../auth/passwords.js';
import { loadConfig } from '../config.js';
import { connect } from '../db.js';

const email = process.env['TARGET_EMAIL']?.trim().toLowerCase();
const password = process.env['NEW_PASSWORD'];

if (!email || !password || password.length < MIN_PASSWORD_LENGTH) {
  console.error(`Set TARGET_EMAIL and NEW_PASSWORD (at least ${MIN_PASSWORD_LENGTH} characters).`);
  process.exit(1);
}

const db = await connect(loadConfig());
const rows = await db.query<{ id: number }>(
  'UPDATE users SET password_hash = $2 WHERE email = $1 RETURNING id',
  [email, await hashPassword(password)],
);
if (rows[0]) {
  // Same as a reset by email: anyone signed in with the old password is signed out.
  await deleteUserSessions(db, rows[0].id);
}
console.log(rows.length ? `Password updated for ${email}.` : `No user found for ${email}.`);
await db.close();