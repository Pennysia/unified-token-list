-- Pennysia Tokens — On-Chain Jupiter Sparklines Cache & Exact Small Holder Count (D1)
-- Compliance invariant: NEVER stores CoinGecko data. `onchain_sparklines` stores ONLY
-- Jupiter Datapi on-chain DEX hourly candles (24h TTL). `token_audits.holders_count`
-- stores exact on-chain holder totals verified via Solana RPC `getTokenLargestAccounts`
-- strictly when fewer than 20 non-zero token accounts exist.

CREATE TABLE IF NOT EXISTS onchain_sparklines (
  mint TEXT PRIMARY KEY,
  points_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_onchain_sparklines_updated_at
  ON onchain_sparklines (updated_at DESC);

ALTER TABLE token_audits ADD COLUMN holders_count INTEGER;
