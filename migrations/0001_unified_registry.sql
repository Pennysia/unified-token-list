-- Pennysia Tokens — Unified Multi-Venue Automated Verification Registry (D1)
-- Compliance invariant: NEVER stores CoinGecko data (prices, logos, or market stats
-- from CoinGecko remain strictly in-memory with <= 24h eviction). Stores only
-- on-chain Solana RPC, RugCheck, and DEX/launchpad provenance & verification states.

CREATE TABLE IF NOT EXISTS discovered_tokens (
  mint TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  decimals INTEGER,
  program TEXT NOT NULL DEFAULT 'spl-token',
  logo_url TEXT,
  website TEXT,
  twitter TEXT,
  telegram TEXT,
  launchpad TEXT,
  graduated_pool TEXT,
  listed_venues TEXT NOT NULL DEFAULT '[]',
  tier TEXT NOT NULL DEFAULT 'screened',
  verification_path TEXT,
  rpc_verified INTEGER NOT NULL DEFAULT 0,
  mint_authority_revoked INTEGER,
  freeze_authority_revoked INTEGER,
  metadata_mutable INTEGER,
  rugcheck_score REAL,
  lp_locked_pct REAL,
  liquidity_usd REAL,
  volume_24h_usd REAL,
  organic_volume_24h_usd REAL,
  sell_volume_24h_usd REAL,
  num_buys_24h INTEGER,
  num_sells_24h INTEGER,
  traders_24h INTEGER,
  holders INTEGER,
  organic_score REAL,
  top_holders_pct REAL,
  dev_balance_pct REAL,
  price_usd REAL,
  change_24h_pct REAL,
  market_cap_usd REAL,
  fdv_usd REAL,
  passed_gates TEXT NOT NULL DEFAULT '[]',
  failed_gates TEXT NOT NULL DEFAULT '[]',
  created_at_ms INTEGER,
  first_seen_at INTEGER NOT NULL,
  last_verified_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_discovered_tokens_tier_verified
  ON discovered_tokens (tier, last_verified_at);

CREATE INDEX IF NOT EXISTS idx_discovered_tokens_last_verified
  ON discovered_tokens (last_verified_at);

CREATE TABLE IF NOT EXISTS pipeline_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_at INTEGER NOT NULL,
  discovered_count INTEGER NOT NULL DEFAULT 0,
  evaluated_count INTEGER NOT NULL DEFAULT 0,
  promoted_count INTEGER NOT NULL DEFAULT 0,
  revoked_count INTEGER NOT NULL DEFAULT 0,
  rugcheck_rejected INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_pipeline_runs_run_at
  ON pipeline_runs (run_at DESC);
