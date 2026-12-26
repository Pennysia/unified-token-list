-- Pennysia Tokens — SSOT On-Chain Metrics & Scalability Indexes (D1)
-- Compliance invariant: NEVER stores CoinGecko data. Adds strictly Jupiter/DEX on-chain
-- buy/sell swap flow and first-pool/mint deployment timestamps to `registry_enrichment`,
-- plus composite indexes for O(log N) symbol-collision, liquidity-ranked, and reverse
-- CoinGecko ID lookups as the registry scales to 10,000+ mints.

ALTER TABLE registry_enrichment ADD COLUMN buy_volume_24h_usd REAL;
ALTER TABLE registry_enrichment ADD COLUMN sell_volume_24h_usd REAL;
ALTER TABLE registry_enrichment ADD COLUMN created_at_ms INTEGER;

CREATE INDEX IF NOT EXISTS idx_discovered_tokens_symbol_tier
  ON discovered_tokens (symbol COLLATE NOCASE, tier);

CREATE INDEX IF NOT EXISTS idx_discovered_tokens_tier_liq
  ON discovered_tokens (tier, liquidity_usd DESC);

CREATE INDEX IF NOT EXISTS idx_registry_enrichment_liq
  ON registry_enrichment (liquidity_usd DESC);

CREATE INDEX IF NOT EXISTS idx_coingecko_id_map_cg_id
  ON coingecko_id_map (coingecko_id);
