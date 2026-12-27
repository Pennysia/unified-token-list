import { classifyTokenOrigin } from "./filtration.js";
import { fetchBackpackSolanaSource } from "./sources/backpack.js";
import { fetchCoinGeckoSource } from "./sources/coingecko.js";
import {
  evaluateLaunchpadCandidate,
  fetchVerifiedLaunchpadSource,
  type LaunchpadTokenRecord,
  type RawLaunchpadCandidate,
} from "./sources/launchpads.js";
import {
  fetchJupiterSparklinesByMints,
  fetchJupiterTokensByMints,
  fetchJupiterVerifiedSource,
  type JupiterTokenRecord,
} from "./sources/jupiter.js";
import { fetchOrcaWhitelistedSource } from "./sources/orca.js";
import { fetchRaydiumMintListSource } from "./sources/raydium.js";
import {
  evaluateRugCheckSafety,
  fetchRugCheckSummaries,
} from "./sources/rugcheck.js";
import { fetchSanctumLstSource } from "./sources/sanctum.js";
import { checkRoundTripSellabilityBatch } from "./sources/sellability.js";
import {
  fetchExactSmallHolderCount,
  inspectSolanaMintsOnChain,
} from "./sources/solana-rpc.js";
import { fetchSunriseSolanaSource } from "./sources/sunrise.js";
import { fetchTokensXyzSource } from "./sources/tokens-xyz.js";
import {
  type CrawlCursorState,
  DEFAULT_CRAWL_CURSORS,
  enrichMintsViaDexScreener,
  fetchMultiVenueDiscovery,
  type VenueDiscoveryRecord,
} from "./sources/venues.js";
import {
  type CuratedSeedToken,
  isSafeHttpsUrl,
  isValidSolanaMint,
  type TokenOverride,
  type TokenProgram,
  validateOverrideInput,
  type WorkerEnv,
} from "./types.js";

/** Auto-verified D1 entries older than 72h without re-verification are excluded (fail closed). */
export const D1_AUTO_VERIFIED_MAX_AGE_MS = 72 * 60 * 60 * 1000;
/** Re-verify oldest auto-verified entries every 2 hours during Cron sweeps for auto-revocation. */
const D1_REVERIFY_INTERVAL_MS = 2 * 60 * 60 * 1000;
const D1_REVERIFY_BATCH_SIZE = 40;
/** D1 Jupiter/DEX enrichment cache TTL for Sunrise/Backpack/Orca/Raydium/Sanctum mints (zero CoinGecko data). */
export const D1_REGISTRY_ENRICHMENT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const D1_ENRICHMENT_BATCH_SIZE = 600;
/** D1 Jupiter Datapi on-chain sparkline cache TTL (24h, zero CoinGecko data). */
export const D1_ONCHAIN_SPARKLINE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const D1_SPARKLINE_BACKFILL_BATCH_SIZE = 60;
const D1_RWA_HOLDER_BACKFILL_BATCH_SIZE = 12;
/** Paginated in-memory CoinGecko Solana mint reference scan size (zero CoinGecko data stored). */
const D1_CG_SCAN_BATCH_SIZE = 300;
const D1_CG_SCAN_AUDIT_MAX = 24;
const D1_CG_SCAN_SELL_PROBE_MAX = 6;

interface DiscoveredTokenRow {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  program: string;
  logo_url: string | null;
  website: string | null;
  twitter: string | null;
  telegram: string | null;
  launchpad: string | null;
  graduated_pool: string | null;
  listed_venues: string;
  tier: string;
  verification_path: string | null;
  rpc_verified: number;
  mint_authority_revoked: number | null;
  freeze_authority_revoked: number | null;
  metadata_mutable: number | null;
  rugcheck_score: number | null;
  lp_locked_pct: number | null;
  liquidity_usd: number | null;
  volume_24h_usd: number | null;
  organic_volume_24h_usd: number | null;
  sell_volume_24h_usd: number | null;
  num_buys_24h: number | null;
  num_sells_24h: number | null;
  traders_24h: number | null;
  holders: number | null;
  organic_score: number | null;
  top_holders_pct: number | null;
  dev_balance_pct: number | null;
  price_usd: number | null;
  change_24h_pct: number | null;
  market_cap_usd: number | null;
  fdv_usd: number | null;
  created_at_ms: number | null;
  last_verified_at: number;
}

/** Universal on-chain audits in `token_audits` remain valid for 7 days and continuously rotate via Cron. */
export const D1_UNIVERSAL_AUDIT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const D1_UNIVERSAL_AUDIT_BATCH_SIZE = 30;

export interface PersistedTokenAudit {
  mint: string;
  program: TokenProgram;
  decimals: number | null;
  rpcVerified: boolean;
  mintAuthorityRevoked: boolean | null;
  freezeAuthorityRevoked: boolean | null;
  metadataMutable: boolean | null;
  criticalFlags: string[];
  rugcheckScore: number | null;
  lpLockedPct: number | null;
  rugcheckDanger: boolean;
  roundtripSellable: boolean | null;
  roundtripLossBps: number | null;
  holdersCount?: number | null;
  auditedAt: number;
}

interface TokenAuditRow {
  mint: string;
  program: string;
  decimals: number | null;
  rpc_verified: number;
  mint_authority: string | null;
  freeze_authority: string | null;
  metadata_mutable: number | null;
  critical_flags: string;
  rugcheck_score: number | null;
  lp_locked_pct: number | null;
  rugcheck_danger: number;
  roundtrip_sellable: number | null;
  roundtrip_loss_bps: number | null;
  holders_count: number | null;
  audited_at: number;
}

export interface SweepRunResult {
  enabled: boolean;
  discoveredCount: number;
  evaluatedCount: number;
  promotedCount: number;
  revokedCount: number;
  rugcheckRejected: number;
  sellabilityRejected?: number;
  universalAuditedCount?: number;
  enrichedRegistryCount?: number;
  cgDiscoveredPromoted?: number;
  sparklinesCachedCount?: number;
  rwaHoldersBackfilled?: number;
  durationMs: number;
}

interface OnChainSparklineRow {
  mint: string;
  points_json: string;
  updated_at: number;
}

interface CrawlCursorRow {
  source_id: string;
  next_page: number;
  next_cursor: string | null;
}

interface RegistryEnrichmentRow {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  program: string;
  logo_url: string | null;
  website: string | null;
  twitter: string | null;
  telegram: string | null;
  price_usd: number | null;
  market_cap_usd: number | null;
  fdv_usd: number | null;
  liquidity_usd: number | null;
  volume_24h_usd: number | null;
  change_24h_pct: number | null;
  holders: number | null;
  organic_score: number | null;
  mint_authority_revoked: number | null;
  freeze_authority_revoked: number | null;
  launchpad: string | null;
  graduated_pool: string | null;
  tags: string;
  buy_volume_24h_usd?: number | null;
  sell_volume_24h_usd?: number | null;
  created_at_ms?: number | null;
  updated_at: number;
}

function parseJsonStringArray(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === "string" && v.length > 0);
  } catch {
    return [];
  }
}

function boolFromInt(v: number | null | undefined): boolean | null {
  if (v === 1) return true;
  if (v === 0) return false;
  return null;
}

function intFromBool(v: boolean | null | undefined): number | null {
  if (v === true) return 1;
  if (v === false) return 0;
  return null;
}

function rowToLaunchpadRecord(row: DiscoveredTokenRow): LaunchpadTokenRecord | null {
  if (!isValidSolanaMint(row.mint) || !row.symbol || !row.name) return null;
  const program: TokenProgram =
    row.program === "token-2022" ? "token-2022" : "spl-token";
  const logoUrl = row.logo_url && isSafeHttpsUrl(row.logo_url) ? row.logo_url : null;
  const website = row.website && isSafeHttpsUrl(row.website) ? row.website : null;
  const twitter = row.twitter && isSafeHttpsUrl(row.twitter) ? row.twitter : null;
  const telegram = row.telegram && isSafeHttpsUrl(row.telegram) ? row.telegram : null;

  return {
    mint: row.mint,
    symbol: row.symbol,
    name: row.name,
    decimals: typeof row.decimals === "number" ? row.decimals : null,
    program,
    logoUrl,
    website,
    twitter,
    telegram,
    launchpad: row.launchpad ?? "pump.fun",
    graduatedPool: row.graduated_pool,
    createdAtMs: row.created_at_ms,
    priceUsd: row.price_usd,
    change1hPct: null,
    change24hPct: row.change_24h_pct,
    marketCapUsd: row.market_cap_usd,
    fdvUsd: row.fdv_usd,
    liquidityUsd: row.liquidity_usd,
    volume24hUsd: row.volume_24h_usd,
    organicVolume24hUsd: row.organic_volume_24h_usd,
    sellVolume24hUsd: row.sell_volume_24h_usd,
    numBuys24h: row.num_buys_24h,
    numSells24h: row.num_sells_24h,
    volume1hUsd: null,
    trades1h: null,
    traders1h: null,
    trades24h:
      row.num_buys_24h !== null || row.num_sells_24h !== null
        ? (row.num_buys_24h ?? 0) + (row.num_sells_24h ?? 0)
        : null,
    traders24h: row.traders_24h,
    holders: row.holders,
    circulatingSupply: null,
    totalSupply: null,
    organicScore: row.organic_score,
    mintAuthorityDisabled: boolFromInt(row.mint_authority_revoked),
    freezeAuthorityDisabled: boolFromInt(row.freeze_authority_revoked),
    topHoldersPct: row.top_holders_pct,
    devBalancePct: row.dev_balance_pct,
    listedVenues: parseJsonStringArray(row.listed_venues),
    tags: [],
    rpcVerified: row.rpc_verified === 1,
    metadataMutable: boolFromInt(row.metadata_mutable),
    rugcheckScore: row.rugcheck_score,
    lpLockedPct: row.lp_locked_pct,
    verificationPath:
      row.verification_path === "single-venue-rpc+rugcheck"
        ? "single-venue-rpc+rugcheck"
        : "jupiter+rpc",
  };
}

export async function loadCrawlCursorsFromD1(
  db: D1Database | undefined,
): Promise<CrawlCursorState> {
  const cursors: CrawlCursorState = { ...DEFAULT_CRAWL_CURSORS };
  if (!db) return cursors;
  try {
    const res = await db
      .prepare("SELECT source_id, next_page, next_cursor FROM crawl_cursors")
      .all<CrawlCursorRow>();
    for (const row of res.results ?? []) {
      const p = Number.isFinite(row.next_page) && row.next_page >= 1 ? Math.trunc(row.next_page) : 1;
      switch (row.source_id) {
        case "raydium-v3":
          cursors.raydiumPage = Math.max(2, p);
          break;
        case "meteora-dlmm":
          cursors.meteoraDlmmPage = p;
          break;
        case "orca-v2":
          cursors.orcaPage = p;
          cursors.orcaCursor = row.next_cursor ?? null;
          break;
        case "pumpswap-gt":
          cursors.pumpswapPage = Math.max(2, p);
          break;
        case "launchlab-gt":
          cursors.launchlabPage = Math.max(2, p);
          break;
        case "meteora-damm-gt":
          cursors.meteoraDammPage = Math.max(2, p);
          break;
        case "pumpfun-live":
          cursors.pumpLiveOffset = Math.max(0, Number.isFinite(row.next_page) ? Math.trunc(row.next_page) : 0);
          break;
        case "gt-solana-pools":
          cursors.gtSolanaPage = Math.max(1, Math.min(10, p));
          break;
      }
    }
  } catch {
    // Non-fatal when migration 0003 is not yet applied
  }
  return cursors;
}

export async function loadNamedCursorOffsetFromD1(
  db: D1Database | undefined,
  sourceId: string,
): Promise<number> {
  if (!db) return 0;
  try {
    const row = await db
      .prepare("SELECT next_page FROM crawl_cursors WHERE source_id = ?")
      .bind(sourceId)
      .first<{ next_page: number }>();
    if (row && Number.isFinite(row.next_page) && row.next_page >= 0) {
      return Math.trunc(row.next_page);
    }
  } catch {
    // Non-fatal
  }
  return 0;
}

export async function saveNamedCursorOffsetInD1(
  db: D1Database | undefined,
  sourceId: string,
  nextOffset: number,
  discoveredDelta: number,
  nowMs: number,
): Promise<void> {
  if (!db) return;
  try {
    await db
      .prepare(
        `INSERT INTO crawl_cursors (source_id, next_page, next_cursor, total_discovered, updated_at)
         VALUES (?, ?, NULL, ?, ?)
         ON CONFLICT(source_id) DO UPDATE SET
           next_page = excluded.next_page,
           total_discovered = crawl_cursors.total_discovered + excluded.total_discovered,
           updated_at = excluded.updated_at`,
      )
      .bind(sourceId, Math.max(0, Math.trunc(nextOffset)), Math.max(0, discoveredDelta), nowMs)
      .run();
  } catch {
    // Non-fatal
  }
}

export async function saveCrawlCursorsInD1(
  db: D1Database | undefined,
  next: CrawlCursorState | undefined,
  _discoveredDelta: number,
  nowMs: number,
): Promise<void> {
  if (!db || !next) return;
  const entries: Array<[string, number, string | null]> = [
    ["raydium-v3", next.raydiumPage, null],
    ["meteora-dlmm", next.meteoraDlmmPage, null],
    ["orca-v2", next.orcaPage, next.orcaCursor],
    ["pumpswap-gt", next.pumpswapPage, null],
    ["launchlab-gt", next.launchlabPage, null],
    ["meteora-damm-gt", next.meteoraDammPage, null],
    ["pumpfun-live", next.pumpLiveOffset, null],
    ["gt-solana-pools", next.gtSolanaPage, null],
  ];
  try {
    await db.batch(
      entries.map(([sourceId, nextPage, nextCursor]) =>
        db
          .prepare(
            `INSERT INTO crawl_cursors (source_id, next_page, next_cursor, total_discovered, updated_at)
             VALUES (?, ?, ?, 0, ?)
             ON CONFLICT(source_id) DO UPDATE SET
               next_page = excluded.next_page,
               next_cursor = excluded.next_cursor,
               updated_at = excluded.updated_at`,
          )
          .bind(sourceId, nextPage, nextCursor, nowMs),
      ),
    );
  } catch {
    // Non-fatal
  }
}

/**
 * Loads freshly cached Jupiter/DEX on-chain enrichment records for Orca/Raydium/Sanctum mints
 * from D1 `registry_enrichment` (24h TTL, strictly zero CoinGecko data).
 */
export async function loadRegistryEnrichmentFromD1(
  db: D1Database | undefined,
  nowMs: number = Date.now(),
): Promise<Map<string, JupiterTokenRecord>> {
  const result = new Map<string, JupiterTokenRecord>();
  if (!db) return result;
  const minUpdatedAt = nowMs - D1_REGISTRY_ENRICHMENT_MAX_AGE_MS;
  try {
    const query = await db
      .prepare(
        `SELECT * FROM registry_enrichment
         WHERE updated_at >= ?
         LIMIT 5000`,
      )
      .bind(minUpdatedAt)
      .all<RegistryEnrichmentRow>();
    for (const row of query.results ?? []) {
      if (!isValidSolanaMint(row.mint)) continue;
      result.set(row.mint, {
        mint: row.mint,
        symbol: row.symbol,
        name: row.name,
        decimals: row.decimals,
        program: row.program === "token-2022" ? "token-2022" : "spl-token",
        logoUrl: row.logo_url && isSafeHttpsUrl(row.logo_url) ? row.logo_url : null,
        website: row.website && isSafeHttpsUrl(row.website) ? row.website : null,
        twitter: row.twitter && isSafeHttpsUrl(row.twitter) ? row.twitter : null,
        telegram: row.telegram && isSafeHttpsUrl(row.telegram) ? row.telegram : null,
        priceUsd: row.price_usd,
        marketCapUsd: row.market_cap_usd,
        fdvUsd: row.fdv_usd,
        liquidityUsd: row.liquidity_usd,
        circulatingSupply: null,
        totalSupply: null,
        holders: row.holders,
        organicScore: row.organic_score,
        change24hPct: row.change_24h_pct,
        volume24hUsd: row.volume_24h_usd,
        buyVolume24hUsd: row.buy_volume_24h_usd ?? null,
        sellVolume24hUsd: row.sell_volume_24h_usd ?? null,
        createdAtMs: row.created_at_ms ?? null,
        mintAuthorityRevoked: boolFromInt(row.mint_authority_revoked),
        freezeAuthorityRevoked: boolFromInt(row.freeze_authority_revoked),
        launchpad: row.launchpad,
        graduatedPool: row.graduated_pool,
        tags: parseJsonStringArray(row.tags),
        enrichmentOnly: true,
      });
    }
  } catch {
    // Non-fatal if migration 0003 not yet applied
  }
  return result;
}

export async function upsertRegistryEnrichmentInD1(
  db: D1Database | undefined,
  records: ReadonlyMap<string, JupiterTokenRecord>,
  nowMs: number = Date.now(),
): Promise<number> {
  if (!db || records.size === 0) return 0;
  const buildStatements = (withExtended: boolean): D1PreparedStatement[] => {
    const stmts: D1PreparedStatement[] = [];
    for (const r of records.values()) {
      stmts.push(
        withExtended
          ? db
              .prepare(
                `INSERT INTO registry_enrichment (
                   mint, symbol, name, decimals, program, logo_url, website, twitter, telegram,
                   price_usd, market_cap_usd, fdv_usd, liquidity_usd, volume_24h_usd,
                   change_24h_pct, holders, organic_score, mint_authority_revoked,
                   freeze_authority_revoked, launchpad, graduated_pool, tags,
                   buy_volume_24h_usd, sell_volume_24h_usd, created_at_ms, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(mint) DO UPDATE SET
                   symbol = excluded.symbol,
                   name = excluded.name,
                   decimals = excluded.decimals,
                   program = excluded.program,
                   logo_url = COALESCE(excluded.logo_url, registry_enrichment.logo_url),
                   website = COALESCE(excluded.website, registry_enrichment.website),
                   twitter = COALESCE(excluded.twitter, registry_enrichment.twitter),
                   telegram = COALESCE(excluded.telegram, registry_enrichment.telegram),
                   price_usd = excluded.price_usd,
                   market_cap_usd = excluded.market_cap_usd,
                   fdv_usd = excluded.fdv_usd,
                   liquidity_usd = excluded.liquidity_usd,
                   volume_24h_usd = excluded.volume_24h_usd,
                   change_24h_pct = excluded.change_24h_pct,
                   holders = excluded.holders,
                   organic_score = excluded.organic_score,
                   mint_authority_revoked = excluded.mint_authority_revoked,
                   freeze_authority_revoked = excluded.freeze_authority_revoked,
                   launchpad = COALESCE(excluded.launchpad, registry_enrichment.launchpad),
                   graduated_pool = COALESCE(excluded.graduated_pool, registry_enrichment.graduated_pool),
                   tags = excluded.tags,
                   buy_volume_24h_usd = excluded.buy_volume_24h_usd,
                   sell_volume_24h_usd = excluded.sell_volume_24h_usd,
                   created_at_ms = COALESCE(excluded.created_at_ms, registry_enrichment.created_at_ms),
                   updated_at = excluded.updated_at`,
              )
              .bind(
                r.mint,
                r.symbol,
                r.name,
                r.decimals,
                r.program,
                r.logoUrl,
                r.website,
                r.twitter ?? null,
                r.telegram ?? null,
                r.priceUsd,
                r.marketCapUsd,
                r.fdvUsd,
                r.liquidityUsd,
                r.volume24hUsd,
                r.change24hPct,
                r.holders,
                r.organicScore,
                intFromBool(r.mintAuthorityRevoked),
                intFromBool(r.freezeAuthorityRevoked),
                r.launchpad ?? null,
                r.graduatedPool ?? null,
                JSON.stringify(r.tags),
                r.buyVolume24hUsd ?? null,
                r.sellVolume24hUsd ?? null,
                r.createdAtMs ?? null,
                nowMs,
              )
          : db
              .prepare(
                `INSERT INTO registry_enrichment (
                   mint, symbol, name, decimals, program, logo_url, website, twitter, telegram,
                   price_usd, market_cap_usd, fdv_usd, liquidity_usd, volume_24h_usd,
                   change_24h_pct, holders, organic_score, mint_authority_revoked,
                   freeze_authority_revoked, launchpad, graduated_pool, tags, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(mint) DO UPDATE SET
                   symbol = excluded.symbol,
                   name = excluded.name,
                   decimals = excluded.decimals,
                   program = excluded.program,
                   logo_url = COALESCE(excluded.logo_url, registry_enrichment.logo_url),
                   website = COALESCE(excluded.website, registry_enrichment.website),
                   twitter = COALESCE(excluded.twitter, registry_enrichment.twitter),
                   telegram = COALESCE(excluded.telegram, registry_enrichment.telegram),
                   price_usd = excluded.price_usd,
                   market_cap_usd = excluded.market_cap_usd,
                   fdv_usd = excluded.fdv_usd,
                   liquidity_usd = excluded.liquidity_usd,
                   volume_24h_usd = excluded.volume_24h_usd,
                   change_24h_pct = excluded.change_24h_pct,
                   holders = excluded.holders,
                   organic_score = excluded.organic_score,
                   mint_authority_revoked = excluded.mint_authority_revoked,
                   freeze_authority_revoked = excluded.freeze_authority_revoked,
                   launchpad = COALESCE(excluded.launchpad, registry_enrichment.launchpad),
                   graduated_pool = COALESCE(excluded.graduated_pool, registry_enrichment.graduated_pool),
                   tags = excluded.tags,
                   updated_at = excluded.updated_at`,
              )
              .bind(
                r.mint,
                r.symbol,
                r.name,
                r.decimals,
                r.program,
                r.logoUrl,
                r.website,
                r.twitter ?? null,
                r.telegram ?? null,
                r.priceUsd,
                r.marketCapUsd,
                r.fdvUsd,
                r.liquidityUsd,
                r.volume24hUsd,
                r.change24hPct,
                r.holders,
                r.organicScore,
                intFromBool(r.mintAuthorityRevoked),
                intFromBool(r.freezeAuthorityRevoked),
                r.launchpad ?? null,
                r.graduatedPool ?? null,
                JSON.stringify(r.tags),
                nowMs,
              ),
      );
    }
    return stmts;
  };
  let written = 0;
  try {
    const statements = buildStatements(true);
    // D1 batch limit safety: chunk writes in groups of 80 statements
    for (let i = 0; i < statements.length; i += 80) {
      await db.batch(statements.slice(i, i + 80));
      written += Math.min(80, statements.length - i);
    }
  } catch {
    // Graceful fallback when migration 0006 has not yet been applied
    written = 0;
    try {
      const legacy = buildStatements(false);
      for (let i = 0; i < legacy.length; i += 80) {
        await db.batch(legacy.slice(i, i + 80));
        written += Math.min(80, legacy.length - i);
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          message: "d1 upsertRegistryEnrichmentInD1 failed",
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }
  return written;
}

/**
 * Loads freshly cached Jupiter Datapi on-chain 7D sparklines from D1 `onchain_sparklines`
 * (24h TTL, strictly zero CoinGecko data).
 */
export async function loadOnChainSparklinesFromD1(
  db: D1Database | undefined,
  nowMs: number = Date.now(),
): Promise<Map<string, readonly number[]>> {
  const result = new Map<string, readonly number[]>();
  if (!db) return result;
  const minUpdatedAt = nowMs - D1_ONCHAIN_SPARKLINE_MAX_AGE_MS;
  try {
    const query = await db
      .prepare(
        `SELECT mint, points_json, updated_at FROM onchain_sparklines
         WHERE updated_at >= ?
         LIMIT 3000`,
      )
      .bind(minUpdatedAt)
      .all<OnChainSparklineRow>();
    for (const row of query.results ?? []) {
      if (!isValidSolanaMint(row.mint)) continue;
      try {
        const parsed: unknown = JSON.parse(row.points_json);
        if (!Array.isArray(parsed) || parsed.length < 2) continue;
        const nums = parsed.filter(
          (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0,
        );
        if (nums.length >= 2) result.set(row.mint, nums);
      } catch {
        // Ignore malformed JSON row
      }
    }
  } catch {
    // Non-fatal if migration 0004 not yet applied
  }
  return result;
}

/**
 * Persists Jupiter Datapi on-chain hourly candle sparklines in D1 `onchain_sparklines`.
 * NEVER pass CoinGecko sparklines into this function.
 */
export async function upsertOnChainSparklinesInD1(
  db: D1Database | undefined,
  sparklines: ReadonlyMap<string, readonly number[]>,
  nowMs: number = Date.now(),
): Promise<number> {
  if (!db || sparklines.size === 0) return 0;
  const statements: D1PreparedStatement[] = [];
  for (const [mint, points] of sparklines) {
    if (!isValidSolanaMint(mint) || points.length < 2) continue;
    statements.push(
      db
        .prepare(
          `INSERT INTO onchain_sparklines (mint, points_json, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(mint) DO UPDATE SET
             points_json = excluded.points_json,
             updated_at = excluded.updated_at`,
        )
        .bind(mint, JSON.stringify(points), nowMs),
    );
  }
  let written = 0;
  try {
    for (let i = 0; i < statements.length; i += 80) {
      await db.batch(statements.slice(i, i + 80));
      written += Math.min(80, statements.length - i);
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 upsertOnChainSparklinesInD1 failed",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
  return written;
}

export const D1_COINGECKO_ID_MAP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const D1_COINGECKO_ID_MAP_REFRESH_MS = 6 * 60 * 60 * 1000;

export interface CoingeckoIdMapPair {
  idToMint: Map<string, string>;
  mintToId: Map<string, string>;
  oldestUpdatedAt: number | null;
  newestUpdatedAt: number | null;
}

/**
 * Loads ONLY CoinGecko reference identifiers (mint <-> coingecko_id) from D1.
 * Strictly zero market/price/volume data is stored or returned.
 * Fails closed to empty maps if migration 0005 is not yet applied.
 */
export async function loadCoingeckoIdMapFromD1(
  db: D1Database | undefined,
  nowMs: number = Date.now(),
): Promise<CoingeckoIdMapPair> {
  const idToMint = new Map<string, string>();
  const mintToId = new Map<string, string>();
  if (!db) return { idToMint, mintToId, oldestUpdatedAt: null, newestUpdatedAt: null };
  const minUpdatedAt = nowMs - D1_COINGECKO_ID_MAP_MAX_AGE_MS;
  let oldestUpdatedAt: number | null = null;
  let newestUpdatedAt: number | null = null;
  try {
    const res = await db
      .prepare(
        `SELECT mint, coingecko_id, updated_at FROM coingecko_id_map
         WHERE updated_at >= ?
         ORDER BY updated_at DESC
         LIMIT 50000`,
      )
      .bind(minUpdatedAt)
      .all<{ mint: string; coingecko_id: string; updated_at: number }>();
    for (const row of res.results ?? []) {
      if (!isValidSolanaMint(row.mint) || typeof row.coingecko_id !== "string" || !row.coingecko_id) {
        continue;
      }
      mintToId.set(row.mint, row.coingecko_id);
      if (!idToMint.has(row.coingecko_id)) {
        idToMint.set(row.coingecko_id, row.mint);
      }
      if (oldestUpdatedAt === null || row.updated_at < oldestUpdatedAt) {
        oldestUpdatedAt = row.updated_at;
      }
      if (newestUpdatedAt === null || row.updated_at > newestUpdatedAt) {
        newestUpdatedAt = row.updated_at;
      }
    }
  } catch {
    // Non-fatal if migration 0005 has not been applied yet.
  }
  return { idToMint, mintToId, oldestUpdatedAt, newestUpdatedAt };
}

/**
 * Persists ONLY CoinGecko reference identifiers (mint <-> coingecko_id) in D1.
 * Zero CoinGecko prices, volumes, sparklines, or market metrics are ever stored.
 */
export async function saveCoingeckoIdMapToD1(
  db: D1Database | undefined,
  mintToId: ReadonlyMap<string, string>,
  nowMs: number = Date.now(),
): Promise<number> {
  if (!db || mintToId.size === 0) return 0;
  const statements: D1PreparedStatement[] = [];
  for (const [mint, cgId] of mintToId) {
    if (!isValidSolanaMint(mint) || !cgId) continue;
    statements.push(
      db
        .prepare(
          `INSERT INTO coingecko_id_map (mint, coingecko_id, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(mint) DO UPDATE SET
             coingecko_id = excluded.coingecko_id,
             updated_at = excluded.updated_at`,
        )
        .bind(mint, cgId, nowMs),
    );
  }
  let written = 0;
  try {
    for (let i = 0; i < statements.length; i += 100) {
      await db.batch(statements.slice(i, i + 100));
      written += Math.min(100, statements.length - i);
    }
    // Prune delisted rows older than 24h so coingecko_id_map never grows unbounded
    await db
      .prepare(`DELETE FROM coingecko_id_map WHERE updated_at < ?`)
      .bind(nowMs - D1_COINGECKO_ID_MAP_MAX_AGE_MS)
      .run();
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 saveCoingeckoIdMapToD1 failed",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
  return written;
}

/**
 * Loads freshly auto-verified tokens (verified within the last 72h) from Cloudflare D1.
 * Fails closed to an empty map if `REGISTRY_DB` is not bound or schema is uninitialized.
 * Strictly zero CoinGecko data is ever persisted or read from D1.
 */
export async function loadAutoVerifiedFromD1(
  db: D1Database | undefined,
  nowMs: number = Date.now(),
): Promise<Map<string, LaunchpadTokenRecord>> {
  const result = new Map<string, LaunchpadTokenRecord>();
  if (!db) return result;

  const minVerifiedAt = nowMs - D1_AUTO_VERIFIED_MAX_AGE_MS;
  try {
    const query = await db
      .prepare(
        `SELECT * FROM discovered_tokens
         WHERE tier = 'auto-verified' AND last_verified_at >= ?
         ORDER BY COALESCE(liquidity_usd, 0) DESC
         LIMIT 5000`,
      )
      .bind(minVerifiedAt)
      .all<DiscoveredTokenRow>();

    for (const row of query.results ?? []) {
      const rec = rowToLaunchpadRecord(row);
      if (rec) result.set(rec.mint, rec);
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 loadAutoVerifiedFromD1 skipped",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
  return result;
}

/**
 * Loads universal on-chain RPC + RugCheck + sellability audit records from D1 `token_audits`.
 * Fails closed to an empty map when `REGISTRY_DB` is unbound or migration 0002 hasn't been applied.
 */
export async function loadTokenAuditsFromD1(
  db: D1Database | undefined,
  nowMs: number = Date.now(),
): Promise<Map<string, PersistedTokenAudit>> {
  const result = new Map<string, PersistedTokenAudit>();
  if (!db) return result;

  const minAuditedAt = nowMs - D1_UNIVERSAL_AUDIT_MAX_AGE_MS;
  try {
    const query = await db
      .prepare(
        `SELECT * FROM token_audits
         WHERE audited_at >= ?
         LIMIT 5000`,
      )
      .bind(minAuditedAt)
      .all<TokenAuditRow>();

    for (const row of query.results ?? []) {
      if (!isValidSolanaMint(row.mint)) continue;
      const rpcOk = row.rpc_verified === 1;
      result.set(row.mint, {
        mint: row.mint,
        program: row.program === "token-2022" ? "token-2022" : "spl-token",
        decimals: typeof row.decimals === "number" ? row.decimals : null,
        rpcVerified: rpcOk,
        mintAuthorityRevoked: rpcOk ? row.mint_authority === null : null,
        freezeAuthorityRevoked: rpcOk ? row.freeze_authority === null : null,
        metadataMutable: boolFromInt(row.metadata_mutable),
        criticalFlags: parseJsonStringArray(row.critical_flags),
        rugcheckScore: row.rugcheck_score,
        lpLockedPct: row.lp_locked_pct,
        rugcheckDanger: row.rugcheck_danger === 1,
        roundtripSellable: boolFromInt(row.roundtrip_sellable),
        roundtripLossBps: row.roundtrip_loss_bps,
        holdersCount:
          typeof row.holders_count === "number" &&
          Number.isInteger(row.holders_count) &&
          row.holders_count > 0 &&
          row.holders_count < 20
            ? row.holders_count
            : null,
        auditedAt: row.audited_at,
      });
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 loadTokenAuditsFromD1 skipped",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
  return result;
}

/**
 * Persists newly admitted auto-verified launchpad / single-venue tokens into D1
 * (non-CoinGecko on-chain RPC + RugCheck + DEX telemetry only).
 */
export async function upsertAutoVerifiedInD1(
  db: D1Database | undefined,
  admitted: ReadonlyMap<string, LaunchpadTokenRecord>,
  nowMs: number = Date.now(),
): Promise<number> {
  if (!db || admitted.size === 0) return 0;

  let written = 0;
  const statements: D1PreparedStatement[] = [];
  for (const rec of admitted.values()) {
    const venuesJson = JSON.stringify(rec.listedVenues ?? []);
    statements.push(
      db
        .prepare(
          `INSERT INTO discovered_tokens (
             mint, symbol, name, decimals, program, logo_url, website, twitter, telegram,
             launchpad, graduated_pool, listed_venues, tier, verification_path,
             rpc_verified, mint_authority_revoked, freeze_authority_revoked, metadata_mutable,
             rugcheck_score, lp_locked_pct, liquidity_usd, volume_24h_usd, organic_volume_24h_usd,
             sell_volume_24h_usd, num_buys_24h, num_sells_24h, traders_24h, holders,
             organic_score, top_holders_pct, dev_balance_pct, price_usd, change_24h_pct,
             market_cap_usd, fdv_usd, passed_gates, failed_gates,
             created_at_ms, first_seen_at, last_verified_at, revoked_at
           ) VALUES (
             ?, ?, ?, ?, ?, ?, ?, ?, ?,
             ?, ?, ?, 'auto-verified', ?,
             ?, ?, ?, ?,
             ?, ?, ?, ?, ?,
             ?, ?, ?, ?, ?,
             ?, ?, ?, ?, ?,
             ?, ?, ?, '[]',
             ?, ?, ?, NULL
           )
           ON CONFLICT(mint) DO UPDATE SET
             symbol = excluded.symbol,
             name = excluded.name,
             decimals = COALESCE(excluded.decimals, discovered_tokens.decimals),
             program = excluded.program,
             logo_url = COALESCE(excluded.logo_url, discovered_tokens.logo_url),
             website = COALESCE(excluded.website, discovered_tokens.website),
             twitter = COALESCE(excluded.twitter, discovered_tokens.twitter),
             telegram = COALESCE(excluded.telegram, discovered_tokens.telegram),
             launchpad = COALESCE(excluded.launchpad, discovered_tokens.launchpad),
             graduated_pool = COALESCE(excluded.graduated_pool, discovered_tokens.graduated_pool),
             listed_venues = excluded.listed_venues,
             tier = 'auto-verified',
             verification_path = excluded.verification_path,
             rpc_verified = excluded.rpc_verified,
             mint_authority_revoked = excluded.mint_authority_revoked,
             freeze_authority_revoked = excluded.freeze_authority_revoked,
             metadata_mutable = excluded.metadata_mutable,
             rugcheck_score = excluded.rugcheck_score,
             lp_locked_pct = excluded.lp_locked_pct,
             liquidity_usd = excluded.liquidity_usd,
             volume_24h_usd = excluded.volume_24h_usd,
             organic_volume_24h_usd = excluded.organic_volume_24h_usd,
             sell_volume_24h_usd = excluded.sell_volume_24h_usd,
             num_buys_24h = excluded.num_buys_24h,
             num_sells_24h = excluded.num_sells_24h,
             traders_24h = excluded.traders_24h,
             holders = excluded.holders,
             organic_score = excluded.organic_score,
             top_holders_pct = excluded.top_holders_pct,
             dev_balance_pct = excluded.dev_balance_pct,
             price_usd = excluded.price_usd,
             change_24h_pct = excluded.change_24h_pct,
             market_cap_usd = excluded.market_cap_usd,
             fdv_usd = excluded.fdv_usd,
             passed_gates = excluded.passed_gates,
             failed_gates = '[]',
             last_verified_at = excluded.last_verified_at,
             revoked_at = NULL`,
        )
        .bind(
          rec.mint,
          rec.symbol,
          rec.name,
          rec.decimals,
          rec.program,
          rec.logoUrl,
          rec.website,
          rec.twitter,
          rec.telegram,
          rec.launchpad,
          rec.graduatedPool,
          venuesJson,
          rec.verificationPath,
          rec.rpcVerified ? 1 : 0,
          intFromBool(rec.mintAuthorityDisabled),
          intFromBool(rec.freezeAuthorityDisabled),
          intFromBool(rec.metadataMutable),
          rec.rugcheckScore,
          rec.lpLockedPct,
          rec.liquidityUsd,
          rec.volume24hUsd,
          rec.organicVolume24hUsd,
          rec.sellVolume24hUsd ?? null,
          rec.numBuys24h ?? null,
          rec.numSells24h ?? null,
          rec.traders24h,
          rec.holders,
          rec.organicScore,
          rec.topHoldersPct,
          rec.devBalancePct,
          rec.priceUsd,
          rec.change24hPct,
          rec.marketCapUsd,
          rec.fdvUsd,
          JSON.stringify([rec.verificationPath, "rpc", "rugcheck"]),
          rec.createdAtMs,
          nowMs,
          nowMs,
        ),
    );
  }

  try {
    // D1 batch limit safety: chunk writes in groups of 80 statements
    for (let i = 0; i < statements.length; i += 80) {
      await db.batch(statements.slice(i, i + 80));
      written += Math.min(80, statements.length - i);
    }
    return written;
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 upsertAutoVerifiedInD1 failed",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return written;
  }
}

/**
 * Continuous Cron verification & auto-revocation sweep (`*\/10 * * * *`).
 *
 * 1. Discovers newly graduated/active tokens across PumpSwap, Raydium LaunchLab,
 *    Raydium Pools, Meteora DAMM v2, DexScreener, and Jupiter v2.
 * 2. Evaluates candidates through Solana RPC + RugCheck + 5-pillar automated rules
 *    and promotes passing tokens into `discovered_tokens` (`tier = 'auto-verified'`).
 * 3. Re-verifies the oldest `auto-verified` entries in D1 (`last_verified_at < now - 2h`)
 *    and automatically revokes (`tier = 'revoked'`) any token whose liquidity died,
 *    RugCheck turned `danger`, or authorities/extensions failed.
 * 4. Logs an audit row in `pipeline_runs`.
 */
export async function runScheduledVerificationSweep(
  env: WorkerEnv,
  options: {
    fetchImpl?: typeof fetch;
    nowMs?: number;
  } = {},
): Promise<SweepRunResult> {
  const startMs = Date.now();
  const nowMs = options.nowMs ?? startMs;
  const db = env.REGISTRY_DB;

  const crawlCursors = await loadCrawlCursorsFromD1(db);

  const [existingAudits, existingEnrichment, jupVerified, venueDiscovery] =
    await Promise.all([
      loadTokenAuditsFromD1(db, nowMs),
      loadRegistryEnrichmentFromD1(db, nowMs),
      fetchJupiterVerifiedSource({
        apiKey: env.JUPITER_API_KEY,
        fetchImpl: options.fetchImpl,
        nowMs,
      }),
      fetchMultiVenueDiscovery({
        fetchImpl: options.fetchImpl,
        nowMs,
        bypassCache: true,
        deep: true,
        cursors: crawlCursors,
      }),
    ]);

  await saveCrawlCursorsInD1(
    db,
    venueDiscovery.nextCursors,
    venueDiscovery.byMint.size,
    nowMs,
  );

  const launchpads = await fetchVerifiedLaunchpadSource({
    apiKey: env.JUPITER_API_KEY,
    rpcUrl: env.SOLANA_RPC_URL,
    fetchImpl: options.fetchImpl,
    nowMs,
    venueDiscovery,
  });

  // Round-trip Jupiter swap quote sellability probe on newly passing launchpad candidates
  // that do not yet have a fresh (<24h) sellability audit in D1.
  // Bounded to 8 mints sequentially per Cron tick so we never trip Jupiter quote rate limits.
  const admittedMints = Array.from(launchpads.admitted.keys());
  const mintsNeedingSellProbe = admittedMints.filter((m) => {
    const prev = existingAudits.get(m);
    if (!prev || prev.roundtripSellable === null) return true;
    return nowMs - prev.auditedAt >= D1_AUTO_VERIFIED_MAX_AGE_MS;
  });
  const sellabilityMap =
    mintsNeedingSellProbe.length > 0
      ? await checkRoundTripSellabilityBatch(mintsNeedingSellProbe, {
          apiKey: env.JUPITER_API_KEY,
          fetchImpl: options.fetchImpl,
          nowMs,
          maxMints: 8,
          concurrency: 1,
          bypassCache: true,
        })
      : new Map();

  let sellabilityRejected = 0;
  const sellableAdmitted = new Map<string, LaunchpadTokenRecord>();
  const honeypotRejected: Array<{ mint: string; rec: LaunchpadTokenRecord; lossBps: number | null }> = [];
  for (const [mint, rec] of launchpads.admitted) {
    // Defer D1 promotion until RugCheck explicitly scored the mint
    if (rec.rugcheckScore === null) {
      continue;
    }
    const probe = sellabilityMap.get(mint);
    const prev = existingAudits.get(mint);
    const prevFreshSellable =
      prev && nowMs - prev.auditedAt < D1_AUTO_VERIFIED_MAX_AGE_MS
        ? prev.roundtripSellable
        : null;
    const isSellable = probe ? probe.sellable : prevFreshSellable;
    if (isSellable === false) {
      sellabilityRejected += 1;
      if (probe?.sellable === false) {
        honeypotRejected.push({ mint, rec, lossBps: probe.roundtripLossBps ?? null });
      }
      continue;
    }
    if (isSellable !== true) {
      // Defer promotion until an explicit round-trip sellability probe passes
      continue;
    }
    sellableAdmitted.set(mint, rec);
  }

  if (!db) {
    return {
      enabled: false,
      discoveredCount: venueDiscovery.byMint.size,
      evaluatedCount: launchpads.evaluatedCount,
      promotedCount: sellableAdmitted.size,
      revokedCount: 0,
      rugcheckRejected: launchpads.rugcheckRejected ?? 0,
      sellabilityRejected,
      universalAuditedCount: 0,
      durationMs: Math.max(0, Date.now() - startMs),
    };
  }

  const promotedCount = await upsertAutoVerifiedInD1(db, sellableAdmitted, nowMs);

  // Also persist fresh launchpad audits into token_audits so roundtripSellable shows on /token/:mint
  try {
    const lpAuditStmts: D1PreparedStatement[] = [];
    for (const [mint, rec] of sellableAdmitted) {
      const probe = sellabilityMap.get(mint);
      const { origin } = classifyTokenOrigin({
        mint,
        symbol: rec.symbol,
        name: rec.name,
        lists: [],
        sources: ["launchpads"],
        launchpad: rec.launchpad,
      });
      lpAuditStmts.push(
        db
          .prepare(
            `INSERT INTO token_audits (
               mint, program, decimals, rpc_verified, mint_authority, freeze_authority,
               metadata_mutable, critical_flags, rugcheck_score, lp_locked_pct,
               rugcheck_danger, roundtrip_sellable, roundtrip_loss_bps,
               origin_category, origin_label, audited_at
             ) VALUES (?, ?, ?, ?, NULL, NULL, ?, '[]', ?, ?, 0, ?, ?, ?, ?, ?)
             ON CONFLICT(mint) DO UPDATE SET
               program = excluded.program,
               decimals = COALESCE(excluded.decimals, token_audits.decimals),
               rpc_verified = excluded.rpc_verified,
               metadata_mutable = excluded.metadata_mutable,
               rugcheck_score = COALESCE(excluded.rugcheck_score, token_audits.rugcheck_score),
               lp_locked_pct = COALESCE(excluded.lp_locked_pct, token_audits.lp_locked_pct),
               roundtrip_sellable = COALESCE(excluded.roundtrip_sellable, token_audits.roundtrip_sellable),
               roundtrip_loss_bps = COALESCE(excluded.roundtrip_loss_bps, token_audits.roundtrip_loss_bps),
               origin_category = excluded.origin_category,
               origin_label = excluded.origin_label,
               audited_at = excluded.audited_at`,
          )
          .bind(
            mint,
            rec.program,
            rec.decimals,
            rec.rpcVerified ? 1 : 0,
            intFromBool(rec.metadataMutable),
            rec.rugcheckScore,
            rec.lpLockedPct,
            intFromBool(probe?.sellable ?? null),
            probe?.roundtripLossBps ?? null,
            origin.category,
            origin.label,
            nowMs,
          ),
      );
    }
    for (const { mint, rec, lossBps } of honeypotRejected) {
      const { origin } = classifyTokenOrigin({
        mint,
        symbol: rec.symbol,
        name: rec.name,
        lists: [],
        sources: ["launchpads"],
        launchpad: rec.launchpad,
      });
      lpAuditStmts.push(
        db
          .prepare(
            `INSERT INTO token_audits (
               mint, program, decimals, rpc_verified, mint_authority, freeze_authority,
               metadata_mutable, critical_flags, rugcheck_score, lp_locked_pct,
               rugcheck_danger, roundtrip_sellable, roundtrip_loss_bps,
               origin_category, origin_label, audited_at
             ) VALUES (?, ?, ?, ?, NULL, NULL, ?, '[]', ?, ?, 0, 0, ?, ?, ?, ?)
             ON CONFLICT(mint) DO UPDATE SET
               roundtrip_sellable = 0,
               roundtrip_loss_bps = COALESCE(excluded.roundtrip_loss_bps, token_audits.roundtrip_loss_bps),
               audited_at = excluded.audited_at`,
          )
          .bind(
            mint,
            rec.program,
            rec.decimals,
            rec.rpcVerified ? 1 : 0,
            intFromBool(rec.metadataMutable),
            rec.rugcheckScore,
            rec.lpLockedPct,
            lossBps,
            origin.category,
            origin.label,
            nowMs,
          ),
      );
    }
    for (let i = 0; i < lpAuditStmts.length; i += 80) {
      await db.batch(lpAuditStmts.slice(i, i + 80));
    }
  } catch {
    // Non-fatal if migration 0002 is not yet applied
  }

  // Universal Token-2022 + Active Token RPC & RugCheck Audit Batch:
  // Prioritizes unaudited Token-2022 tokens from Jupiter Verified first so 100% of
  // Token-2022 assets accumulate live Solana Mainnet RPC + RugCheck verification in D1.
  let universalAuditedCount = 0;
  try {
    const activeJup = Array.from(jupVerified.values()).filter(
      (j) =>
        j.priceUsd !== null &&
        ((j.liquidityUsd ?? 0) >= 2_500 || (j.volume24hUsd ?? 0) >= 25_000),
    );
    const unauditedT22 = activeJup.filter(
      (j) => j.program === "token-2022" && !existingAudits.has(j.mint),
    );
    const unauditedOther = activeJup
      .filter((j) => j.program !== "token-2022" && !existingAudits.has(j.mint))
      .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
    const staleAudited = activeJup
      .filter((j) => existingAudits.has(j.mint))
      .sort(
        (a, b) =>
          (existingAudits.get(a.mint)?.auditedAt ?? 0) -
          (existingAudits.get(b.mint)?.auditedAt ?? 0),
      );

    const auditTargets = [
      ...unauditedT22,
      ...unauditedOther,
      ...staleAudited,
    ].slice(0, D1_UNIVERSAL_AUDIT_BATCH_SIZE);

    if (auditTargets.length > 0) {
      const targetMints = auditTargets.map((t) => t.mint);
      const [rpcMap, rcMap] = await Promise.all([
        inspectSolanaMintsOnChain(targetMints, {
          rpcUrl: env.SOLANA_RPC_URL,
          fetchImpl: options.fetchImpl,
          nowMs,
        }),
        fetchRugCheckSummaries(targetMints, {
          fetchImpl: options.fetchImpl,
          nowMs,
          maxMints: D1_UNIVERSAL_AUDIT_BATCH_SIZE,
          bypassCache: true,
        }),
      ]);

      const auditStmts: D1PreparedStatement[] = [];
      for (const t of auditTargets) {
        const rpc = rpcMap.get(t.mint);
        const rc = rcMap.get(t.mint);
        if (!rpc && !rc) continue;
        const { origin } = classifyTokenOrigin({
          mint: t.mint,
          symbol: t.symbol,
          name: t.name,
          lists: [],
          sources: ["jupiter"],
          launchpad: t.launchpad ?? null,
        });
        auditStmts.push(
          db
            .prepare(
              `INSERT INTO token_audits (
                 mint, program, decimals, rpc_verified, mint_authority, freeze_authority,
                 metadata_mutable, critical_flags, rugcheck_score, lp_locked_pct,
                 rugcheck_danger, roundtrip_sellable, roundtrip_loss_bps,
                 origin_category, origin_label, audited_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
               ON CONFLICT(mint) DO UPDATE SET
                 program = excluded.program,
                 decimals = COALESCE(excluded.decimals, token_audits.decimals),
                 rpc_verified = CASE WHEN excluded.rpc_verified = 1 THEN 1 ELSE token_audits.rpc_verified END,
                 mint_authority = CASE WHEN excluded.rpc_verified = 1 THEN excluded.mint_authority ELSE token_audits.mint_authority END,
                 freeze_authority = CASE WHEN excluded.rpc_verified = 1 THEN excluded.freeze_authority ELSE token_audits.freeze_authority END,
                 metadata_mutable = COALESCE(excluded.metadata_mutable, token_audits.metadata_mutable),
                 critical_flags = excluded.critical_flags,
                 rugcheck_score = COALESCE(excluded.rugcheck_score, token_audits.rugcheck_score),
                 lp_locked_pct = COALESCE(excluded.lp_locked_pct, token_audits.lp_locked_pct),
                 rugcheck_danger = excluded.rugcheck_danger,
                 origin_category = excluded.origin_category,
                 origin_label = excluded.origin_label,
                 audited_at = excluded.audited_at`,
            )
            .bind(
              t.mint,
              rpc && rpc.exists ? rpc.program : t.program,
              rpc && rpc.exists ? rpc.decimals : t.decimals,
              rpc && rpc.exists && rpc.isInitialized ? 1 : 0,
              rpc && rpc.exists ? rpc.mintAuthority : null,
              rpc && rpc.exists ? rpc.freezeAuthority : null,
              rpc && rpc.exists ? intFromBool(rpc.extensions.metadataMutable) : null,
              JSON.stringify(rpc ? rpc.criticalFlags : []),
              rc?.riskScoreNormalized ?? null,
              rc?.lpLockedPct ?? null,
              rc?.hasDangerRisk ? 1 : 0,
              origin.category,
              origin.label,
              nowMs,
            ),
        );
        universalAuditedCount += 1;
      }
      if (auditStmts.length > 0) {
        await db.batch(auditStmts);
      }
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 universal audit batch skipped",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  // Batch-enrich unenriched Sunrise, Backpack, Sanctum LST, Raydium Official, and Orca-whitelisted mints
  // into D1 `registry_enrichment` (up to 600 mints/tick -> full coverage across ticks, zero GET / latency).
  let enrichedRegistryCount = 0;
  try {
    const [sunriseMap, backpackMap, orcaMap, raydiumData, sanctumMap] = await Promise.all([
      fetchSunriseSolanaSource({
        apiKey: env.SUNRISE_API_KEY,
        fetchImpl: options.fetchImpl,
        nowMs,
      }),
      fetchBackpackSolanaSource({
        fetchImpl: options.fetchImpl,
        nowMs,
      }),
      fetchOrcaWhitelistedSource({ fetchImpl: options.fetchImpl }),
      fetchRaydiumMintListSource({ fetchImpl: options.fetchImpl }),
      fetchSanctumLstSource({ fetchImpl: options.fetchImpl }),
    ]);
    const toEnrich: string[] = [];
    const seenEnrich = new Set<string>();
    const queue = (mint: string) => {
      const prev = existingEnrichment.get(mint);
      const needsBackfill =
        prev === undefined ||
        (prev.buyVolume24hUsd === null && (prev.volume24hUsd ?? 0) > 0);
      if (
        !jupVerified.has(mint) &&
        needsBackfill &&
        !seenEnrich.has(mint) &&
        toEnrich.length < D1_ENRICHMENT_BATCH_SIZE
      ) {
        seenEnrich.add(mint);
        toEnrich.push(mint);
      }
    };
    for (const m of sunriseMap.keys()) queue(m);
    // Backpack spot crypto first, then .US tokenized equities
    for (const [m, rec] of backpackMap) {
      if (!rec.isTokenizedEquity) queue(m);
    }
    for (const m of sanctumMap.keys()) queue(m);
    for (const m of raydiumData.mints.keys()) queue(m);
    for (const [m, rec] of backpackMap) {
      if (rec.isTokenizedEquity) queue(m);
    }
    for (const m of orcaMap.keys()) queue(m);
    if (toEnrich.length > 0) {
      const freshRecords = await fetchJupiterTokensByMints(toEnrich, {
        apiKey: env.JUPITER_API_KEY,
        fetchImpl: options.fetchImpl,
      });
      if (freshRecords.size > 0) {
        enrichedRegistryCount = await upsertRegistryEnrichmentInD1(
          db,
          freshRecords,
          nowMs,
        );
      }
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 registry enrichment batch skipped",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  // CoinGecko Solana-Mint Discovery Scanner (100% CoinGecko-compliant):
  // Reads ONLY Solana reference mint addresses from CoinGecko in memory, looks up live
  // on-chain DEX telemetry via Jupiter /tokens/v2/search, verifies via Solana Mainnet RPC +
  // RugCheck + round-trip sellability, and persists ONLY non-CoinGecko on-chain facts in D1.
  let cgDiscoveredPromoted = 0;
  const cgSparkMints = new Set<string>();
  try {
    const existingIdMap = await loadCoingeckoIdMapFromD1(db, nowMs);
    const lastSyncAt = existingIdMap.newestUpdatedAt ?? existingIdMap.oldestUpdatedAt;
    const shouldRefreshIdMap =
      existingIdMap.mintToId.size === 0 ||
      lastSyncAt === null ||
      nowMs - lastSyncAt > D1_COINGECKO_ID_MAP_REFRESH_MS;
    const cgData = await fetchCoinGeckoSource({
      apiKey: env.COINGECKO_API_KEY,
      plan: env.COINGECKO_PLAN,
      fetchImpl: options.fetchImpl,
      nowMs,
      ...(!shouldRefreshIdMap ? { preloadedIdMap: existingIdMap } : {}),
    });
    if (shouldRefreshIdMap && cgData.mintToId && cgData.mintToId.size > 0) {
      await saveCoingeckoIdMapToD1(db, cgData.mintToId, nowMs);
    }
    for (const [m, rec] of cgData.byMint) {
      if (rec.sparkline7d && rec.sparkline7d.length >= 2) {
        cgSparkMints.add(m);
      }
    }
    const cgRefMints = Array.from(cgData.mintToId?.keys() ?? [])
      .filter((m) => !jupVerified.has(m) && !sellableAdmitted.has(m))
      .sort();

    if (cgRefMints.length > 0) {
      const currentOffset = await loadNamedCursorOffsetFromD1(db, "coingecko-sol-scan");
      const safeOffset = currentOffset >= cgRefMints.length ? 0 : currentOffset;
      const slice = cgRefMints.slice(safeOffset, safeOffset + D1_CG_SCAN_BATCH_SIZE);
      const nextOffset =
        safeOffset + slice.length >= cgRefMints.length ? 0 : safeOffset + slice.length;

      const jupLookup = await fetchJupiterTokensByMints(slice, {
        apiKey: env.JUPITER_API_KEY,
        fetchImpl: options.fetchImpl,
      });

      const candidates = Array.from(jupLookup.values())
        .filter((r) => {
          if (r.priceUsd === null || r.logoUrl === null) return false;
          if (r.mintAuthorityRevoked !== true || r.freezeAuthorityRevoked !== true) {
            return false;
          }
          const liq = r.liquidityUsd ?? 0;
          const vol = r.volume24hUsd ?? 0;
          const holders = r.holders ?? 0;
          return (
            (liq >= 5_000 && vol >= 500 && holders >= 200) ||
            (liq >= 10_000 && vol >= 200 && holders >= 100)
          );
        })
        .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))
        .slice(0, D1_CG_SCAN_AUDIT_MAX);

      if (candidates.length > 0) {
        const candMints = candidates.map((c) => c.mint);
        const [rpcMap, rcMap] = await Promise.all([
          inspectSolanaMintsOnChain(candMints, {
            rpcUrl: env.SOLANA_RPC_URL,
            fetchImpl: options.fetchImpl,
            nowMs,
          }),
          fetchRugCheckSummaries(candMints, {
            fetchImpl: options.fetchImpl,
            nowMs,
            maxMints: D1_CG_SCAN_AUDIT_MAX,
            bypassCache: true,
          }),
        ]);

        const verifiedCg = candidates.filter((c) => {
          const rpc = rpcMap.get(c.mint);
          if (
            !rpc ||
            !rpc.exists ||
            !rpc.isInitialized ||
            rpc.mintAuthority !== null ||
            rpc.freezeAuthority !== null ||
            rpc.criticalFlags.length > 0
          ) {
            return false;
          }
          const rc = rcMap.get(c.mint);
          if (!rc || !evaluateRugCheckSafety(rc).safe) {
            return false;
          }
          return true;
        });

        const needSellProbe = verifiedCg
          .map((c) => c.mint)
          .filter((m) => {
            const prev = existingAudits.get(m);
            return !prev || prev.roundtripSellable === null;
          });
        const cgSellMap =
          needSellProbe.length > 0
            ? await checkRoundTripSellabilityBatch(needSellProbe, {
                apiKey: env.JUPITER_API_KEY,
                fetchImpl: options.fetchImpl,
                nowMs,
                maxMints: D1_CG_SCAN_SELL_PROBE_MAX,
                concurrency: 1,
                bypassCache: true,
              })
            : new Map();

        const promoteStmts: D1PreparedStatement[] = [];
        for (const c of verifiedCg) {
          const probe = cgSellMap.get(c.mint);
          const prevSellable = existingAudits.get(c.mint)?.roundtripSellable ?? null;
          const isSellable = probe ? probe.sellable : prevSellable;
          if (isSellable === false) {
            sellabilityRejected += 1;
            continue;
          }
          if (isSellable !== true) {
            // Defer promotion until an explicit round-trip sellability probe passes
            continue;
          }
          const rpc = rpcMap.get(c.mint)!;
          const rc = rcMap.get(c.mint) ?? null;
          promoteStmts.push(
            db
              .prepare(
                `INSERT INTO discovered_tokens (
                   mint, symbol, name, decimals, program, logo_url, website, twitter, telegram,
                   launchpad, graduated_pool, listed_venues, tier, verification_path,
                   rpc_verified, mint_authority_revoked, freeze_authority_revoked, metadata_mutable,
                   rugcheck_score, lp_locked_pct, liquidity_usd, volume_24h_usd, organic_volume_24h_usd,
                   sell_volume_24h_usd, num_buys_24h, num_sells_24h, traders_24h, holders,
                   organic_score, top_holders_pct, dev_balance_pct, price_usd, change_24h_pct,
                   market_cap_usd, fdv_usd, passed_gates, failed_gates,
                   created_at_ms, first_seen_at, last_verified_at, revoked_at
                 ) VALUES (
                   ?, ?, ?, ?, ?, ?, ?, ?, ?,
                   ?, ?, '["jupiter"]', 'auto-verified', 'coingecko-ref+rpc+rugcheck',
                   1, 1, 1, ?,
                   ?, ?, ?, ?, ?,
                   ?, NULL, ?, ?, ?,
                   ?, ?, ?, ?, ?,
                   ?, ?, '["coingecko-ref","rpc","rugcheck"]', '[]',
                   NULL, ?, ?, NULL
                 )
                 ON CONFLICT(mint) DO UPDATE SET
                   symbol = excluded.symbol,
                   name = excluded.name,
                   decimals = COALESCE(excluded.decimals, discovered_tokens.decimals),
                   program = excluded.program,
                   logo_url = COALESCE(excluded.logo_url, discovered_tokens.logo_url),
                   website = COALESCE(excluded.website, discovered_tokens.website),
                   twitter = COALESCE(excluded.twitter, discovered_tokens.twitter),
                   telegram = COALESCE(excluded.telegram, discovered_tokens.telegram),
                   launchpad = COALESCE(excluded.launchpad, discovered_tokens.launchpad),
                   graduated_pool = COALESCE(excluded.graduated_pool, discovered_tokens.graduated_pool),
                   tier = 'auto-verified',
                   verification_path = excluded.verification_path,
                   rpc_verified = 1,
                   mint_authority_revoked = 1,
                   freeze_authority_revoked = 1,
                   metadata_mutable = excluded.metadata_mutable,
                   rugcheck_score = COALESCE(excluded.rugcheck_score, discovered_tokens.rugcheck_score),
                   lp_locked_pct = COALESCE(excluded.lp_locked_pct, discovered_tokens.lp_locked_pct),
                   liquidity_usd = excluded.liquidity_usd,
                   volume_24h_usd = excluded.volume_24h_usd,
                   organic_volume_24h_usd = excluded.organic_volume_24h_usd,
                   sell_volume_24h_usd = excluded.sell_volume_24h_usd,
                   num_sells_24h = excluded.num_sells_24h,
                   traders_24h = excluded.traders_24h,
                   holders = excluded.holders,
                   organic_score = excluded.organic_score,
                   top_holders_pct = excluded.top_holders_pct,
                   dev_balance_pct = excluded.dev_balance_pct,
                   price_usd = excluded.price_usd,
                   change_24h_pct = excluded.change_24h_pct,
                   market_cap_usd = excluded.market_cap_usd,
                   fdv_usd = excluded.fdv_usd,
                   passed_gates = excluded.passed_gates,
                   failed_gates = '[]',
                   last_verified_at = excluded.last_verified_at,
                   revoked_at = NULL`,
              )
              .bind(
                c.mint,
                c.symbol,
                c.name,
                rpc.decimals ?? c.decimals,
                rpc.program,
                c.logoUrl,
                c.website,
                c.twitter ?? null,
                c.telegram ?? null,
                c.launchpad ?? "dex-native",
                c.graduatedPool ?? null,
                intFromBool(rpc.extensions.metadataMutable),
                rc?.riskScoreNormalized ?? null,
                rc?.lpLockedPct ?? null,
                c.liquidityUsd,
                c.volume24hUsd,
                c.organicVolume24hUsd ?? null,
                c.sellVolume24hUsd ?? null,
                c.numSells24h ?? null,
                c.traders24h ?? null,
                c.holders,
                c.organicScore,
                c.topHoldersPct ?? null,
                c.devBalancePct ?? null,
                c.priceUsd,
                c.change24hPct,
                c.marketCapUsd,
                c.fdvUsd,
                nowMs,
                nowMs,
              ),
          );
          cgDiscoveredPromoted += 1;
        }
        if (promoteStmts.length > 0) {
          await db.batch(promoteStmts);
        }
      }

      await saveNamedCursorOffsetInD1(
        db,
        "coingecko-sol-scan",
        nextOffset,
        cgDiscoveredPromoted,
        nowMs,
      );
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 coingecko mint scan skipped",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  // Backfill up to 60 missing on-chain Jupiter Datapi sparklines into D1 (24h TTL, ZERO CoinGecko data).
  let sparklinesCachedCount = 0;
  try {
    const existingSparklines = await loadOnChainSparklinesFromD1(db, nowMs);
    const sparkCandidates: Array<{ mint: string; score: number }> = [];
    const seenSpark = new Set<string>();
    const pushSparkCand = (
      mint: string,
      priceUsd: number | null,
      liq: number | null,
      vol: number | null,
    ) => {
      if (
        priceUsd === null ||
        seenSpark.has(mint) ||
        existingSparklines.has(mint) ||
        cgSparkMints.has(mint)
      ) {
        return;
      }
      seenSpark.add(mint);
      sparkCandidates.push({ mint, score: (liq ?? 0) + (vol ?? 0) });
    };
    for (const r of jupVerified.values()) {
      pushSparkCand(r.mint, r.priceUsd, r.liquidityUsd, r.volume24hUsd);
    }
    for (const r of existingEnrichment.values()) {
      pushSparkCand(r.mint, r.priceUsd, r.liquidityUsd, r.volume24hUsd);
    }
    for (const r of sellableAdmitted.values()) {
      pushSparkCand(r.mint, r.priceUsd, r.liquidityUsd, r.volume24hUsd);
    }
    const targetSparkMints = sparkCandidates
      .sort((a, b) => b.score - a.score)
      .slice(0, D1_SPARKLINE_BACKFILL_BATCH_SIZE)
      .map((c) => c.mint);
    if (targetSparkMints.length > 0) {
      const freshSparks = await fetchJupiterSparklinesByMints(targetSparkMints, {
        fetchImpl: options.fetchImpl,
        nowMs,
        maxMints: D1_SPARKLINE_BACKFILL_BATCH_SIZE,
        concurrency: 6,
        bypassCache: true,
      });
      if (freshSparks.size > 0) {
        sparklinesCachedCount = await upsertOnChainSparklinesInD1(db, freshSparks, nowMs);
      }
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 onchain sparkline backfill skipped",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  // Exact small-holder backfill via Solana RPC `getTokenLargestAccounts` strictly for
  // permissioned mint/redeem RWAs (e.g. BUIDL, USYC, USTB, JAAA) missing holder counts.
  let rwaHoldersBackfilled = 0;
  try {
    const rwaTargets: Array<{ mint: string; program: TokenProgram; decimals: number | null; originCategory: string; originLabel: string }> = [];
    const seenRwa = new Set<string>();
    const checkRwa = (rec: JupiterTokenRecord) => {
      if (seenRwa.has(rec.mint) || rec.holders !== null) return;
      const prev = existingAudits.get(rec.mint);
      if (prev?.holdersCount !== null && prev?.holdersCount !== undefined) return;
      const cls = classifyTokenOrigin({
        mint: rec.mint,
        symbol: rec.symbol,
        name: rec.name,
        lists: ["rwas"],
        sources: ["jupiter"],
        launchpad: rec.launchpad ?? null,
      });
      if (!cls.isMintRedeemRwa) return;
      seenRwa.add(rec.mint);
      rwaTargets.push({
        mint: rec.mint,
        program: rec.program,
        decimals: rec.decimals,
        originCategory: cls.origin.category,
        originLabel: cls.origin.label,
      });
    };
    for (const r of jupVerified.values()) checkRwa(r);
    for (const r of existingEnrichment.values()) checkRwa(r);
    const txyzMap = await fetchTokensXyzSource({
      apiKey: env.TOKENS_XYZ_API_KEY,
      fetchImpl: options.fetchImpl,
    });
    for (const t of txyzMap.values()) {
      if (seenRwa.has(t.mint) || t.holders !== null || !t.symbol || !t.name) continue;
      const prev = existingAudits.get(t.mint);
      if (prev?.holdersCount !== null && prev?.holdersCount !== undefined) continue;
      const cls = classifyTokenOrigin({
        mint: t.mint,
        symbol: t.symbol,
        name: t.name,
        lists: t.lists,
        sources: ["tokens.xyz"],
        launchpad: null,
      });
      if (!cls.isMintRedeemRwa) continue;
      seenRwa.add(t.mint);
      rwaTargets.push({
        mint: t.mint,
        program: t.program ?? "spl-token",
        decimals: t.decimals,
        originCategory: cls.origin.category,
        originLabel: cls.origin.label,
      });
    }
    const boundedRwaTargets = rwaTargets.slice(0, D1_RWA_HOLDER_BACKFILL_BATCH_SIZE);
    if (boundedRwaTargets.length > 0) {
      const holderStmts: D1PreparedStatement[] = [];
      for (const target of boundedRwaTargets) {
        const count = await fetchExactSmallHolderCount(target.mint, {
          rpcUrl: env.SOLANA_RPC_URL,
          fetchImpl: options.fetchImpl,
        });
        if (count === null) continue;
        holderStmts.push(
          db
            .prepare(
              `INSERT INTO token_audits (
                 mint, program, decimals, rpc_verified, mint_authority, freeze_authority,
                 metadata_mutable, critical_flags, rugcheck_score, lp_locked_pct,
                 rugcheck_danger, roundtrip_sellable, roundtrip_loss_bps,
                 origin_category, origin_label, holders_count, audited_at
               ) VALUES (?, ?, ?, 0, NULL, NULL, NULL, '[]', NULL, NULL, 0, NULL, NULL, ?, ?, ?, ?)
               ON CONFLICT(mint) DO UPDATE SET
                 holders_count = excluded.holders_count,
                 audited_at = CASE WHEN token_audits.rpc_verified = 1 THEN token_audits.audited_at ELSE excluded.audited_at END`,
            )
            .bind(
              target.mint,
              target.program,
              target.decimals,
              target.originCategory,
              target.originLabel,
              count,
              nowMs,
            ),
        );
        rwaHoldersBackfilled += 1;
      }
      if (holderStmts.length > 0) {
        await db.batch(holderStmts);
      }
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 rwa holder backfill skipped",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  // Continuous auto-revocation sweep on oldest auto-verified entries not just refreshed
  let revokedCount = 0;
  try {
    const staleBefore = nowMs - D1_REVERIFY_INTERVAL_MS;
    const staleQuery = await db
      .prepare(
        `SELECT * FROM discovered_tokens
         WHERE tier = 'auto-verified' AND last_verified_at < ?
         ORDER BY last_verified_at ASC
         LIMIT ?`,
      )
      .bind(staleBefore, D1_REVERIFY_BATCH_SIZE)
      .all<DiscoveredTokenRow>();

    const staleRows = (staleQuery.results ?? []).filter(
      (r) => !launchpads.admitted.has(r.mint),
    );
    if (staleRows.length > 0) {
      const staleMints = staleRows.map((r) => r.mint);
      const dsByMint = new Map<string, VenueDiscoveryRecord>();
      const dsVenues = new Map<string, Set<string>>();

      const [rpcMap, rcMap] = await Promise.all([
        inspectSolanaMintsOnChain(staleMints, {
          rpcUrl: env.SOLANA_RPC_URL,
          fetchImpl: options.fetchImpl,
          nowMs,
        }),
        fetchRugCheckSummaries(staleMints, {
          fetchImpl: options.fetchImpl,
          nowMs,
          maxMints: D1_REVERIFY_BATCH_SIZE,
          bypassCache: true,
        }),
        enrichMintsViaDexScreener(staleMints, dsByMint, dsVenues, {
          fetchImpl: options.fetchImpl,
        }),
      ]);

      const dexResponded = dsByMint.size > 0;
      const revokeStmts: D1PreparedStatement[] = [];
      for (const row of staleRows) {
        const baseRec = rowToLaunchpadRecord(row);
        if (!baseRec) continue;
        const freshDex = dsByMint.get(row.mint);
        const rpcInfo = rpcMap.get(row.mint) ?? null;
        const rcInfo = rcMap.get(row.mint) ?? null;

        // Fail safe on transient RPC / RugCheck outages: never mass-revoke healthy tokens on 429/timeout
        if (rpcInfo === null || rcInfo === null) {
          continue;
        }

        // CG-ref promoted tokens do not require launchpad Path-B graduatedPool/24h launchpad age;
        // verify their live on-chain authorities, RugCheck danger, and live DEX liquidity directly.
        const isCgRefPromoted = row.verification_path === "coingecko-ref+rpc+rugcheck";
        const liveLiq =
          freshDex?.liquidityUsd !== undefined
            ? freshDex.liquidityUsd
            : dexResponded
              ? 0
              : baseRec.liquidityUsd;
        const liveVol =
          freshDex?.volume24hUsd !== undefined
            ? freshDex.volume24hUsd
            : dexResponded
              ? 0
              : baseRec.volume24hUsd;

        let verdict: { admitted: boolean; reasons: string[] };
        if (isCgRefPromoted) {
          const reasons: string[] = [];
          if (!rpcInfo.exists) reasons.push("mint_not_found");
          if (rpcInfo.mintAuthority !== null) reasons.push("mint_authority_active");
          if (rpcInfo.freezeAuthority !== null) reasons.push("freeze_authority_active");
          if (rcInfo.hasDangerRisk || rcInfo.hardRejectReasons.length > 0) {
            reasons.push("rugcheck_critical_danger");
          }
          if ((liveLiq ?? 0) < 2_500) reasons.push("low_liquidity");
          verdict = { admitted: reasons.length === 0, reasons };
        } else {
          const candidate: RawLaunchpadCandidate = {
            ...baseRec,
            program: rpcInfo.exists ? rpcInfo.program : baseRec.program,
            priceUsd: freshDex?.priceUsd ?? baseRec.priceUsd,
            liquidityUsd: liveLiq,
            volume24hUsd: liveVol,
            numBuys24h: freshDex?.buys24h ?? baseRec.numBuys24h,
            numSells24h: freshDex?.sells24h ?? baseRec.numSells24h,
            createdAtMs: baseRec.createdAtMs ?? row.created_at_ms ?? null,
            organicScore: null, // Re-verify via independent RPC + RugCheck + live DEX liquidity/sellability
            organicVolume24hUsd: null,
          };
          verdict = evaluateLaunchpadCandidate(candidate, rpcInfo, nowMs, rcInfo);
        }

        if (verdict.admitted) {
          revokeStmts.push(
            db
              .prepare(
                `UPDATE discovered_tokens
                 SET liquidity_usd = ?, volume_24h_usd = ?, price_usd = ?,
                     rugcheck_score = ?, lp_locked_pct = ?, last_verified_at = ?
                 WHERE mint = ?`,
              )
              .bind(
                liveLiq,
                liveVol,
                freshDex?.priceUsd ?? baseRec.priceUsd,
                rcInfo.riskScoreNormalized ?? baseRec.rugcheckScore,
                rcInfo.lpLockedPct ?? baseRec.lpLockedPct,
                nowMs,
                row.mint,
              ),
          );
        } else {
          revokedCount += 1;
          revokeStmts.push(
            db
              .prepare(
                `UPDATE discovered_tokens
                 SET tier = 'revoked', failed_gates = ?, rugcheck_score = ?,
                     last_verified_at = ?, revoked_at = ?
                 WHERE mint = ?`,
              )
              .bind(
                JSON.stringify(verdict.reasons),
                rcInfo.riskScoreNormalized ?? baseRec.rugcheckScore,
                nowMs,
                nowMs,
                row.mint,
              ),
          );
        }
      }
      for (let i = 0; i < revokeStmts.length; i += 80) {
        await db.batch(revokeStmts.slice(i, i + 80));
      }
    }

    const durationMs = Math.max(0, Date.now() - startMs);
    await db
      .prepare(
        `INSERT INTO pipeline_runs (
           run_at, discovered_count, evaluated_count, promoted_count,
           revoked_count, rugcheck_rejected, duration_ms
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        nowMs,
        venueDiscovery.byMint.size,
        launchpads.evaluatedCount,
        promotedCount,
        revokedCount,
        launchpads.rugcheckRejected ?? 0,
        durationMs,
      )
      .run();

    return {
      enabled: true,
      discoveredCount: venueDiscovery.byMint.size,
      evaluatedCount: launchpads.evaluatedCount,
      promotedCount,
      revokedCount,
      rugcheckRejected: launchpads.rugcheckRejected ?? 0,
      sellabilityRejected,
      universalAuditedCount,
      enrichedRegistryCount,
      cgDiscoveredPromoted,
      sparklinesCachedCount,
      rwaHoldersBackfilled,
      durationMs,
    };
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "d1 scheduled sweep error",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return {
      enabled: true,
      discoveredCount: venueDiscovery.byMint.size,
      evaluatedCount: launchpads.evaluatedCount,
      promotedCount,
      revokedCount,
      rugcheckRejected: launchpads.rugcheckRejected ?? 0,
      sellabilityRejected,
      universalAuditedCount,
      enrichedRegistryCount,
      cgDiscoveredPromoted,
      sparklinesCachedCount,
      rwaHoldersBackfilled,
      durationMs: Math.max(0, Date.now() - startMs),
    };
  }
}

export interface PipelineRunSummary {
  runAt: number;
  discoveredCount: number;
  evaluatedCount: number;
  promotedCount: number;
  revokedCount: number;
  rugcheckRejected: number;
  durationMs: number;
}

/**
 * Reads recent scheduled verification sweep runs from D1 `pipeline_runs` for the `/admin` console.
 */
export async function loadRecentPipelineRunsFromD1(
  db: D1Database | undefined,
  limit = 10,
): Promise<PipelineRunSummary[]> {
  if (!db) return [];
  try {
    const query = await db
      .prepare(
        `SELECT run_at, discovered_count, evaluated_count, promoted_count,
                revoked_count, rugcheck_rejected, duration_ms
         FROM pipeline_runs
         ORDER BY run_at DESC
         LIMIT ?`,
      )
      .bind(Math.max(1, Math.min(50, Math.trunc(limit))))
      .all<{
        run_at: number;
        discovered_count: number;
        evaluated_count: number;
        promoted_count: number;
        revoked_count: number;
        rugcheck_rejected: number;
        duration_ms: number;
      }>();
    return (query.results ?? []).map((row) => ({
      runAt: row.run_at,
      discoveredCount: row.discovered_count,
      evaluatedCount: row.evaluated_count,
      promotedCount: row.promoted_count,
      revokedCount: row.revoked_count,
      rugcheckRejected: row.rugcheck_rejected,
      durationMs: row.duration_ms,
    }));
  } catch {
    return [];
  }
}

/**
 * Reads all operator token overrides persisted in D1 `token_overrides` (migration 0007).
 * Fails closed to an empty array if D1 is unbound or migration 0007 is not yet applied.
 */
export async function listOverridesFromD1(
  db: D1Database | undefined,
  seedMap: ReadonlyMap<string, CuratedSeedToken>,
): Promise<TokenOverride[]> {
  if (!db) return [];
  try {
    const query = await db
      .prepare(
        `SELECT mint, payload_json, updated_at
         FROM token_overrides
         ORDER BY mint ASC
         LIMIT 5000`,
      )
      .all<{ mint: string; payload_json: string; updated_at: number }>();
    const out: TokenOverride[] = [];
    for (const row of query.results ?? []) {
      if (!isValidSolanaMint(row.mint)) continue;
      try {
        const parsed: unknown = JSON.parse(row.payload_json);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
        const obj = parsed as Record<string, unknown>;
        const { updatedAt: _ignored, ...rest } = obj;
        const validated = validateOverrideInput(rest, seedMap.get(row.mint));
        if (!validated.ok) continue;
        const ts =
          typeof row.updated_at === "number" && Number.isInteger(row.updated_at) && row.updated_at > 0
            ? row.updated_at
            : Date.now();
        out.push({ ...validated.value, updatedAt: ts });
      } catch {
        // Ignore malformed JSON rows
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Upserts a validated operator override into D1 `token_overrides`.
 */
export async function upsertOverrideInD1(
  db: D1Database,
  override: TokenOverride,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO token_overrides (mint, payload_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(mint) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`,
    )
    .bind(override.mint, JSON.stringify(override), override.updatedAt)
    .run();
}

/**
 * Lightweight 1ms D1 version probe for cross-isolate override coherence.
 * Returns `"count:maxUpdatedAt"` so any Worker isolate detects D1 override edits immediately.
 */
export async function getOverridesVersionFromD1(
  db: D1Database | undefined,
): Promise<string> {
  if (!db) return "no-d1";
  try {
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(MAX(updated_at), 0) AS max_updated_at
         FROM token_overrides`,
      )
      .first<{ cnt: number; max_updated_at: number }>();
    return `${row?.cnt ?? 0}:${row?.max_updated_at ?? 0}`;
  } catch {
    return "0:0";
  }
}

/**
 * Deletes an operator override from D1 `token_overrides`.
 */
export async function deleteOverrideInD1(
  db: D1Database,
  mint: string,
): Promise<boolean> {
  const res = await db
    .prepare(`DELETE FROM token_overrides WHERE mint = ?`)
    .bind(mint)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}
