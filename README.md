# Pennysia Token Directory & Registry (`tokens.pennysia.com`)

Standalone Cloudflare Worker powering Pennysia's multi-source 1,400+ Solana mainnet token aggregator, `tokens.xyz`-parity public asset directory, and strictly private registry API (`Pennysia/tokens`).

## Multi-Source Aggregation & Precedence

The Worker aggregates up to four upstream & curated sources in parallel with a 3-minute in-memory cache and single-flight promise deduplication:

1. **KV Operator Overrides (`OVERRIDES_KV`)** — `blocked` mints are excluded from `tokens` and added to `blockedMints`; `verified` / `listed` overrides take highest metadata & status precedence.
2. **Pennysia Curated Seed (`data/curated.json`)** — canonical Solana mainnet tokens with `"pennysia"` provenance, `verified` status, and curated categories.
3. **Solana Foundation (`tokens.xyz` v2)** — enabled when `TOKENS_XYZ_API_KEY` is configured; fetches all 8 curated lists (`majors`, `currencies`, `lsts`, `rwas`, `etfs`, `metals`, `stocks`, `pre-ipo-t-tokens`) plus bounded `/v2/variants` market and operator advisory enrichment.
4. **Jupiter Verified v2** — fetches `lite-api.jup.ag/tokens/v2/tag?query=verified` (or `api.jup.ag/tokens/v2/tag?query=verified` with `JUPITER_API_KEY`), enriching `decimals`, `program` (SPL vs Token-2022), mint/freeze authority safety, `organicScore`, `liquidityUsd`, and `holders`.
5. **CoinGecko Solana Ecosystem** — fetches `coins/markets?category=solana-ecosystem` (2 pages / 500 coins) + `coins/list?include_platform=true`, enriching live spot price, 1h/24h/7d changes, market cap, FDV, rank, 24h volume, and supply metrics.
   - **Compliance invariant:** CoinGecko data lives **only** in short-lived in-memory cache (<= 5 min fresh TTL, hard ceiling <= 15 min) and is **never** written to Cloudflare KV or disk.

Every upstream source fails closed silently to an empty map on missing key, timeout (5s), HTTP 429, or upstream error — never synthesizing fake prices or quotes.

## Access Model

1. **Public Asset Directory (`GET /`) & Dedicated Asset Detail (`GET /token/:mint`)**
   - `GET /`: Dark/light obsidian directory with KPI strip (`Total Tokens`, `Verified`, `Curated Lists`, `Active Sources`), category tabs with live counts, instant search (symbol, name, mint), `All` / `Verified` filter, sorting (`Market Cap`, `24h Volume`, `24h Change`, `Rank`, `Symbol`), progressive pagination (50 rows per page + "Show more"), copyable mints, and `Trade →` links to `https://upb.pennysia.com/t/[symbol]`.
   - `GET /token/:mint`: Dedicated asset detail page with identity header, Solscan & website links, Market & Supply grid (`—` for missing metrics — never synthesized `0`), Risk & Safety Signals (`Mint Authority`, `Freeze Authority`, `Operator Advisory`, `Organic Score`), 4-source Attestation Matrix, and curated categories/notes. Returns a clean `404` HTML page for unknown, invalid, or blocked mints.
   - Both pages enforce a strict rotating-nonce CSP (`script-src 'nonce-...'`, `style-src 'nonce-...'`, `connect-src 'none'`), zero inline styles or event handlers, and zero leaked secrets or private routes.

2. **Strictly Private API & Service Binding RPC (Zero Public JSON Token Endpoints)**
   - All public JSON paths (`/list.json`, `/tokens.json`, `/api/v1/tokens/curated`, etc.) return opaque `404 Not Found`.
   - `GET /private/v1/tokens` — requires `Authorization: Bearer <PENNYSIA_TOKENS_API_KEY>` (SHA-256 + constant-time compare). Returns opaque `404 Not Found` whenever unconfigured, missing, or invalid.
   - Payload shape (`PennysiaPrivateRegistryPayload`):
     `{ updatedAt, totalCount, verifiedCount, sourcesActive, lists, tokens, verifiedMints, blockedMints }`
   - `GET /private/v1/overrides`, `POST /private/v1/overrides`, `DELETE /private/v1/overrides/:mint` — requires `Authorization: Bearer <ADMIN_TOKEN>` (opaque `404` on auth failure). Backed by optional `OVERRIDES_KV`.
   - `GET /health` — minimal `{ ok, count, totalCount, sourcesActive }` probe (never exposes mints or secrets).
   - **Cloudflare Service Binding RPC**: default export `PennysiaTokensWorker` extends `WorkerEntrypoint` and exposes `getPrivateRegistry()` for zero-hop Worker-to-Worker calls from `upb.pennysia.com`.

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
# Optional upstream enrichment keys:
# TOKENS_XYZ_API_KEY=
# JUPITER_API_KEY=
# COINGECKO_API_KEY=
# COINGECKO_PLAN=demo
EOF
```

Run checks, operator CLIs, and local Worker server:

```bash
pnpm validate           # Strictly validate data/curated.json (unique 32-byte Base58 mints, lists, HTTPS logos)
pnpm audit:registry     # Schema, coverage, and symbol-collision audit (add --rpc for live Solana mainnet RPC verification)
pnpm curate add ...     # Safely add or update a curated mint in data/curated.json
pnpm override list      # Manage live KV overrides via /private/v1/overrides (requires ADMIN_TOKEN)
pnpm typecheck          # TypeScript strict check against @cloudflare/workers-types
pnpm test               # Vitest suite (classifier, SWR cache, blocked precedence, fail-closed upstreams, CSP, SEO, private API)
pnpm dev                # Start local Cloudflare Worker via wrangler dev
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
   npx wrangler secret put TOKENS_XYZ_API_KEY
   npx wrangler secret put JUPITER_API_KEY
   npx wrangler secret put COINGECKO_API_KEY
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
  -H "Authorization: Bearer ${PENNYSIA_TOKENS_API_KEY}" | jq '{updatedAt, totalCount, verifiedCount, sourcesActive, blocked: .blockedMints}'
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

Use the built-in CLI (`ADMIN_TOKEN` + `PENNYSIA_TOKENS_URL` in your environment):

```bash
# List active KV overrides
PENNYSIA_TOKENS_URL=https://tokens.pennysia.com pnpm override list

# Block a mint immediately (no redeploy required)
PENNYSIA_TOKENS_URL=https://tokens.pennysia.com pnpm override block --mint <SOLANA_MINT> --notes "Compromised mint"

# Upsert a live verified override
PENNYSIA_TOKENS_URL=https://tokens.pennysia.com pnpm override upsert --mint <SOLANA_MINT> --status verified --lists defi

# Remove an override (restores data/curated.json state)
PENNYSIA_TOKENS_URL=https://tokens.pennysia.com pnpm override delete --mint <SOLANA_MINT>
```
