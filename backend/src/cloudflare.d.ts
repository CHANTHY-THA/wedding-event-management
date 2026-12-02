declare module 'cloudflare:workers' {
  export const env: { 
    HYPERDRIVE: { connectionString: string },
    ALLOW_SANDBOX_PAYMENTS: string
  };
}
declare module 'cloudflare:node' {
  export function handleAsNodeRequest(port: number, request: Request): Promise<Response>;
}