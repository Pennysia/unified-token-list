# Contributing to Pennysia Unified Token List

Thank you for helping keep Solana token verification transparent, accurate, and safe. This repository powers [tokens.pennysia.com](https://tokens.pennysia.com) and is open sourced under the MIT License so anyone can propose tokens, improve safety checks, or fork and self-host their own instance.

## 1. Add or Update a Curated Solana Token

1. Install dependencies:
   ```bash
   corepack enable
   pnpm install --frozen-lockfile
   ```
2. Add or update the canonical Solana mainnet mint using the CLI (never hand-edit invalid schema fields):
   ```bash
   pnpm curate add \
     --mint <BASE58_SOLANA_MINT> \
     --symbol <SYMBOL> \
     --name "<ASSET_NAME>" \
     --decimals <DECIMALS> \
     --program <spl-token|token-2022> \
     --lists <comma,separated,lists> \
     --website <https://...>
   ```
   Valid curated lists: `majors`, `stablecoins`, `lsts`, `defi`, `rwas`, `stocks`, `memes`, `ai`, `depin`, `perps`.
3. Verify locally before opening a pull request:
   ```bash
   pnpm typecheck
   pnpm validate
   pnpm audit:registry --rpc --logos
   pnpm test
   ```
4. Open a pull request using the `add-token.md` template and include the official website, mint source, and verification output.

## 2. Report a Malicious, Spoofed, or Insolvent Mint

If you discover a compromised bridge wrapper, honeypot, symbol impersonator, or exploit mint:

- Open an issue or pull request adding the mint to `data/blocked.json` with a clear technical reason and public reference link (postmortem, on-chain transaction, or official issuer advisory).
- For urgent zero-day threats, follow [SECURITY.md](SECURITY.md) instead of posting exploit mechanics publicly.

## 3. Code, Filtration Gates & UI Contributions

We welcome PRs that:
- Add or refine Solana-only source connectors (no EVM, BSC, Hyperliquid, or non-Solana chains).
- Tighten Token-2022 extension checks, RugCheck rules, anti-spoof protection, or sellability probes.
- Fix bugs or accessibility issues in the SSR directory, `/token/:mint` pages, or `/methodology`.

## Non-Negotiable Repository Invariants

Every pull request must uphold these rules:

1. **No secrets in git.** Never commit `.env`, `.dev.vars`, API keys, or bearer tokens. Use `.env.example` with empty values for new configuration keys.
2. **Fail closed.** Missing prices, stale ages, failed RPC checks, or unverified metrics must return `null` (or reject the candidate), never a synthesized value or `0`.
3. **Solana mainnet mints only.** Every curated and blocked entry must be a unique, valid 32-byte Base58 Solana mint address (never an EVM address or non-Solana chain ID).
4. **Zero CoinGecko persistence.** CoinGecko data may only exist in short-lived in-memory cache and must never be written to D1, KV, or disk.
5. **Strict rotating-nonce CSP.** No inline `style=""` attributes, no `on*=` HTML event handlers, and no `'unsafe-inline'` in `script-src` or `style-src`. Use pure DOM creation APIs in client scripts.
6. **Exact pinned dependencies.** Do not add dependencies casually; keep exact versions and update `pnpm-lock.yaml` cleanly when approved.
7. **Self-host friendly.** Keep the repository forkable without depending on Pennysia's private Cloudflare resources or production secrets.

## Verification Checklist

CI runs on every pull request:

```bash
pnpm typecheck
pnpm validate
pnpm audit:registry
pnpm test
pnpm exec wrangler deploy --dry-run
```
