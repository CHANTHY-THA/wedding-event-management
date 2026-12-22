import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../db.js';

/** How long a reset link works. */
export const RESET_LINK_MINUTES = 30;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Creates a one-time reset token for a user and returns it for the email link. Only its hash is
 * stored. Earlier links stay valid until they expire; a successful reset cancels all of them.
 */
export async function createPasswordReset(db: Db, userId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  // Housekeeping: links that expired more than a day ago are of no use to anyone.
  await db.query(`DELETE FROM password_resets WHERE expires_at < now() - interval '1 day'`);
  await db.query(
    `INSERT INTO password_resets (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(mins => $3))`,
    [hashToken(token), userId, RESET_LINK_MINUTES],
  );
  return token;
}

/**
 * Marks a token used and returns its user, or null when it is unknown, expired or already used.
 * One UPDATE does both, so two requests racing with the same link cannot both succeed.
 */
export async function consumePasswordReset(db: Db, token: string): Promise<number | null> {
  if (!token || token.length > 100) {
    return null;
  }
  const [row] = await db.query<{ user_id: number }>(
    `UPDATE password_resets SET used_at = now()
      WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
      RETURNING user_id`,
    [hashToken(token)],
  );
  return row?.user_id ?? null;
}
