declare module 'cloudflare:workers' {
  export const env: { HYPERDRIVE: { connectionString: string } };
}
declare module 'cloudflare:node' {
  export function handleAsNodeRequest(port: number, request: Request): Promise<Response>;
}