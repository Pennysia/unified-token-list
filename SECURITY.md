# Security Policy

## Reporting a Vulnerability or Active Token Exploit

If you find a security vulnerability in this Worker, an authentication bypass on `/private/v1/*`, a CSP bypass, or an active exploit affecting a mint listed in `data/curated.json` or served on `tokens.pennysia.com`:

- **Do not open a public issue with exploit steps or leaked credentials.**
- Report it privately via GitHub Security Advisories at [github.com/Pennysia/unified-token-list/security/advisories](https://github.com/Pennysia/unified-token-list/security/advisories) (or contact `@pennysialabs` with a request for a private security channel).

Please include:
1. Affected file, endpoint, or Solana mint address.
2. Reproduction steps or on-chain transaction signatures.
3. Expected impact and suggested mitigation (if known).

## Compromised Mints & Emergency Revocation

Verified tokens can be removed immediately without a full redeployment using the operator override blocklist (`OVERRIDES_KV`) and permanently recorded in `data/blocked.json`.

## Secret Hygiene

- Never commit `.dev.vars`, `.env*` (other than `.env.example`), API keys, or bearer tokens.
- Fork operators must generate their own `PENNYSIA_TOKENS_API_KEY` and `ADMIN_TOKEN` values (`openssl rand -hex 32`) and store them only via `wrangler secret put`.
- Unauthenticated or invalid requests to `/private/v1/tokens`, `/private/v1/overrides`, and `POST /private/v1/sweep` intentionally return opaque `404 Not Found`.

## Scope

This repository covers Solana token discovery, verification, SSR display, and private registry serving on Cloudflare Workers. It does not hold private keys, execute swaps, or sign on-chain transactions.
