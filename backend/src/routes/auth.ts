import { Router, type CookieOptions } from 'express';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import {
  consumePasswordReset,
  createPasswordReset,
  RESET_LINK_MINUTES,
} from '../auth/password-resets.js';
import {
  hashPassword,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  verifyPassword,
} from '../auth/passwords.js';
import {
  createSession,
  deleteSession,
  deleteUserSessions,
  findSession,
  forgetCachedSessions,
  LAYOUT_MODES,
  SESSION_COOKIE,
  SESSION_DAYS,
  THEME_MODES,
  type LayoutMode,
  type SessionUser,
  type ThemeMode,
} from '../auth/sessions.js';
import type { Mailer } from '../email/mailer.js';
import { passwordResetEmail } from '../email/password-reset-email.js';
import { createAttemptLimiter, currentUser, HttpError, readCookie, requireUser } from '../http.js';

/** What the planner app needs to know about the signed-in user. */
export function sessionView(user: SessionUser) {
  return {
    email: user.email,
    name: user.name,
    role: user.role,
    wedding: { id: user.weddingId, name: user.weddingName },
    layoutMode: user.layoutMode,
    themeMode: user.themeMode,
  };
}

// Compared against when the email is unknown, so both cases take about as long.
const missingUserHash = hashPassword('not-a-real-password');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_RESET_LINK = 'This reset link is invalid or has expired. Please request a new one.';

export function authRoutes(db: Db, config: Config, mailer: Mailer): Router {
  const router = Router();
  const limiter = createAttemptLimiter(10, 15 * 60_000);
  // Every reset request counts, not only failures: each one may send an email.
  const resetEmailLimiter = createAttemptLimiter(5, 60 * 60_000);
  const resetAddressLimiter = createAttemptLimiter(20, 60 * 60_000);
  const resetLinkLimiter = createAttemptLimiter(10, 15 * 60_000);
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    path: '/',
  };

  router.post('/login', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const attemptKey = `${req.ip}|${email}`;
    limiter.check(attemptKey);

    const [user] = await db.query<{ id: number; password_hash: string }>(
      'SELECT id, password_hash FROM users WHERE email = $1',
      [email],
    );
    const valid = await verifyPassword(password, user?.password_hash ?? (await missingUserHash));
    // A user who belongs to no wedding has nothing to open yet.
    const [membership] = user && valid
      ? await db.query<{ wedding_id: number }>(
          'SELECT wedding_id FROM wedding_members WHERE user_id = $1 ORDER BY wedding_id LIMIT 1',
          [user.id],
        )
      : [];
    if (!user || !valid || !membership) {
      limiter.fail(attemptKey);
      throw new HttpError(401, 'That email and password do not match.');
    }
    limiter.reset(attemptKey);

    const token = await createSession(db, user.id, membership.wedding_id);
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_DAYS * 86_400_000 });
    res.json(sessionView((await findSession(db, token))!));
  });

  router.post('/logout', async (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) {
      await deleteSession(db, token);
    }
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.status(204).end();
  });

  /**
   * Emails a reset link. Answers the same way whether or not the email has an account, so the
   * form cannot be used to find out who is registered.
   */
  router.post('/forgot-password', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const language = req.body?.language === 'km' ? 'km' : 'en';
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      throw new HttpError(400, 'Enter a valid email address.');
    }
    const emailKey = `${req.ip}|${email}`;
    const addressKey = String(req.ip);
    resetEmailLimiter.check(emailKey);
    resetAddressLimiter.check(addressKey);
    resetEmailLimiter.fail(emailKey);
    resetAddressLimiter.fail(addressKey);

    const [user] = await db.query<{ id: number; name: string }>(
      'SELECT id, name FROM users WHERE email = $1',
      [email],
    );
    if (user) {
      const token = await createPasswordReset(db, user.id);
      // In the fragment (#), not the query: browsers never send it to servers or in Referer.
      const link = `${config.appUrl}/reset-password#token=${token}`;
      try {
        await mailer.send(
          passwordResetEmail({
            to: email,
            name: user.name,
            link,
            minutes: RESET_LINK_MINUTES,
            language,
          }),
        );
      } catch (error) {
        // Logged for us; the visitor gets the usual answer so it reveals nothing.
        console.error('Password reset email failed:', error instanceof Error ? error.message : error);
      }
    }
    res.status(204).end();
  });

  /** Sets a new password with a link from the email, then signs the user out everywhere. */
  router.post('/reset-password', async (req, res) => {
    const token = String(req.body?.token ?? '');
    const password = String(req.body?.password ?? '');
    const addressKey = String(req.ip);
    resetLinkLimiter.check(addressKey);
    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      throw new HttpError(
        400,
        `Choose a password between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`,
      );
    }

    // Hashing is slow, so do it before the transaction rather than while holding it open.
    const passwordHash = await hashPassword(password);
    const userId = await db.transaction(async (tx) => {
      const id = await consumePasswordReset(tx, token);
      if (id === null) {
        return null;
      }
      await tx.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
      // Other links from earlier requests must not work after the password changed.
      await tx.query('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [id]);
      await deleteUserSessions(tx, id);
      return id;
    });
    if (userId === null) {
      resetLinkLimiter.fail(addressKey);
      throw new HttpError(400, INVALID_RESET_LINK);
    }
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.status(204).end();
  });

  router.get('/me', requireUser(), (_req, res) => {
    res.json(sessionView(currentUser(res)!));
  });

  /** Switches the signed-in admin's own navigation layout. Only the couple (admin) role may. */
  router.put('/me/layout', requireUser('couple'), async (req, res) => {
    const layoutMode = req.body?.layoutMode as LayoutMode;
    if (!LAYOUT_MODES.includes(layoutMode)) {
      throw new HttpError(400, 'Choose the workspace or sidebar layout.');
    }
    const user = currentUser(res)!;
    await db.query('UPDATE users SET layout_mode = $2 WHERE id = $1', [user.userId, layoutMode]);
    // Sessions are remembered briefly; without this, other devices would show the old layout.
    forgetCachedSessions(user.userId);
    res.json(sessionView({ ...user, layoutMode }));
  });

  /** Sets the signed-in user's own colour theme. Every role may choose their own. */
  router.put('/me/theme', requireUser(), async (req, res) => {
    const themeMode = req.body?.themeMode as ThemeMode;
    if (!THEME_MODES.includes(themeMode)) {
      throw new HttpError(400, 'Choose the system, light or dark theme.');
    }
    const user = currentUser(res)!;
    await db.query('UPDATE users SET theme_mode = $2 WHERE id = $1', [user.userId, themeMode]);
    // Same as the layout: other devices must not keep showing the old theme from the cache.
    forgetCachedSessions(user.userId);
    res.json(sessionView({ ...user, themeMode }));
  });

  return router;
}
