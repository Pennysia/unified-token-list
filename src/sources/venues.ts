import { isSafeHttpsUrl, isValidSolanaMint, SOL_NATIVE_MINT } from "../types.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  fetchJsonWithTimeout,
  finiteNumberOrNull,
  isRecord,
  nonNegativeIntOrNull,
  nonNegativeNumberOrNull,
  positiveNumberOrNull,
  runWithConcurrency,
  trimmedStringOrNull,
} from "./fetch-utils.js";

/**
 * Direct keyless multi-venue Solana pool discovery feeds.
 * Verified live 200 OK on 2026-12-21:
 *  - PumpSwap (graduated Pump.fun AMM) via GeckoTerminal DEX pools
 *  - Raydium LaunchLab via GeckoTerminal DEX pools
 *  - Meteora DAMM v2 (Meteora DBC graduates) via GeckoTerminal DEX pools
 *  - Raydium v3 live top-volume pools
 *  - DexScreener top boosted & latest profiled Solana tokens + batched `/tokens/v1/solana/{mints}`
 */
const GECKOTERMINAL_VENUE_FEEDS = [
  {
    venueId: "pumpswap",
    inferredLaunchpad: "pump.fun",
    url: "https://api.geckoterminal.com/api/v2/networks/solana/dexes/pumpswap/pools?include=base_token&sort=h24_volume_usd_desc&page=1",
  },
  {
    venueId: "raydium-launchlab",
    inferredLaunchpad: "raydium-launchlab",
    url: "https://api.geckoterminal.com/api/v2/networks/solana/dexes/raydium-launchlab/pools?include=base_token&sort=h24_volume_usd_desc&page=1",
  },
  {
    venueId: "meteora",
    inferredLaunchpad: "met-dbc",
    url: "https://api.geckoterminal.com/api/v2/networks/solana/dexes/meteora-damm-v2/pools?include=base_token&sort=h24_volume_usd_desc&page=1",
  },
  {
    venueId: "orca",
    inferredLaunchpad: null,
    url: "https://api.geckoterminal.com/api/v2/networks/solana/dexes/orca/pools?include=base_token&sort=h24_volume_usd_desc&page=1",
  },
] as const;

const RAYDIUM_TOP_POOLS_BASE_URL =
  "https://api-v3.raydium.io/pools/info/list?poolType=all&poolSortField=volume24h&sortType=desc&pageSize=100";
const METEORA_DLMM_POOLS_BASE_URL =
  "https://dlmm.datapi.meteora.ag/pools?page_size=50";
const ORCA_V2_POOLS_BASE_URL =
  "https://api.orca.so/v2/solana/pools?sortBy=volume&sortDirection=desc&size=50";
const PUMPFUN_LIVE_BASE_URL =
  "https://frontend-api-v3.pump.fun/coins/currently-live?limit=50&includeNsfw=false";
const DEXSCREENER_BOOSTS_URL =
  "https://api.dexscreener.com/token-boosts/top/v1";
const DEXSCREENER_PROFILES_URL =
  "https://api.dexscreener.com/token-profiles/latest/v1";
const DEXSCREENER_TOKENS_BASE_URL =
  "https://api.dexscreener.com/tokens/v1/solana";

export interface CrawlCursorState {
  raydiumPage: number;
  meteoraDlmmPage: number;
  orcaPage: number;
  orcaCursor: string | null;
  pumpswapPage: number;
  launchlabPage: number;
  meteoraDammPage: number;
  pumpLiveOffset: number;
  gtSolanaPage: number;
}

export const DEFAULT_CRAWL_CURSORS: CrawlCursorState = {
  raydiumPage: 2,
  meteoraDlmmPage: 1,
  orcaPage: 1,
  orcaCursor: null,
  pumpswapPage: 2,
  launchlabPage: 2,
  meteoraDammPage: 2,
  pumpLiveOffset: 0,
  gtSolanaPage: 1,
};

const QUOTE_MINTS = new Set<string>([
  SOL_NATIVE_MINT,
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", // USD1
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
]);

const VENUE_CACHE_TTL_MS = 5 * 60 * 1000;
const VENUE_STALE_TTL_MS = 15 * 60 * 1000;

export interface VenueDiscoveryRecord {
  mint: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  logoUrl: string | null;
  website: string | null;
  twitter: string | null;
  telegram: string | null;
  /** Normalized Solana trading/launchpad venues where this mint has active pools. */
  venues: string[];
  /** Inferred audited launchpad protocol if graduated from a known curve. */
  launchpad: string | null;
  /** True when `launchpad` was inferred from pool venue or mint suffix rather than authoritatively reported. */
  launchpadInferred?: boolean;
  graduatedPool: string | null;
  pairCreatedAtMs: number | null;
  priceUsd: number | null;
  change1hPct: number | null;
  change24hPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  buys24h: number | null;
  sells24h: number | null;
}

export interface MultiVenueDiscoveryResult {
  byMint: Map<string, VenueDiscoveryRecord>;
  venuesByMint: Map<string, Set<string>>;
  activeVenues: string[];
  nextCursors?: CrawlCursorState;
}

let cachedDiscovery: {
  fetchedAt: number;
  result: MultiVenueDiscoveryResult;
} | null = null;

export function clearMultiVenueDiscoveryCache(): void {
  cachedDiscovery = null;
}

export function normalizeDexVenueId(rawDexId: string): string | null {
  const clean = rawDexId.trim().toLowerCase();
  if (!clean) return null;
  if (clean.includes("pumpswap") || clean === "pump") return "pumpswap";
  if (clean.includes("launchlab")) return "raydium-launchlab";
  if (clean.includes("raydium")) return "raydium";
  if (clean.includes("meteora")) return "meteora";
  if (clean.includes("orca") || clean.includes("whirlpool")) return "orca";
  if (clean.includes("phoenix")) return "phoenix";
  if (clean.includes("lifinity")) return "lifinity";
  if (clean.includes("openbook")) return "openbook";
  return null;
}

export function inferLaunchpadFromMintAndVenues(
  mint: string,
  venues: readonly string[],
): string | null {
  if (venues.includes("pumpswap") || mint.endsWith("pump")) return "pump.fun";
  if (venues.includes("raydium-launchlab")) return "raydium-launchlab";
  if (mint.endsWith("bonk")) return "letsbonk.fun";
  if (mint.endsWith("BAGS")) return "bags";
  if (venues.includes("meteora")) return "met-dbc";
  return null;
}

function parseTimestampMs(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 1_500_000_000_000) {
    return Math.trunc(raw);
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 1_500_000_000_000) {
      return parsed;
    }
  }
  return null;
}

function ensureVenueRecord(
  byMint: Map<string, VenueDiscoveryRecord>,
  venuesByMint: Map<string, Set<string>>,
  mint: string,
): VenueDiscoveryRecord {
  let rec = byMint.get(mint);
  if (!rec) {
    rec = {
      mint,
      symbol: null,
      name: null,
      decimals: null,
      logoUrl: null,
      website: null,
      twitter: null,
      telegram: null,
      venues: [],
      launchpad: null,
      graduatedPool: null,
      pairCreatedAtMs: null,
      priceUsd: null,
      change1hPct: null,
      change24hPct: null,
      liquidityUsd: null,
      volume24hUsd: null,
      marketCapUsd: null,
      fdvUsd: null,
      buys24h: null,
      sells24h: null,
    };
    byMint.set(mint, rec);
  }
  if (!venuesByMint.has(mint)) {
    venuesByMint.set(mint, new Set<string>());
  }
  return rec;
}

function addVenueTag(
  rec: VenueDiscoveryRecord,
  venuesByMint: Map<string, Set<string>>,
  venueId: string,
): void {
  const set = venuesByMint.get(rec.mint) ?? new Set<string>();
  set.add(venueId);
  venuesByMint.set(rec.mint, set);
  if (!rec.venues.includes(venueId)) {
    rec.venues.push(venueId);
  }
}

function parseGeckoTerminalVenuePayload(
  payload: unknown,
  venueId: string,
  inferredLaunchpad: string | null,
  byMint: Map<string, VenueDiscoveryRecord>,
  venuesByMint: Map<string, Set<string>>,
  seenPoolsByMint: Map<string, Set<string>>,
): number {
  if (!isRecord(payload) || !Array.isArray(payload.data)) return 0;

  const includedMap = new Map<string, Record<string, unknown>>();
  if (Array.isArray(payload.included)) {
    for (const inc of payload.included) {
      if (isRecord(inc) && typeof inc.id === "string" && isRecord(inc.attributes)) {
        includedMap.set(inc.id, inc.attributes);
      }
    }
  }

  let parsed = 0;
  for (const pool of payload.data) {
    if (!isRecord(pool) || !isRecord(pool.attributes)) continue;
    const attr = pool.attributes;
    const rel = isRecord(pool.relationships) ? pool.relationships : null;
    const baseData =
      rel && isRecord(rel.base_token) && isRecord(rel.base_token.data)
        ? rel.base_token.data
        : null;
    const baseId = typeof baseData?.id === "string" ? baseData.id : null;
    if (!baseId) continue;

    const baseAttr = includedMap.get(baseId);
    const mint =
      (baseAttr && typeof baseAttr.address === "string"
        ? baseAttr.address.trim()
        : baseId.replace(/^solana_/, "").trim()) ?? "";
    if (!isValidSolanaMint(mint) || QUOTE_MINTS.has(mint)) continue;

    const rec = ensureVenueRecord(byMint, venuesByMint, mint);
    if (venueId === "geckoterminal") {
      const dexData =
        rel && isRecord(rel.dex) && isRecord(rel.dex.data) ? rel.dex.data : null;
      const rawDexId = typeof dexData?.id === "string" ? dexData.id : "";
      const normalizedDex = rawDexId ? normalizeDexVenueId(rawDexId) : null;
      if (normalizedDex) {
        addVenueTag(rec, venuesByMint, normalizedDex);
      } else {
        addVenueTag(rec, venuesByMint, "geckoterminal");
      }
    } else {
      addVenueTag(rec, venuesByMint, venueId);
    }
    if (!rec.launchpad && inferredLaunchpad) {
      rec.launchpad = inferredLaunchpad;
      rec.launchpadInferred = true;
    }

    if (baseAttr) {
      rec.symbol ??= trimmedStringOrNull(baseAttr.symbol, 32);
      rec.name ??= trimmedStringOrNull(baseAttr.name, 96);
      const dec = baseAttr.decimals;
      if (
        rec.decimals === null &&
        typeof dec === "number" &&
        Number.isInteger(dec) &&
        dec >= 0 &&
        dec <= 18
      ) {
        rec.decimals = dec;
      }
      const img = typeof baseAttr.image_url === "string" ? baseAttr.image_url.trim() : "";
      if (!rec.logoUrl && img && img !== "missing.png" && isSafeHttpsUrl(img)) {
        rec.logoUrl = img;
      }
    }

    const poolAddr = trimmedStringOrNull(attr.address, 64);
    const liq = nonNegativeNumberOrNull(attr.reserve_in_usd);
    const volObj = isRecord(attr.volume_usd) ? attr.volume_usd : null;
    const vol24 = nonNegativeNumberOrNull(volObj?.h24);
    const price = positiveNumberOrNull(attr.base_token_price_usd);
    const chgObj = isRecord(attr.price_change_percentage)
      ? attr.price_change_percentage
      : null;
    const chg1h = finiteNumberOrNull(chgObj?.h1);
    const chg24 = finiteNumberOrNull(chgObj?.h24);
    const createdMs = parseTimestampMs(attr.pool_created_at);
    const txObj = isRecord(attr.transactions) ? attr.transactions : null;
    const tx24 = txObj && isRecord(txObj.h24) ? txObj.h24 : null;
    const buys24 = nonNegativeIntOrNull(tx24?.buys);
    const sells24 = nonNegativeIntOrNull(tx24?.sells);

    // Keep metrics from the deepest pool for this mint
    if (liq !== null && (rec.liquidityUsd === null || liq > rec.liquidityUsd)) {
      rec.liquidityUsd = liq;
      if (poolAddr) rec.graduatedPool = poolAddr;
      if (price !== null) rec.priceUsd = price;
      if (chg1h !== null) rec.change1hPct = chg1h;
      if (chg24 !== null) rec.change24hPct = chg24;
    } else if (!rec.graduatedPool && poolAddr) {
      rec.graduatedPool = poolAddr;
    }

    const poolKey = poolAddr ?? (typeof pool.id === "string" ? pool.id.trim() : null);
    let seenPools = seenPoolsByMint.get(mint);
    if (!seenPools) {
      seenPools = new Set<string>();
      seenPoolsByMint.set(mint, seenPools);
    }
    const alreadyCounted = poolKey !== null && seenPools.has(poolKey);
    if (poolKey !== null) seenPools.add(poolKey);

    if (!alreadyCounted) {
      if (vol24 !== null) {
        rec.volume24hUsd = (rec.volume24hUsd ?? 0) + vol24;
      }
      if (buys24 !== null) rec.buys24h = (rec.buys24h ?? 0) + buys24;
      if (sells24 !== null) rec.sells24h = (rec.sells24h ?? 0) + sells24;
    }
    if (
      createdMs !== null &&
      (rec.pairCreatedAtMs === null || createdMs < rec.pairCreatedAtMs)
    ) {
      rec.pairCreatedAtMs = createdMs;
    }
    rec.marketCapUsd ??= positiveNumberOrNull(attr.market_cap_usd);
    rec.fdvUsd ??= positiveNumberOrNull(attr.fdv_usd);
    parsed += 1;
  }
  return parsed;
}

function parseRaydiumPoolsPayload(
  payload: unknown,
  byMint: Map<string, VenueDiscoveryRecord>,
  venuesByMint: Map<string, Set<string>>,
): number {
  if (!isRecord(payload) || !isRecord(payload.data) || !Array.isArray(payload.data.data)) {
    return 0;
  }

  let parsed = 0;
  for (const pool of payload.data.data) {
    if (!isRecord(pool)) continue;
    const poolId = trimmedStringOrNull(pool.id, 64);
    const tvl = nonNegativeNumberOrNull(pool.tvl);
    const day = isRecord(pool.day) ? pool.day : null;
    const vol24 = nonNegativeNumberOrNull(day?.volume);

    const mints = [pool.mintA, pool.mintB];
    for (const rawMint of mints) {
      if (!isRecord(rawMint)) continue;
      const addr = typeof rawMint.address === "string" ? rawMint.address.trim() : "";
      if (!isValidSolanaMint(addr) || QUOTE_MINTS.has(addr)) continue;

      const rec = ensureVenueRecord(byMint, venuesByMint, addr);
      addVenueTag(rec, venuesByMint, "raydium");
      rec.symbol ??= trimmedStringOrNull(rawMint.symbol, 32);
      rec.name ??= trimmedStringOrNull(rawMint.name, 96);
      const dec = rawMint.decimals;
      if (
        rec.decimals === null &&
        typeof dec === "number" &&
        Number.isInteger(dec) &&
        dec >= 0 &&
        dec <= 18
      ) {
        rec.decimals = dec;
      }
      const logo = typeof rawMint.logoURI === "string" ? rawMint.logoURI.trim() : "";
      if (!rec.logoUrl && logo && isSafeHttpsUrl(logo)) {
        rec.logoUrl = logo;
      }
      if (tvl !== null && (rec.liquidityUsd === null || tvl > rec.liquidityUsd)) {
        rec.liquidityUsd = tvl;
        if (poolId) rec.graduatedPool = poolId;
      }
      if (vol24 !== null && (rec.volume24hUsd === null || vol24 > rec.volume24hUsd)) {
        rec.volume24hUsd = vol24;
      }
      parsed += 1;
    }
  }
  return parsed;
}

function parseMeteoraDlmmPoolsPayload(
  payload: unknown,
  byMint: Map<string, VenueDiscoveryRecord>,
  venuesByMint: Map<string, Set<string>>,
): number {
  if (!isRecord(payload) || !Array.isArray(payload.data)) return 0;
  let parsed = 0;
  for (const pool of payload.data) {
    if (!isRecord(pool) || pool.is_blacklisted === true) continue;
    const poolAddr = trimmedStringOrNull(pool.address, 64);
    const tvl = nonNegativeNumberOrNull(pool.tvl);
    const volObj = isRecord(pool.volume) ? pool.volume : null;
    const vol24 = nonNegativeNumberOrNull(volObj?.["24h"]);
    const createdMs = parseTimestampMs(pool.created_at);
    const rawLp = trimmedStringOrNull(pool.launchpad, 48)?.toLowerCase() ?? null;

    for (const rawTok of [pool.token_x, pool.token_y]) {
      if (!isRecord(rawTok)) continue;
      const addr = typeof rawTok.address === "string" ? rawTok.address.trim() : "";
      if (!isValidSolanaMint(addr) || QUOTE_MINTS.has(addr)) continue;

      const rec = ensureVenueRecord(byMint, venuesByMint, addr);
      addVenueTag(rec, venuesByMint, "meteora");
      if (!rec.launchpad && rawLp) rec.launchpad = rawLp;
      rec.symbol ??= trimmedStringOrNull(rawTok.symbol, 32);
      rec.name ??= trimmedStringOrNull(rawTok.name, 96);
      const dec = rawTok.decimals;
      if (
        rec.decimals === null &&
        typeof dec === "number" &&
        Number.isInteger(dec) &&
        dec >= 0 &&
        dec <= 18
      ) {
        rec.decimals = dec;
      }
      const price = positiveNumberOrNull(rawTok.price);
      if (tvl !== null && (rec.liquidityUsd === null || tvl > rec.liquidityUsd)) {
        rec.liquidityUsd = tvl;
        if (poolAddr) rec.graduatedPool = poolAddr;
        if (price !== null) rec.priceUsd = price;
      } else if (!rec.graduatedPool && poolAddr) {
        rec.graduatedPool = poolAddr;
      }
      if (vol24 !== null && (rec.volume24hUsd === null || vol24 > rec.volume24hUsd)) {
        rec.volume24hUsd = vol24;
      }
      rec.marketCapUsd ??= positiveNumberOrNull(rawTok.market_cap);
      if (
        createdMs !== null &&
        (rec.pairCreatedAtMs === null || createdMs < rec.pairCreatedAtMs)
      ) {
        rec.pairCreatedAtMs = createdMs;
      }
      parsed += 1;
    }
  }
  return parsed;
}

function parseOrcaV2PoolsPayload(
  payload: unknown,
  byMint: Map<string, VenueDiscoveryRecord>,
  venuesByMint: Map<string, Set<string>>,
): { parsed: number; nextCursor: string | null } {
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    return { parsed: 0, nextCursor: null };
  }
  const meta = isRecord(payload.meta) ? payload.meta : null;
  const cursorObj = meta && isRecord(meta.cursor) ? meta.cursor : null;
  const nextCursor =
    typeof cursorObj?.next === "string" && cursorObj.next.trim().length > 0
      ? cursorObj.next.trim()
      : null;

  let parsed = 0;
  for (const pool of payload.data) {
    if (!isRecord(pool) || pool.hasWarning === true) continue;
    const poolAddr = trimmedStringOrNull(pool.address, 64);
    const tvl = nonNegativeNumberOrNull(
      typeof pool.tvlUsdc === "string" ? Number(pool.tvlUsdc) : pool.tvlUsdc,
    );
    const stats = isRecord(pool.stats) ? pool.stats : null;
    const s24 = stats && isRecord(stats["24h"]) ? stats["24h"] : null;
    const vol24 = nonNegativeNumberOrNull(
      typeof s24?.volume === "string" ? Number(s24.volume) : s24?.volume,
    );

    for (const rawTok of [pool.tokenA, pool.tokenB]) {
      if (!isRecord(rawTok)) continue;
      const addr = typeof rawTok.address === "string" ? rawTok.address.trim() : "";
      if (!isValidSolanaMint(addr) || QUOTE_MINTS.has(addr)) continue;

      const rec = ensureVenueRecord(byMint, venuesByMint, addr);
      addVenueTag(rec, venuesByMint, "orca");
      rec.symbol ??= trimmedStringOrNull(rawTok.symbol, 32);
      rec.name ??= trimmedStringOrNull(rawTok.name, 96);
      const dec = rawTok.decimals;
      if (
        rec.decimals === null &&
        typeof dec === "number" &&
        Number.isInteger(dec) &&
        dec >= 0 &&
        dec <= 18
      ) {
        rec.decimals = dec;
      }
      const logo = typeof rawTok.imageUrl === "string" ? rawTok.imageUrl.trim() : "";
      if (!rec.logoUrl && logo && isSafeHttpsUrl(logo)) {
        rec.logoUrl = logo;
      }
      if (tvl !== null && (rec.liquidityUsd === null || tvl > rec.liquidityUsd)) {
        rec.liquidityUsd = tvl;
        if (poolAddr) rec.graduatedPool = poolAddr;
      } else if (!rec.graduatedPool && poolAddr) {
        rec.graduatedPool = poolAddr;
      }
      if (vol24 !== null && (rec.volume24hUsd === null || vol24 > rec.volume24hUsd)) {
        rec.volume24hUsd = vol24;
      }
      parsed += 1;
    }
  }
  return { parsed, nextCursor };
}

function parsePumpFunLivePayload(
  payload: unknown,
  byMint: Map<string, VenueDiscoveryRecord>,
  venuesByMint: Map<string, Set<string>>,
): number {
  if (!Array.isArray(payload)) return 0;
  let parsed = 0;
  for (const item of payload) {
    if (!isRecord(item)) continue;
    if (item.complete !== true || item.is_banned === true || item.nsfw === true) {
      continue;
    }
    const mint = typeof item.mint === "string" ? item.mint.trim() : "";
    if (!isValidSolanaMint(mint) || QUOTE_MINTS.has(mint)) continue;
    const poolAddr =
      trimmedStringOrNull(item.pump_swap_pool, 64) ??
      trimmedStringOrNull(item.pool_address, 64);
    if (!poolAddr) continue;

    const rec = ensureVenueRecord(byMint, venuesByMint, mint);
    addVenueTag(rec, venuesByMint, "pumpswap");
    rec.launchpad = "pump.fun";
    rec.launchpadInferred = false;
    rec.graduatedPool ??= poolAddr;
    rec.symbol ??= trimmedStringOrNull(item.symbol, 32);
    rec.name ??= trimmedStringOrNull(item.name, 96);
    const img = typeof item.image_uri === "string" ? item.image_uri.trim() : "";
    if (!rec.logoUrl && img && isSafeHttpsUrl(img)) rec.logoUrl = img;
    const tw = typeof item.twitter === "string" ? item.twitter.trim() : "";
    if (!rec.twitter && tw && isSafeHttpsUrl(tw)) rec.twitter = tw;

    const liq = nonNegativeNumberOrNull(item.canonical_pool_liquidity_usd);
    const vol24 = nonNegativeNumberOrNull(item.volume_24h_usd);
    const price = positiveNumberOrNull(item.price_usd);
    const mcap = positiveNumberOrNull(item.market_cap_usd ?? item.usd_market_cap);
    const createdMs = parseTimestampMs(item.created_timestamp);
    if (liq !== null && (rec.liquidityUsd === null || liq > rec.liquidityUsd)) {
      rec.liquidityUsd = liq;
      rec.graduatedPool = poolAddr;
      if (price !== null) rec.priceUsd = price;
    }
    if (vol24 !== null && (rec.volume24hUsd === null || vol24 > rec.volume24hUsd)) {
      rec.volume24hUsd = vol24;
    }
    rec.marketCapUsd ??= mcap;
    if (
      createdMs !== null &&
      (rec.pairCreatedAtMs === null || createdMs < rec.pairCreatedAtMs)
    ) {
      rec.pairCreatedAtMs = createdMs;
    }
    parsed += 1;
  }
  return parsed;
}

function parseDexScreenerPairsPayload(
  payload: unknown,
  byMint: Map<string, VenueDiscoveryRecord>,
  venuesByMint: Map<string, Set<string>>,
): number {
  const pairs = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.pairs)
      ? payload.pairs
      : [];

  let parsed = 0;
  for (const pair of pairs) {
    if (!isRecord(pair) || pair.chainId !== "solana") continue;
    const base = isRecord(pair.baseToken) ? pair.baseToken : null;
    const mint = typeof base?.address === "string" ? base.address.trim() : "";
    if (!isValidSolanaMint(mint) || QUOTE_MINTS.has(mint)) continue;

    const dexRaw = typeof pair.dexId === "string" ? pair.dexId : "";
    const venueId = normalizeDexVenueId(dexRaw);
    const rec = ensureVenueRecord(byMint, venuesByMint, mint);
    if (venueId) {
      addVenueTag(rec, venuesByMint, venueId);
    }

    rec.symbol ??= trimmedStringOrNull(base?.symbol, 32);
    rec.name ??= trimmedStringOrNull(base?.name, 96);

    const info = isRecord(pair.info) ? pair.info : null;
    if (info) {
      const img = typeof info.imageUrl === "string" ? info.imageUrl.trim() : "";
      if (!rec.logoUrl && img && isSafeHttpsUrl(img)) rec.logoUrl = img;
      if (Array.isArray(info.websites)) {
        for (const w of info.websites) {
          if (isRecord(w) && typeof w.url === "string" && isSafeHttpsUrl(w.url.trim())) {
            rec.website ??= w.url.trim();
            break;
          }
        }
      }
      if (Array.isArray(info.socials)) {
        for (const s of info.socials) {
          if (!isRecord(s) || typeof s.url !== "string") continue;
          const u = s.url.trim();
          if (!isSafeHttpsUrl(u)) continue;
          const t = typeof s.type === "string" ? s.type.toLowerCase() : "";
          if (t === "twitter" && !rec.twitter) rec.twitter = u;
          if (t === "telegram" && !rec.telegram) rec.telegram = u;
        }
      }
    }

    const liqObj = isRecord(pair.liquidity) ? pair.liquidity : null;
    const liq = nonNegativeNumberOrNull(liqObj?.usd);
    const volObj = isRecord(pair.volume) ? pair.volume : null;
    const vol24 = nonNegativeNumberOrNull(volObj?.h24);
    const chgObj = isRecord(pair.priceChange) ? pair.priceChange : null;
    const chg1h = finiteNumberOrNull(chgObj?.h1);
    const chg24 = finiteNumberOrNull(chgObj?.h24);
    const txObj = isRecord(pair.txns) ? pair.txns : null;
    const tx24 = txObj && isRecord(txObj.h24) ? txObj.h24 : null;
    const buys24 = nonNegativeIntOrNull(tx24?.buys);
    const sells24 = nonNegativeIntOrNull(tx24?.sells);
    const price = positiveNumberOrNull(pair.priceUsd);
    const createdMs = parseTimestampMs(pair.pairCreatedAt);
    const pairAddr = trimmedStringOrNull(pair.pairAddress, 64);

    if (liq !== null && (rec.liquidityUsd === null || liq > rec.liquidityUsd)) {
      rec.liquidityUsd = liq;
      if (pairAddr) rec.graduatedPool = pairAddr;
      if (price !== null) rec.priceUsd = price;
      if (chg1h !== null) rec.change1hPct = chg1h;
      if (chg24 !== null) rec.change24hPct = chg24;
    } else if (!rec.graduatedPool && pairAddr) {
      rec.graduatedPool = pairAddr;
    }

    if (vol24 !== null && (rec.volume24hUsd === null || vol24 > rec.volume24hUsd)) {
      rec.volume24hUsd = vol24;
    }
    if (buys24 !== null && (rec.buys24h === null || buys24 > rec.buys24h)) {
      rec.buys24h = buys24;
    }
    if (sells24 !== null && (rec.sells24h === null || sells24 > rec.sells24h)) {
      rec.sells24h = sells24;
    }
    if (
      createdMs !== null &&
      (rec.pairCreatedAtMs === null || createdMs < rec.pairCreatedAtMs)
    ) {
      rec.pairCreatedAtMs = createdMs;
    }
    rec.marketCapUsd ??= positiveNumberOrNull(pair.marketCap);
    rec.fdvUsd ??= positiveNumberOrNull(pair.fdv);
    if (!rec.launchpad) {
      const inferred = inferLaunchpadFromMintAndVenues(mint, rec.venues);
      if (inferred) {
        rec.launchpad = inferred;
        rec.launchpadInferred = true;
      }
    }
    parsed += 1;
  }
  return parsed;
}

/**
 * Enriches up to 60 Solana mints via DexScreener's batched `/tokens/v1/solana/{mints}`
 * endpoint (30 mints/request) to obtain real multi-venue DEX pair telemetry
 * (`dexId`, `liquidity.usd`, `volume.h24`, `txns.h24.buys/sells`, `pairCreatedAt`)
 * even for tokens not yet indexed by Jupiter or CoinGecko.
 */
export async function enrichMintsViaDexScreener(
  mints: readonly string[],
  byMint: Map<string, VenueDiscoveryRecord>,
  venuesByMint: Map<string, Set<string>>,
  options: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    maxMints?: number;
  } = {},
): Promise<number> {
  const timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS, 4_500);
  const maxMints = options.maxMints ?? 60;
  const cleanMints: string[] = [];
  const seen = new Set<string>();
  for (const m of mints) {
    if (!seen.has(m) && isValidSolanaMint(m) && !QUOTE_MINTS.has(m)) {
      seen.add(m);
      cleanMints.push(m);
    }
    if (cleanMints.length >= maxMints) break;
  }

  const chunks: string[][] = [];
  for (let i = 0; i < cleanMints.length; i += 30) {
    chunks.push(cleanMints.slice(i, i + 30));
  }

  let parsedTotal = 0;
  await Promise.all(
    chunks.map(async (chunk) => {
      const payload = await fetchJsonWithTimeout(
        `${DEXSCREENER_TOKENS_BASE_URL}/${chunk.join(",")}`,
        {
          headers: {
            accept: "application/json",
            "user-agent": "PennysiaTokens/1.0 (+https://pennysia.com)",
          },
          timeoutMs,
          fetchImpl: options.fetchImpl,
        },
      );
      parsedTotal += parseDexScreenerPairsPayload(payload, byMint, venuesByMint);
    }),
  );
  return parsedTotal;
}

/**
 * Discovers active & graduated Solana tokens across PumpSwap, Raydium LaunchLab,
 * Raydium pools, Meteora DAMM v2, and DexScreener in parallel.
 * Uses a 5-minute in-memory cache so public DEX APIs are never burst-limited.
 */
export async function fetchMultiVenueDiscovery(options: {
  fetchImpl?: typeof fetch;
  nowMs?: number;
  timeoutMs?: number;
  bypassCache?: boolean;
  /** Enables paginated direct DEX crawlers (Raydium, Meteora DLMM, Orca v2, Pump.fun, GeckoTerminal cursors) for Cron sweeps. */
  deep?: boolean;
  cursors?: Partial<CrawlCursorState>;
} = {}): Promise<MultiVenueDiscoveryResult> {
  const now = options.nowMs ?? Date.now();
  const useCache =
    !options.bypassCache && !options.deep && options.fetchImpl === undefined;
  if (useCache && cachedDiscovery && now - cachedDiscovery.fetchedAt < VENUE_CACHE_TTL_MS) {
    return cachedDiscovery.result;
  }

  const timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS, 4_500);
  const headers = {
    accept: "application/json",
    "user-agent": "PennysiaTokens/1.0 (+https://pennysia.com)",
  };

  const cur: CrawlCursorState = {
    raydiumPage: Math.max(2, options.cursors?.raydiumPage ?? DEFAULT_CRAWL_CURSORS.raydiumPage),
    meteoraDlmmPage: Math.max(1, options.cursors?.meteoraDlmmPage ?? DEFAULT_CRAWL_CURSORS.meteoraDlmmPage),
    orcaPage: Math.max(1, options.cursors?.orcaPage ?? DEFAULT_CRAWL_CURSORS.orcaPage),
    orcaCursor: options.cursors?.orcaCursor ?? null,
    pumpswapPage: Math.max(2, options.cursors?.pumpswapPage ?? DEFAULT_CRAWL_CURSORS.pumpswapPage),
    launchlabPage: Math.max(2, options.cursors?.launchlabPage ?? DEFAULT_CRAWL_CURSORS.launchlabPage),
    meteoraDammPage: Math.max(2, options.cursors?.meteoraDammPage ?? DEFAULT_CRAWL_CURSORS.meteoraDammPage),
    pumpLiveOffset: Math.max(0, options.cursors?.pumpLiveOffset ?? DEFAULT_CRAWL_CURSORS.pumpLiveOffset),
    gtSolanaPage: Math.max(1, options.cursors?.gtSolanaPage ?? DEFAULT_CRAWL_CURSORS.gtSolanaPage),
  };

  const gtDeepFeeds = options.deep
    ? [
        {
          venueId: "pumpswap",
          inferredLaunchpad: "pump.fun",
          url: `https://api.geckoterminal.com/api/v2/networks/solana/dexes/pumpswap/pools?include=base_token&sort=h24_volume_usd_desc&page=${cur.pumpswapPage}`,
        },
        {
          venueId: "raydium-launchlab",
          inferredLaunchpad: "raydium-launchlab",
          url: `https://api.geckoterminal.com/api/v2/networks/solana/dexes/raydium-launchlab/pools?include=base_token&sort=h24_volume_usd_desc&page=${cur.launchlabPage}`,
        },
        {
          venueId: "meteora",
          inferredLaunchpad: "met-dbc",
          url: `https://api.geckoterminal.com/api/v2/networks/solana/dexes/meteora-damm-v2/pools?include=base_token&sort=h24_volume_usd_desc&page=${cur.meteoraDammPage}`,
        },
        {
          venueId: "geckoterminal",
          inferredLaunchpad: null,
          url: `https://api.geckoterminal.com/api/v2/networks/solana/pools?include=base_token&sort=h24_volume_usd_desc&page=${cur.gtSolanaPage}`,
        },
        {
          venueId: "geckoterminal",
          inferredLaunchpad: null,
          url: "https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?include=base_token&page=1",
        },
      ]
    : [];

  const gtFeeds = [...GECKOTERMINAL_VENUE_FEEDS, ...gtDeepFeeds];

  const gtResults: Array<{
    feed: { venueId: string; inferredLaunchpad: string | null; url: string };
    payload: unknown;
  }> = [];

  const orcaUrl = cur.orcaCursor
    ? `${ORCA_V2_POOLS_BASE_URL}&after=${encodeURIComponent(cur.orcaCursor)}`
    : ORCA_V2_POOLS_BASE_URL;

  const [
    _,
    raydiumPoolsP1,
    raydiumPoolsCursor,
    meteoraDlmmPools,
    orcaV2Pools,
    pumpLiveCoins,
    dsBoosts,
    dsProfiles,
  ] = await Promise.all([
    // Bound GeckoTerminal concurrency to 2 to avoid public 429 burst throttling
    runWithConcurrency(gtFeeds, 2, async (feed) => {
      const payload = await fetchJsonWithTimeout(feed.url, {
        headers,
        timeoutMs,
        fetchImpl: options.fetchImpl,
      });
      gtResults.push({ feed, payload });
    }),
    fetchJsonWithTimeout(`${RAYDIUM_TOP_POOLS_BASE_URL}&page=1`, {
      headers,
      timeoutMs,
      fetchImpl: options.fetchImpl,
    }),
    options.deep
      ? fetchJsonWithTimeout(`${RAYDIUM_TOP_POOLS_BASE_URL}&page=${cur.raydiumPage}`, {
          headers,
          timeoutMs,
          fetchImpl: options.fetchImpl,
        })
      : Promise.resolve(null),
    options.deep
      ? fetchJsonWithTimeout(
          `${METEORA_DLMM_POOLS_BASE_URL}&page=${cur.meteoraDlmmPage}`,
          {
            headers,
            timeoutMs,
            fetchImpl: options.fetchImpl,
          },
        )
      : Promise.resolve(null),
    options.deep
      ? fetchJsonWithTimeout(orcaUrl, {
          headers,
          timeoutMs,
          fetchImpl: options.fetchImpl,
        })
      : Promise.resolve(null),
    options.deep
      ? fetchJsonWithTimeout(
          `${PUMPFUN_LIVE_BASE_URL}&offset=${cur.pumpLiveOffset}`,
          {
            headers: {
              ...headers,
              origin: "https://pump.fun",
            },
            timeoutMs,
            fetchImpl: options.fetchImpl,
          },
        )
      : Promise.resolve(null),
    fetchJsonWithTimeout(DEXSCREENER_BOOSTS_URL, {
      headers,
      timeoutMs,
      fetchImpl: options.fetchImpl,
    }),
    fetchJsonWithTimeout(DEXSCREENER_PROFILES_URL, {
      headers,
      timeoutMs,
      fetchImpl: options.fetchImpl,
    }),
  ]);
  void _;

  const byMint = new Map<string, VenueDiscoveryRecord>();
  const venuesByMint = new Map<string, Set<string>>();
  const seenGtPoolsByMint = new Map<string, Set<string>>();
  const activeVenuesSet = new Set<string>();

  for (const { feed, payload } of gtResults) {
    const count = parseGeckoTerminalVenuePayload(
      payload,
      feed.venueId,
      feed.inferredLaunchpad,
      byMint,
      venuesByMint,
      seenGtPoolsByMint,
    );
    if (count > 0) activeVenuesSet.add(feed.venueId);
  }

  if (parseRaydiumPoolsPayload(raydiumPoolsP1, byMint, venuesByMint) > 0) {
    activeVenuesSet.add("raydium");
  }
  const rayCursorCount = raydiumPoolsCursor
    ? parseRaydiumPoolsPayload(raydiumPoolsCursor, byMint, venuesByMint)
    : 0;
  if (rayCursorCount > 0) activeVenuesSet.add("raydium");

  const meteoraDlmmCount = meteoraDlmmPools
    ? parseMeteoraDlmmPoolsPayload(meteoraDlmmPools, byMint, venuesByMint)
    : 0;
  if (meteoraDlmmCount > 0) activeVenuesSet.add("meteora");

  const orcaParsed = orcaV2Pools
    ? parseOrcaV2PoolsPayload(orcaV2Pools, byMint, venuesByMint)
    : { parsed: 0, nextCursor: null };
  if (orcaParsed.parsed > 0) activeVenuesSet.add("orca");

  const pumpLiveCount = pumpLiveCoins
    ? parsePumpFunLivePayload(pumpLiveCoins, byMint, venuesByMint)
    : 0;
  if (pumpLiveCount > 0) activeVenuesSet.add("pumpswap");

  // Collect DexScreener trending/profiled Solana mints + enrich all discovered mints via DexScreener
  const dsMintsToEnrich: string[] = [];
  const dsSeen = new Set<string>();
  const collectDsList = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!isRecord(item) || item.chainId !== "solana") continue;
      const addr =
        typeof item.tokenAddress === "string" ? item.tokenAddress.trim() : "";
      if (addr && isValidSolanaMint(addr) && !QUOTE_MINTS.has(addr) && !dsSeen.has(addr)) {
        dsSeen.add(addr);
        dsMintsToEnrich.push(addr);
      }
    }
  };
  collectDsList(dsBoosts);
  collectDsList(dsProfiles);
  // Also include PumpSwap / LaunchLab / Meteora / Raydium / Orca discovered mints so we get cross-venue pairs & 24h buys/sells
  for (const mint of byMint.keys()) {
    if (!dsSeen.has(mint)) {
      dsSeen.add(mint);
      dsMintsToEnrich.push(mint);
    }
  }

  if (dsMintsToEnrich.length > 0) {
    const dsParsedCount = await enrichMintsViaDexScreener(dsMintsToEnrich, byMint, venuesByMint, {
      fetchImpl: options.fetchImpl,
      timeoutMs,
      maxMints: options.deep ? 180 : 60,
    });
    if (dsParsedCount > 0 || (Array.isArray(dsBoosts) && dsBoosts.length > 0) || (Array.isArray(dsProfiles) && dsProfiles.length > 0)) {
      activeVenuesSet.add("dexscreener");
    }
  }

  // Finalize launchpad inference for every discovered mint
  for (const rec of byMint.values()) {
    if (!rec.launchpad) {
      const inferred = inferLaunchpadFromMintAndVenues(rec.mint, rec.venues);
      if (inferred) {
        rec.launchpad = inferred;
        rec.launchpadInferred = true;
      }
    }
  }

  // Advance rotating pagination cursors cleanly for D1 stateful crawling
  const nextCursors: CrawlCursorState = {
    raydiumPage: cur.raydiumPage >= 25 || rayCursorCount === 0 ? 2 : cur.raydiumPage + 1,
    meteoraDlmmPage:
      cur.meteoraDlmmPage >= 40 || meteoraDlmmCount === 0 ? 1 : cur.meteoraDlmmPage + 1,
    orcaPage: cur.orcaPage >= 30 || !orcaParsed.nextCursor ? 1 : cur.orcaPage + 1,
    orcaCursor: cur.orcaPage >= 30 ? null : orcaParsed.nextCursor,
    pumpswapPage: cur.pumpswapPage >= 10 ? 2 : cur.pumpswapPage + 1,
    launchlabPage: cur.launchlabPage >= 10 ? 2 : cur.launchlabPage + 1,
    meteoraDammPage: cur.meteoraDammPage >= 10 ? 2 : cur.meteoraDammPage + 1,
    pumpLiveOffset: cur.pumpLiveOffset >= 200 || pumpLiveCount === 0 ? 0 : cur.pumpLiveOffset + 50,
    gtSolanaPage: cur.gtSolanaPage >= 10 ? 1 : cur.gtSolanaPage + 1,
  };

  // If GeckoTerminal transiently 429'd while we still have a recent (<15m) cached discovery,
  // carry forward cached venue tags for any missing venues so live reads never lose PumpSwap/LaunchLab/Meteora.
  if (
    options.fetchImpl === undefined &&
    cachedDiscovery &&
    now - cachedDiscovery.fetchedAt < VENUE_STALE_TTL_MS
  ) {
    for (const v of cachedDiscovery.result.activeVenues) {
      if (!activeVenuesSet.has(v)) {
        activeVenuesSet.add(v);
        for (const [m, rec] of cachedDiscovery.result.byMint) {
          if (rec.venues.includes(v) && !byMint.has(m)) {
            byMint.set(m, { ...rec, venues: [...rec.venues] });
            venuesByMint.set(m, new Set(rec.venues));
          }
        }
      }
    }
  }

  const result: MultiVenueDiscoveryResult = {
    byMint,
    venuesByMint,
    activeVenues: Array.from(activeVenuesSet),
    nextCursors,
  };

  // Always warm cache from live discovery (including Cron `deep: true` sweeps)
  // so subsequent HTTP reads reuse the deep multi-venue set with zero extra GeckoTerminal calls.
  if (options.fetchImpl === undefined && byMint.size > 0) {
    cachedDiscovery = { fetchedAt: now, result };
  }

  return result;
}
