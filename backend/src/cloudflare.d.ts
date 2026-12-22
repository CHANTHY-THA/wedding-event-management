declare module 'cloudflare:workers' {
  export const env: { 
    HYPERDRIVE: { connectionString: string },
    ALLOW_SANDBOX_PAYMENTS: string,
    /** Secret: `npx wrangler secret put RESEND_API_KEY`. */
    RESEND_API_KEY?: string,
    EMAIL_FROM?: string,
    APP_URL?: string
  };
}
declare module 'cloudflare:node' {
  export function handleAsNodeRequest(port: number, request: Request): Promise<Response>;
}