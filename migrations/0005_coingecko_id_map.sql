-- Reference identifiers ONLY (mint <-> coingecko_id). Zero CoinGecko market or price data.
CREATE TABLE IF NOT EXISTS coingecko_id_map (
  mint TEXT PRIMARY KEY,
  coingecko_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_coingecko_id_map_updated_at
  ON coingecko_id_map (updated_at DESC);
