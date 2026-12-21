-- Pennysia Tokens — Stateful Paginated Crawler Cursors & On-Chain DEX Enrichment Cache (D1)
-- Compliance invariant: NEVER stores CoinGecko data. Stores only pagination cursors and
-- Jupiter/DEX on-chain metadata & pool metrics for Orca, Raydium, and Sanctum mints.

CREATE TABLE IF NOT EXISTS crawl_cursors (
  source_id TEXT PRIMARY KEY,
  next_page INTEGER NOT NULL DEFAULT 1,
  next_cursor TEXT,
  total_discovered INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS registry_enrichment (
  mint TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  decimals INTEGER NOT NULL,
  program TEXT NOT NULL DEFAULT 'spl-token',
  logo_url TEXT,
  website TEXT,
  twitter TEXT,
  telegram TEXT,
  price_usd REAL,
  market_cap_usd REAL,
  fdv_usd REAL,
  liquidity_usd REAL,
  volume_24h_usd REAL,
  change_24h_pct REAL,
  holders INTEGER,
  organic_score REAL,
  mint_authority_revoked INTEGER,
  freeze_authority_revoked INTEGER,
  launchpad TEXT,
  graduated_pool TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_registry_enrichment_updated_at
  ON registry_enrichment (updated_at DESC);
