-- Pennysia Tokens — Universal On-Chain Token Audits (D1)
-- Continuously audits ALL published tokens (prioritizing Token-2022 mints) via
-- Solana Mainnet RPC + RugCheck + Jupiter round-trip sellability probes.
-- Strictly zero CoinGecko data is ever persisted in D1.

CREATE TABLE IF NOT EXISTS token_audits (
  mint TEXT PRIMARY KEY,
  program TEXT NOT NULL DEFAULT 'spl-token',
  decimals INTEGER,
  rpc_verified INTEGER NOT NULL DEFAULT 0,
  mint_authority TEXT,
  freeze_authority TEXT,
  metadata_mutable INTEGER,
  critical_flags TEXT NOT NULL DEFAULT '[]',
  rugcheck_score REAL,
  lp_locked_pct REAL,
  rugcheck_danger INTEGER NOT NULL DEFAULT 0,
  roundtrip_sellable INTEGER,
  roundtrip_loss_bps INTEGER,
  origin_category TEXT,
  origin_label TEXT,
  audited_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_token_audits_audited_at
  ON token_audits (audited_at ASC);

CREATE INDEX IF NOT EXISTS idx_token_audits_program
  ON token_audits (program, rpc_verified);
