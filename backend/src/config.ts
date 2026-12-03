/** Server settings, read once from environment variables. Secrets never live in the code. */
export interface Config {
  port: number;
  /** Neon PostgreSQL connection string. */
  databaseUrl: string;
  /** Send cookies only over HTTPS. On in production; off for http://localhost. */
  secureCookies: boolean;
  /** Which payment provider confirms orders. 'sandbox' lets testers mark orders paid. */
  paymentProvider: 'sandbox';
  /** Lets the sandbox provider run in production. Only for demos with test data. */
  allowSandboxPayments?: boolean;
  /** Minutes before an unpaid order and its QR expire. */
  orderTtlMinutes: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env['NODE_ENV'] === 'production';

  if (!env['DATABASE_URL']) {
    throw new Error('DATABASE_URL is required. Set it to your Neon PostgreSQL connection string.');
  }

  return {
    port: Number(env['PORT'] ?? 3000),
    databaseUrl: env['DATABASE_URL'],
    secureCookies: env['SECURE_COOKIES'] ? env['SECURE_COOKIES'] === 'true' : production,
    paymentProvider: 'sandbox',
    allowSandboxPayments: env['ALLOW_SANDBOX_PAYMENTS'] === 'true',
    orderTtlMinutes: Number(env['ORDER_TTL_MINUTES'] ?? 15),
  };
}