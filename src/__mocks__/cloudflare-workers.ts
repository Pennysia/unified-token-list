/**
 * Minimal Node test shim for `cloudflare:workers` so Vitest can exercise
 * `WorkerEntrypoint` subclasses (both `fetch()` and RPC methods) directly.
 * Production builds in Wrangler use the real `cloudflare:workers` runtime module.
 */
export class WorkerEntrypoint<Env = unknown, Props = Record<string, never>> {
  protected ctx: ExecutionContext<Props>;
  protected env: Env;

  constructor(ctx: ExecutionContext<Props>, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
}
