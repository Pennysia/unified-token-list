# Pennysia Unified Token List (`tokens.pennysia.com`)

[![CI](https://github.com/Pennysia/unified-token-list/actions/workflows/ci.yml/badge.svg)](https://github.com/Pennysia/unified-token-list/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-0f0f0f.svg)](LICENSE)
[![Live Directory](https://img.shields.io/badge/Live-tokens.pennysia.com-019e64.svg)](https://tokens.pennysia.com)

![Pennysia Unified Token List](public/social-banner.jpg)

Open-source Cloudflare Worker and multi-source Solana token verification engine powering [tokens.pennysia.com](https://tokens.pennysia.com) and Pennysia's web application, shared with the Solana community under the MIT License.

- **Live directory:** [tokens.pennysia.com](https://tokens.pennysia.com)
- **Verification specification:** [tokens.pennysia.com/methodology](https://tokens.pennysia.com/methodology)
- **Source & PRs:** [github.com/Pennysia/unified-token-list](https://github.com/Pennysia/unified-token-list)
- **Main website:** [pennysia.com](https://pennysia.com)

## Why This Exists

Solana mints thousands of tokens every day, and legitimate assets often launch on a single venue before major token lists index them. At the same time, most new mints are spoofed, inactive, or carry dangerous Token-2022 extensions.

Pennysia Unified Token List aggregates established registries and live Solana DEX venues into one curated, continuously audited directory while separating **who issued the asset** from **which data source observed it**.

## Key Features & Filtration Highlights

- **Continuously verified Solana tokens across registries, CoinGecko (in-memory), and live DEX venues:** 168 curated canonical mints (`data/curated.json`, including institutional stablecoins), `tokens.xyz`, Jupiter Verified v2, Sanctum LSTs, Raydium, Orca, Backpack Exchange (crypto + `.US` tokenized equities), Sunrise (Wormhole/LayerZero gateway assets), PumpSwap, Raydium LaunchLab, Meteora DLMM/DAMM v2, DexScreener, GeckoTerminal pools, and in-memory CoinGecko market data & verified profiles.
- **6-stage deterministic filtration pipeline:**
  1. Blocklist & emergency kill-switch (`data/blocked.json`, Raydium blacklist, optional `OVERRIDES_KV`).
  2. Unified multi-venue discovery (Solana mainnet only).
  3. Direct Solana Mainnet RPC & Token-2022 extension audits (`getMultipleAccounts`, revoked authorities, rejecting critical extensions like `PermanentDelegate`, active `TransferHook`, mutable/non-zero `TransferFeeConfig`, `Pausable`, `NonTransferable`, `DefaultAccountState=Frozen`, and `MintCloseAuthority`).
  4. RugCheck risk scoring, LP lock checks, sniper-correlation guards, and two-sided sellability verification for graduated launchpad tokens.
  5. 3-source price consensus, anti-spoof ticker collision defense, and wash-pool filtering.
  6. Continuous Cloudflare Cron (`*/10 * * * *`) + D1 sweeps with auto-revocation when liquidity collapses or safety checks degrade.
- **Deduplicated Asset Issuer vs. Data Source categorization:** filter by issuer (BlackRock, Circle, Ondo, Backed / xStocks, Backpack Securities, Superstate, Jito, Pump.fun, and more), data source (`Pennysia Curated`, `tokens.xyz`, `Jupiter`, `CoinGecko`, `Orca`, `Raydium`, `Launchpads` — with smooth circular Pennysia brand icons), **Trading Hours** (`24/7` vs `Weekdays` for equities/commodities), and **Settlement** (`AMM` vs `Mint/Redeem`).
- **Native SOL L1 handling:** correctly distinguishes native `SOL` as a gas token rather than an SPL token wrapper.
- **UPB-style GlobalSearch modal:** interactive header search bar (`/` or `⌘K` / `Ctrl+K`) with a left category rail, 5-tab LED dot-sparkline feed carousel, `All` / `Watchlist` / `Recent` sortable market table, and full-screen mobile/tablet modal.
- **Interactive LED dot-matrix sparklines & 4-range token detail pages (`/token/:mint`):** 24H/1W/1M/1Y price charts with real directional volume bar sub-charts (Jupiter Datapi candle volumes with in-memory CoinGecko fallback, never synthesized), synchronized 15-second live price & chart ticks with a pulsing live dot and right-axis pill, official-only project & social links (Solscan, direct CoinGecko coin link, Website, X, Telegram, Discord, and GitHub sourced strictly from curated canonical records and live CoinGecko `/coins/{id}` profiles — never unverified Jupiter, launchpad, or DexScreener metadata), stacked pair logos for Solana DEX markets, and on-demand live telemetry fallbacks.
- **Hard security invariants:**
  - Zero CoinGecko market/price/volume data persisted to D1, KV, disk, or edge cache (in-memory cache only; D1 `coingecko_id_map` stores strictly `mint <-> coingecko_id` reference identifiers).
  - Fail-closed `null` for any missing or unobserved metric (never synthesized `0`).
  - Strict rotating-nonce CSP (`script-src 'nonce-...'`, `style-src 'nonce-...'`; `connect-src 'self'` on `/`, `/token/:mint`, and `/methodology` strictly for same-origin HMAC-gated `/_live/ticks` and `/_live/catalog`, `connect-src 'none'` on `404`), zero inline `style=""` or `on*=` attributes.

## How It Compares

| Capability | `solana-labs/token-list` (archived) | Closed hosted registries (e.g. `tokens.xyz`) | **Pennysia Unified Token List** |
|---|---|---|---|
| License & self-hosting | MIT (static JSON, archived) | Closed backend / API-key gated | **MIT, self-hostable Cloudflare Worker + D1** |
| Multi-venue discovery | Manual PRs only | Curated registry | **14+ registries, RWAs, stocks, LSTs & launchpads** |
| Token-2022 RPC extension audits | None | Opaque server-side | **Automated on-chain RPC + CI audits** |
| RugCheck & sellability probes | None | Varies | **Live RugCheck + two-sided sellability checks** |
| Official-only social links | Unvalidated | Varies | **Strictly curated + live CoinGecko profiles** |
| Volume & real-time chart sync | Static list only | Hosted UI | **24H/1W/1M/1Y dot charts + volume bars + 15s ticks** |
| CoinGecko data compliance | N/A | N/A | **In-memory only (zero D1/KV/disk persistence)** |

## Access Model & Hosted Resources

- **Public SSR UI (`tokens.pennysia.com`):**
  - `GET /` (verified Solana token directory & highlights)
  - `GET /token/:mint` (asset detail page, security audit signals, Solana markets)
  - `GET /methodology` (live verification specification and pipeline counts)
  - `GET /health` (minimal health probe without exposing mints or secrets)
  - `GET /robots.txt` and `GET /sitemap.xml`
- **Internal live endpoints (same-origin UI only):**
  - `GET /_live/ticks` serves compact 15-second spot price & 24h change ticks for `/` and `/token/:mint` from a shared Jupiter Price v3 batch cache (constant upstream call budget, pauses in background tabs).
  - `GET /_live/catalog` serves the compact deferred directory catalog (`Cache-Control: private, max-age=60`) so initial SSR HTML stays fast and compact on `/`, `/token/:mint`, and `/methodology`.
  - Both endpoints are strictly gated on `Sec-Fetch-Site: same-origin`, `Origin`/`Referer` matching `tokens.pennysia.com` or `*.pennysia.com`, and a rotating hourly HMAC page token (`x-pennysia-tick-token`) — zero CORS headers and opaque `404 Not Found` to external callers.
- **Strictly Private API (Pennysia's hosted instance):**
  - `GET /private/v1/tokens`, `/private/v1/overrides*`, and `POST /private/v1/sweep` require bearer authentication (`PENNYSIA_TOKENS_API_KEY` for read, `ADMIN_TOKEN` for overrides/sweep; SHA-256 + timing-safe compare) and return opaque `404 Not Found` whenever unconfigured, missing, or invalid.
  - Cloudflare Service Binding RPC (`env.PENNYSIA_TOKENS.getPrivateRegistry()`) is reserved for Pennysia's own web application so external traffic never consumes Pennysia's Workers or D1 quota.
  - **Want programmatic access?** Fork this repository and deploy your own instance on your Cloudflare account using the steps below.

## Fork & Self-Host on Cloudflare Workers

Anyone can fork this repository and run an independent instance on their own Cloudflare Workers + D1 account without consuming Pennysia's resources.

1. **Fork and install dependencies:**
   ```bash
   git clone https://github.com/<YOUR_USER>/unified-token-list.git
   cd unified-token-list
   corepack enable
   pnpm install --frozen-lockfile
   ```

2. **Create your own Cloudflare D1 database and update `wrangler.jsonc`:**
   ```bash
   npx wrangler d1 create my-solana-tokens
   ```
   Copy the returned `database_id` into `wrangler.jsonc` under `d1_databases[0].database_id` (and update `name` / `database_name` as desired). Also **remove or replace the `routes` block (`tokens.pennysia.com`)** in `wrangler.jsonc` — otherwise Cloudflare rejects the deploy for a domain you do not own.

3. **Apply D1 migrations:**
   ```bash
   npx wrangler d1 migrations apply my-solana-tokens --remote
   ```
   (For local development, run `npx wrangler d1 migrations apply my-solana-tokens --local`.)

4. **Optional: create an `OVERRIDES_KV` namespace** for instant kill-switch overrides without redeploying:
   ```bash
   npx wrangler kv namespace create OVERRIDES_KV
   ```
   Then uncomment `kv_namespaces` in `wrangler.jsonc` with your namespace ID.

5. **Configure your own secrets** (never commit secrets or `.dev.vars`):
   ```bash
   npx wrangler secret put PENNYSIA_TOKENS_API_KEY
   npx wrangler secret put ADMIN_TOKEN
   # Optional upstream enrichment & RPC keys:
   npx wrangler secret put SOLANA_RPC_URL
   npx wrangler secret put TOKENS_XYZ_API_KEY
   npx wrangler secret put JUPITER_API_KEY
   npx wrangler secret put SUNRISE_API_KEY
   npx wrangler secret put COINGECKO_API_KEY
   # Optional non-secret var in wrangler.jsonc "vars" (or .dev.vars locally):
   # COINGECKO_PLAN = "pro" | "demo"
   ```
   Setting `PENNYSIA_TOKENS_API_KEY` (or `ADMIN_TOKEN`) also ensures consistent cross-isolate HMAC signing for `/_live/ticks` and `/_live/catalog`.

6. **Validate and deploy:**
   ```bash
   pnpm typecheck && pnpm validate && pnpm test && pnpm run deploy
   ```

7. **Connect your own app** via authenticated HTTPS (`Authorization: Bearer <PENNYSIA_TOKENS_API_KEY>` on `GET /private/v1/tokens`) or a Cloudflare Service Binding (`getPrivateRegistry()`).

## Local Development

Create a gitignored `.dev.vars` file based on `.env.example`:

```bash
cp .env.example .dev.vars
# Fill in local PENNYSIA_TOKENS_API_KEY and ADMIN_TOKEN (e.g. openssl rand -hex 32)
```

Available commands:

```bash
pnpm dev              # Start local Cloudflare Worker via wrangler dev
pnpm typecheck        # TypeScript strict check
pnpm validate         # Validate data/curated.json (unique Base58 Solana mints, lists, HTTPS logos)
pnpm audit:registry   # Schema, coverage, and symbol-collision audit (add --rpc --logos for live checks)
pnpm curate add ...   # Safely add or update a curated mint in data/curated.json
pnpm override list    # Manage live KV overrides via /private/v1/overrides (requires ADMIN_TOKEN; optional PENNYSIA_TOKENS_URL)
pnpm test             # Run Vitest unit & integration suite
pnpm run deploy       # Deploy Worker to your Cloudflare account
```

## Contributing via Pull Request

Community contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for full details and invariants:

- **Add a verified Solana token:** run `pnpm curate add ...`, verify on-chain with `pnpm audit:registry --rpc --logos`, run `pnpm typecheck && pnpm validate && pnpm test`, and open a PR using the `add-token.md` template.
- **Report a malicious or insolvent mint:** submit evidence for `data/blocked.json` (or see [SECURITY.md](SECURITY.md) for urgent zero-day threats).
- **Improve filtration gates, connectors, or UI:** open a PR against `main`. All CI checks run automatically.

## Pennysia Production Deployment (`tokens.pennysia.com`)

For Pennysia's own deployment:
1. Ensure D1 migrations in `migrations/` are applied to `pennysia-tokens-registry`.
2. Ensure the `routes` entry (`tokens.pennysia.com` custom domain) is configured in `wrangler.jsonc`.
3. Confirm secrets (`PENNYSIA_TOKENS_API_KEY`, `ADMIN_TOKEN`, and optional enrichment/RPC keys) are configured via `wrangler secret put`.
4. Run `pnpm typecheck && pnpm validate && pnpm audit:registry && pnpm test && pnpm run deploy`.

## License

MIT License. See [LICENSE](LICENSE).
