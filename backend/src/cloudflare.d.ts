declare module 'cloudflare:workers' {
  export const env: { 
    HYPERDRIVE: { connectionString: string },
    ALLOW_SANDBOX_PAYMENTS: string,
    /** Secret: `npx wrangler secret put RESEND_API_KEY`. */
    RESEND_API_KEY?: string,
    EMAIL_FROM?: string,
    APP_URL?: string,
    /**
     * R2 bucket for uploaded photos (wrangler.jsonc `r2_buckets`). Without it, photos stay in
     * the database as before.
     */
    FILES?: import('./files/file-store.js').R2BucketLike
  };
}
declare module 'cloudflare:node' {
  export function handleAsNodeRequest(port: number, request: Request): Promise<Response>;
}