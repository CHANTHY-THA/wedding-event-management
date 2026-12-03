import 'dotenv/config';
import { hashPassword } from '../auth/passwords.js';
import { loadConfig } from '../config.js';
import { connect } from '../db.js';

const email = process.env['TARGET_EMAIL']?.trim().toLowerCase();
const password = process.env['NEW_PASSWORD'];

if (!email || !password || password.length < 12) {
  console.error('Set TARGET_EMAIL and NEW_PASSWORD (at least 12 characters).');
  process.exit(1);
}

const db = await connect(loadConfig());
const rows = await db.query<{ id: number }>(
  'UPDATE users SET password_hash = $2 WHERE email = $1 RETURNING id',
  [email, await hashPassword(password)],
);
console.log(rows.length ? `Password updated for ${email}.` : `No user found for ${email}.`);
await db.close();