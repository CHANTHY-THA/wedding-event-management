import type { Config } from '../config.js';

export interface Email {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Sends email. Routes only talk to this, so tests can catch messages instead of sending them. */
export interface Mailer {
  send(email: Email): Promise<void>;
}

/** Sends through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email). */
export class ResendMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(email: Email): Promise<void> {
    const response = await this.fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Resend refused the email (${response.status}): ${detail.slice(0, 300)}`);
    }
  }
}

/** For local development: prints the email, reset link included, to the API's console. */
export class ConsoleMailer implements Mailer {
  async send(email: Email): Promise<void> {
    console.log(`\n--- Email to ${email.to}: ${email.subject} ---\n${email.text}\n---\n`);
  }
}

/** Production without RESEND_API_KEY: say so in the log, but never print the link there. */
class UnconfiguredMailer implements Mailer {
  async send(email: Email): Promise<void> {
    console.error(`Email "${email.subject}" was not sent: RESEND_API_KEY is not set.`);
  }
}

export function createMailer(config: Config): Mailer {
  if (config.resendApiKey) {
    if (!config.appUrl) {
      throw new Error('APP_URL is required to send emails, e.g. https://your-domain.com.');
    }
    return new ResendMailer(config.resendApiKey, config.emailFrom);
  }
  return config.production ? new UnconfiguredMailer() : new ConsoleMailer();
}
