import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ResendMailer } from '../src/email/mailer.js';
import { createTestApi } from './helpers.js';

const NEW_PASSWORD = 'a-brand-new-password';

describe('password reset', () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeAll(async () => {
    api = await createTestApi();
  });

  afterAll(() => api.db.close());

  const requestReset = (email: string, language?: string) =>
    request(api.app).post('/api/auth/forgot-password').send({ email, language });

  /** Asks for a reset link and returns the token from the email it sent. */
  const resetToken = async (email: string) => {
    await requestReset(email).expect(204);
    const sent = api.sentEmails.at(-1)!;
    expect(sent.to).toBe(email);
    return sent.text.match(/#token=([\w-]+)/)![1];
  };

  const login = (email: string, password: string) =>
    request(api.app).post('/api/auth/login').send({ email, password });

  it('answers the same for known and unknown emails, and only emails real accounts', async () => {
    const before = api.sentEmails.length;
    const unknown = await requestReset('nobody@vows.local').expect(204);
    expect(api.sentEmails).toHaveLength(before);

    const known = await requestReset(' Admin@Vows.local ').expect(204);
    expect(known.body).toEqual(unknown.body);
    expect(api.sentEmails).toHaveLength(before + 1);

    const email = api.sentEmails.at(-1)!;
    expect(email.to).toBe('admin@vows.local');
    expect(email.subject).toBe('Reset your E-Planning password');
    expect(email.text).toContain('http://localhost:4200/reset-password#token=');
    expect(email.html).toContain('Simeng &amp; Chanthy');
  });

  it('writes the email in Khmer when asked', async () => {
    await requestReset('planner@vows.local', 'km').expect(204);
    expect(api.sentEmails.at(-1)!.subject).toBe('កំណត់ពាក្យសម្ងាត់ E-Planning របស់អ្នកឡើងវិញ');
  });

  it('rejects an address that is not an email', async () => {
    await requestReset('not-an-email').expect(400);
  });

  it('stores only a hash of the reset token', async () => {
    const token = await resetToken('staff@vows.local');
    expect(await api.db.query('SELECT 1 FROM password_resets WHERE token_hash = $1', [token])).toEqual(
      [],
    );
  });

  it('sets the new password once, then signs the user out everywhere', async () => {
    const signedIn = await api.signIn('helper@vows.local', 'vows-helper');
    const token = await resetToken('helper@vows.local');

    await request(api.app)
      .post('/api/auth/reset-password')
      .send({ token, password: NEW_PASSWORD })
      .expect(204);

    await signedIn.get('/api/auth/me').expect(401);
    await login('helper@vows.local', 'vows-helper').expect(401);
    await login('helper@vows.local', NEW_PASSWORD).expect(200);

    // The same link cannot be used again.
    await request(api.app)
      .post('/api/auth/reset-password')
      .send({ token, password: 'someone-elses-password' })
      .expect(400);
    await login('helper@vows.local', NEW_PASSWORD).expect(200);
  });

  it('cancels older links once the password has changed', async () => {
    const first = await resetToken('planner@vows.local');
    const second = await resetToken('planner@vows.local');
    await request(api.app)
      .post('/api/auth/reset-password')
      .send({ token: second, password: NEW_PASSWORD })
      .expect(204);
    await request(api.app)
      .post('/api/auth/reset-password')
      .send({ token: first, password: 'another-new-password' })
      .expect(400);
  });

  it('refuses an expired link', async () => {
    const token = await resetToken('admin@vows.local');
    await api.db.query(`UPDATE password_resets SET expires_at = now() - interval '1 minute'`);
    const response = await request(api.app)
      .post('/api/auth/reset-password')
      .send({ token, password: NEW_PASSWORD })
      .expect(400);
    expect(response.body.error).toContain('expired');
    await login('admin@vows.local', 'vows-admin').expect(200);
  });

  it('refuses a short password and keeps the link usable', async () => {
    const token = await resetToken('staff@vows.local');
    await request(api.app)
      .post('/api/auth/reset-password')
      .send({ token, password: 'short' })
      .expect(400);
    await request(api.app)
      .post('/api/auth/reset-password')
      .send({ token, password: NEW_PASSWORD })
      .expect(204);
  });

  it('limits how many emails one address can request', async () => {
    for (let count = 0; count < 5; count++) {
      await requestReset('limit@vows.local').expect(204);
    }
    await requestReset('limit@vows.local').expect(429);
  });

  it('gives the usual answer when the email cannot be sent', async () => {
    const failing = createApp(api.db, api.config, api.provider, {
      send: () => Promise.reject(new Error('Resend is down')),
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await request(failing)
      .post('/api/auth/forgot-password')
      .send({ email: 'admin@vows.local' })
      .expect(204);
    expect(log).toHaveBeenCalledWith('Password reset email failed:', 'Resend is down');
    log.mockRestore();
  });
});

describe('ResendMailer', () => {
  const email = { to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };

  it('sends the email through the Resend API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"id":"1"}', { status: 200 }));
    await new ResendMailer('re_test', 'E-Planning <no-reply@example.com>', fetchMock).send(email);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer re_test');
    expect(JSON.parse(String(init.body))).toEqual({
      from: 'E-Planning <no-reply@example.com>',
      to: ['a@example.com'],
      subject: 'Hi',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
  });

  it('reports a refused email as an error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('{"message":"Invalid from"}', { status: 422 }));
    await expect(new ResendMailer('re_test', 'x', fetchMock).send(email)).rejects.toThrow(
      'Resend refused the email (422)',
    );
  });
});
