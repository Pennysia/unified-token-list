-- Migration 0007: D1-backed operator token overrides for live console management
-- Stores ONLY operator-authored metadata/overrides (status, symbol, name, decimals,
-- program, lists, official links, canonical genesisAt, notes, and coingeckoId reference).
-- Strictly zero CoinGecko market/price/volume/sparkline data is ever stored here.

CREATE TABLE IF NOT EXISTS token_overrides (
  mint TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_token_overrides_updated_at
  ON token_overrides (updated_at DESC);
