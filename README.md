# Pennysia Curated Token Registry (`tokens.pennysia.com`)

Standalone Cloudflare Worker and canonical Solana mainnet token registry for Pennysia (`Pennysia/tokens`).

## Access Model (Two Ways Only)

1. **Public Showcase (`GET /` on `https://tokens.pennysia.com`)**
   - Fast, server-rendered HTML directory with category tabs, instant client-side search, verified badges, Token-2022 indicators, copyable mints, provenance pills, and direct **Trade on Pennysia** links to `https://upb.pennysia.com/t/[symbol]`.
   - Enforces a strict rotating-nonce CSP (`script-src 'nonce-...'`, `style-src 'nonce-...'`, `connect-src 'none'`). Zero API keys or private endpoints are ever embedded in HTML or client JavaScript.

2. **Strictly Private API & Service Binding RPC (No Public JSON Endpoints)**
   - There are **no** public JSON endpoints (`/list.json`, `/tokens.json`, `/api/v1/tokens/curated`, etc. all return `404 Not Found`).
   - `GET /private/v1/tokens` — requires `Authorization: Bearer <PENNYSIA_TOKENS_API_KEY>` (SHA-256 + constant-time compare). Fails closed with an opaque `404 Not Found` whenever unconfigured, missing, or invalid.
   - `GET /private/v1/overrides`, `POST /private/v1/overrides`, `DELETE /private/v1/overrides/:mint` — requires `Authorization: Bearer <ADMIN_TOKEN>` (SHA-256 + constant-time compare, opaque `404` on auth failure). Backed by optional Cloudflare KV (`OVERRIDES_KV`) with strict precedence: `blocked > override > data/curated.json`.
   - `GET /health` — minimal `{ "ok": true, "count": 69 }` health probe (never exposes mints or secrets).
   - **Cloudflare Service Binding RPC**: default export `PennysiaTokensWorker` extends `WorkerEntrypoint` and exposes `getPrivateRegistry()` so `upb.pennysia.com` can fetch the registry with zero internet hop.

## Local Development

```bash
corepack enable
pnpm install --frozen-lockfile
```

Create a local Wrangler secrets file (gitignored — never commit `.dev.vars` or `.env*`):

```bash
cat <<'EOF' > .dev.vars
PENNYSIA_TOKENS_API_KEY=replace-with-local-dev-secret
ADMIN_TOKEN=replace-with-local-admin-secret
EOF
```

Run checks and local Worker server:

```bash
pnpm validate     # Strictly validate data/curated.json (unique 32-byte Base58 mints, lists, HTTPS logos)
pnpm typecheck    # TypeScript strict check against @cloudflare/workers-types
pnpm test         # Vitest suite (auth fail-closed 404s, private contract, KV overrides, SSR CSP)
pnpm dev          # Start local Cloudflare Worker via wrangler dev
```

## Deploying to Cloudflare Workers (`tokens.pennysia.com`)

1. Configure custom domain and optional `OVERRIDES_KV` namespace in `wrangler.jsonc`:
   ```bash
   npx wrangler kv namespace create OVERRIDES_KV
   ```
   Uncomment `routes` (`tokens.pennysia.com`) and `kv_namespaces` in `wrangler.jsonc`.

2. Set production secrets via Wrangler (never put secrets in `wrangler.jsonc`):
   ```bash
   npx wrangler secret put PENNYSIA_TOKENS_API_KEY
   npx wrangler secret put ADMIN_TOKEN
   ```

3. Validate, test, and deploy:
   ```bash
   pnpm validate && pnpm typecheck && pnpm test && pnpm deploy
   ```

## Connecting `universal-prime-broker`

### Option A: Private HTTPS API

Set in `universal-prime-broker`'s server environment (never commit secrets):

```bash
PENNYSIA_TOKENS_URL=https://tokens.pennysia.com
PENNYSIA_TOKENS_API_KEY=<same secret configured via wrangler secret put>
```

Verify with `curl`:

```bash
# Unauthenticated requests return opaque 404 Not Found:
curl -i https://tokens.pennysia.com/private/v1/tokens

# Authenticated private fetch:
curl -sS https://tokens.pennysia.com/private/v1/tokens \
  -H "Authorization: Bearer ${PENNYSIA_TOKENS_API_KEY}" | jq '{updatedAt, tokenCount: (.tokens | length), verified: (.verifiedMints | length), blocked: .blockedMints}'
```

### Option B: Cloudflare Service Binding RPC (Zero Internet Hop)

Add a service binding in the consuming Worker's `wrangler.jsonc`:

```jsonc
{
  "services": [
    { "binding": "PENNYSIA_TOKENS", "service": "pennysia-tokens" }
  ]
}
```

Then invoke directly inside the Worker:

```ts
const registry = await env.PENNYSIA_TOKENS.getPrivateRegistry();
```

## Live Operator Overrides (`OVERRIDES_KV`)

```bash
# List active KV overrides
curl -sS https://tokens.pennysia.com/private/v1/overrides \
  -H "Authorization: Bearer ${ADMIN_TOKEN}"

# Block a mint immediately (no redeploy required)
curl -sS -X POST https://tokens.pennysia.com/private/v1/overrides \
  -H "Authorization: Bearer ${ADMIN_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"mint":"<SOLANA_MINT>","status":"blocked","notes":"Compromised mint"}'

# Remove an override (restores data/curated.json state)
curl -sS -X DELETE https://tokens.pennysia.com/private/v1/overrides/<SOLANA_MINT> \
  -H "Authorization: Bearer ${ADMIN_TOKEN}"
```
