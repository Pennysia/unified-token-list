import {
  isSafeHttpsUrl,
  isValidSolanaMint,
  TOKEN_2022_PROGRAM_ID,
  type TokenProgram,
} from "../types.js";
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

export const JUPITER_LITE_VERIFIED_URL =
  "https://lite-api.jup.ag/tokens/v2/tag?query=verified";
export const JUPITER_PRO_VERIFIED_URL =
  "https://api.jup.ag/tokens/v2/tag?query=verified";
export const JUPITER_LITE_LST_URL =
  "https://lite-api.jup.ag/tokens/v2/tag?query=lst";
export const JUPITER_PRO_LST_URL =
  "https://api.jup.ag/tokens/v2/tag?query=lst";
export const JUPITER_LITE_STOCKS_URL =
  "https://lite-api.jup.ag/tokens/v2/stocks/24h?limit=100";
export const JUPITER_PRO_STOCKS_URL =
  "https://api.jup.ag/tokens/v2/stocks/24h?limit=100";
export const JUPITER_LITE_SEARCH_URL =
  "https://lite-api.jup.ag/tokens/v2/search";
export const JUPITER_PRO_SEARCH_URL =
  "https://api.jup.ag/tokens/v2/search";
export const JUPITER_DATAPI_CHARTS_BASE_URL =
  "https://datapi.jup.ag/v2/charts";
export const JUPITER_LITE_PRICE_V3_URL = "https://lite-api.jup.ag/price/v3";
export const JUPITER_PRO_PRICE_V3_URL = "https://api.jup.ag/price/v3";

const JUPITER_SPARKLINE_CACHE_TTL_MS = 15 * 60 * 1000;
const JUPITER_SPARKLINE_MAX_CACHE = 400;
const JUPITER_SPARKLINE_TIMEOUT_MS = 3_500;
const JUPITER_SPARKLINE_POINTS = 168;
const JUPITER_VERIFIED_TIMEOUT_MS = 8_000;
const JUPITER_VERIFIED_FRESH_TTL_MS = 3 * 60 * 1000;
const JUPITER_VERIFIED_STALE_TTL_MS = 15 * 60 * 1000;
export const JUPITER_SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const JUPITER_SEARCH_MAX_CACHE = 800;
export const JUPITER_LIVE_PRICE_TTL_MS = 15 * 1000;
const JUPITER_LIVE_PRICE_MAX_MINTS = 150;
const JUPITER_LIVE_PRICE_BATCH_SIZE = 50;
const JUPITER_LIVE_PRICE_TIMEOUT_MS = 4_000;

export interface JupiterChartSeries {
  readonly closes: readonly number[];
  readonly volumes: readonly number[] | null;
  readonly dirs: readonly (-1 | 0 | 1)[] | null;
}

interface SparklineCacheEntry {
  fetchedAt: number;
  points: readonly number[] | null;
}

interface ChartSeriesCacheEntry {
  fetchedAt: number;
  series: JupiterChartSeries | null;
}

interface VerifiedCacheEntry {
  endpoint: string;
  fetchedAt: number;
  records: Map<string, JupiterTokenRecord>;
}

interface SearchCacheEntry {
  fetchedAt: number;
  record: JupiterTokenRecord | null;
}

export interface JupiterLivePriceTick {
  priceUsd: number;
  change24hPct: number | null;
}

interface LivePriceCacheEntry {
  fetchedAt: number;
  ticks: Map<string, JupiterLivePriceTick>;
}

const jupiterSparklineCache = new Map<string, SparklineCacheEntry>();
const jupiterChartSeriesCache = new Map<string, ChartSeriesCacheEntry>();
const JUPITER_CHART_SERIES_MAX_CACHE = 240;
const jupiterSearchCache = new Map<string, SearchCacheEntry>();
const jupiterLivePriceCache = new Map<string, LivePriceCacheEntry>();
const jupiterLivePriceInFlight = new Map<string, Promise<Map<string, JupiterLivePriceTick>>>();
let jupiterVerifiedCache: VerifiedCacheEntry | null = null;

export function clearJupiterSparklineCache(): void {
  jupiterSparklineCache.clear();
  jupiterChartSeriesCache.clear();
}

export function clearJupiterVerifiedCache(): void {
  jupiterVerifiedCache = null;
  jupiterSearchCache.clear();
  jupiterLivePriceCache.clear();
  jupiterLivePriceInFlight.clear();
}

export interface JupiterTokenRecord {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  program: TokenProgram;
  logoUrl: string | null;
  website: string | null;
  twitter?: string | null;
  telegram?: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  liquidityUsd: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  holders: number | null;
  organicScore: number | null;
  topHoldersPct?: number | null;
  devBalancePct?: number | null;
  organicVolume24hUsd?: number | null;
  buyVolume24hUsd?: number | null;
  sellVolume24hUsd?: number | null;
  numSells24h?: number | null;
  createdAtMs?: number | null;
  launchpad?: string | null;
  graduatedPool?: string | null;
  change1hPct?: number | null;
  change24hPct: number | null;
  volume1hUsd?: number | null;
  volume24hUsd: number | null;
  trades1h?: number | null;
  traders1h?: number | null;
  trades24h?: number | null;
  traders24h?: number | null;
  mintAuthorityRevoked: boolean | null;
  freezeAuthorityRevoked: boolean | null;
  tags: string[];
  /** True when loaded via `/search` or D1 enrichment cache (telemetry only, not Jupiter Verified admission). */
  enrichmentOnly?: boolean;
}

export interface FetchJupiterOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  endpoint?: string;
  nowMs?: number;
  bypassCache?: boolean;
}

/** Jupiter v2 catalog backfill window (2024-06-05..2024-06-09 UTC). */
const JUP_BACKFILL_START_MS = Date.UTC(2024, 5, 4, 0, 0, 0);
const JUP_BACKFILL_END_MS = Date.UTC(2024, 5, 10, 0, 0, 0);

function parseIsoMs(v: unknown): number | null {
  if (typeof v !== "string" || v.trim().length === 0) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function resolveJupiterOnchainCreatedAt(item: Record<string, unknown>): number | null {
  const firstPool = isRecord(item.firstPool) ? item.firstPool : null;
  const firstPoolMs = parseIsoMs(firstPool?.createdAt);
  const rawMintMs = parseIsoMs(item.createdAt);
  const mintMs =
    rawMintMs !== null &&
    (rawMintMs < JUP_BACKFILL_START_MS || rawMintMs > JUP_BACKFILL_END_MS)
      ? rawMintMs
      : null;
  if (firstPoolMs !== null && mintMs !== null) return Math.min(firstPoolMs, mintMs);
  if (firstPoolMs !== null) return firstPoolMs;
  return mintMs;
}

function parseJupiterRecord(
  item: unknown,
  allowPartialIdentity = false,
): JupiterTokenRecord | null {
  if (!isRecord(item)) return null;

  const mint =
    typeof item.id === "string"
      ? item.id.trim()
      : typeof item.address === "string"
        ? item.address.trim()
        : null;
  if (!mint || !isValidSolanaMint(mint)) return null;

  const symbol = trimmedStringOrNull(item.symbol, 32) ?? (allowPartialIdentity ? "" : null);
  const name = trimmedStringOrNull(item.name, 120) ?? (allowPartialIdentity ? "" : null);
  const decimals =
    typeof item.decimals === "number" &&
    Number.isInteger(item.decimals) &&
    item.decimals >= 0 &&
    item.decimals <= 18
      ? item.decimals
      : null;

  if (symbol === null || name === null || decimals === null) return null;

  const program: TokenProgram =
    item.tokenProgram === TOKEN_2022_PROGRAM_ID ? "token-2022" : "spl-token";

  const logoUrl = isSafeHttpsUrl(item.icon) ? item.icon : null;
  const website = isSafeHttpsUrl(item.website) ? item.website : null;
  const twitter = isSafeHttpsUrl(item.twitter) ? item.twitter : null;
  const telegram = isSafeHttpsUrl(item.telegram) ? item.telegram : null;

  const stats1h = isRecord(item.stats1h) ? item.stats1h : null;
  const buyVol1h = nonNegativeNumberOrNull(stats1h?.buyVolume);
  const sellVol1h = nonNegativeNumberOrNull(stats1h?.sellVolume);
  const volume1hUsd =
    buyVol1h !== null || sellVol1h !== null
      ? (buyVol1h ?? 0) + (sellVol1h ?? 0)
      : null;
  const buys1h = nonNegativeIntOrNull(stats1h?.numBuys);
  const sells1h = nonNegativeIntOrNull(stats1h?.numSells);
  const trades1h =
    buys1h !== null || sells1h !== null ? (buys1h ?? 0) + (sells1h ?? 0) : null;
  const traders1h = nonNegativeIntOrNull(stats1h?.numTraders);

  const stats24h = isRecord(item.stats24h) ? item.stats24h : null;
  const buyVol = nonNegativeNumberOrNull(stats24h?.buyVolume);
  const sellVol = nonNegativeNumberOrNull(stats24h?.sellVolume);
  const volume24hUsd =
    buyVol !== null || sellVol !== null ? (buyVol ?? 0) + (sellVol ?? 0) : null;
  const buys24h = nonNegativeIntOrNull(stats24h?.numBuys);
  const sells24h = nonNegativeIntOrNull(stats24h?.numSells);
  const buyOrgVol24h = nonNegativeNumberOrNull(stats24h?.buyOrganicVolume);
  const sellOrgVol24h = nonNegativeNumberOrNull(stats24h?.sellOrganicVolume);
  const organicVolume24hUsd =
    buyOrgVol24h !== null || sellOrgVol24h !== null
      ? (buyOrgVol24h ?? 0) + (sellOrgVol24h ?? 0)
      : null;
  const trades24h =
    buys24h !== null || sells24h !== null
      ? (buys24h ?? 0) + (sells24h ?? 0)
      : null;
  const traders24h = nonNegativeIntOrNull(stats24h?.numTraders);

  const priceUsd = positiveNumberOrNull(item.usdPrice);
  const rawChange1h = finiteNumberOrNull(stats1h?.priceChange);
  const rawChange24h = finiteNumberOrNull(stats24h?.priceChange);
  // Fail-closed guard: Jupiter emits -100% when usdPrice is missing/unpriced
  const change1hPct =
    rawChange1h !== null && (priceUsd !== null || rawChange1h > -99.9)
      ? rawChange1h
      : null;
  const change24hPct =
    rawChange24h !== null && (priceUsd !== null || rawChange24h > -99.9)
      ? rawChange24h
      : null;

  // Jupiter v2 puts `audit.mintAuthorityDisabled: true` when revoked, and
  // omits that boolean while setting top-level `mintAuthority: "<pubkey>"` when active.
  const audit = isRecord(item.audit) ? item.audit : null;
  const mintAuthorityRevoked =
    typeof audit?.mintAuthorityDisabled === "boolean"
      ? audit.mintAuthorityDisabled
      : typeof item.mintAuthority === "string" &&
          item.mintAuthority.trim().length > 0
        ? false
        : null;
  const freezeAuthorityRevoked =
    typeof audit?.freezeAuthorityDisabled === "boolean"
      ? audit.freezeAuthorityDisabled
      : typeof item.freezeAuthority === "string" &&
          item.freezeAuthority.trim().length > 0
        ? false
        : null;
  const topHoldersPct = nonNegativeNumberOrNull(audit?.topHoldersPercentage);
  const devBalancePct = nonNegativeNumberOrNull(audit?.devBalancePercentage);
  const launchpad = trimmedStringOrNull(item.launchpad, 64)?.toLowerCase() ?? null;
  const graduatedPool = trimmedStringOrNull(item.graduatedPool, 64);

  const tags = Array.isArray(item.tags)
    ? item.tags.filter((t): t is string => typeof t === "string")
    : [];

  return {
    mint,
    symbol,
    name,
    decimals,
    program,
    logoUrl,
    website,
    twitter,
    telegram,
    priceUsd,
    marketCapUsd: positiveNumberOrNull(item.mcap),
    fdvUsd: positiveNumberOrNull(item.fdv),
    liquidityUsd: nonNegativeNumberOrNull(item.liquidity),
    circulatingSupply: positiveNumberOrNull(item.circSupply),
    totalSupply: positiveNumberOrNull(item.totalSupply),
    holders: nonNegativeIntOrNull(item.holderCount),
    organicScore: finiteNumberOrNull(item.organicScore),
    topHoldersPct:
      topHoldersPct !== null && topHoldersPct <= 100 ? topHoldersPct : null,
    devBalancePct:
      devBalancePct !== null && devBalancePct <= 100 ? devBalancePct : null,
    organicVolume24hUsd,
    buyVolume24hUsd: buyVol,
    sellVolume24hUsd: sellVol,
    numSells24h: sells24h,
    createdAtMs: resolveJupiterOnchainCreatedAt(item),
    launchpad,
    graduatedPool,
    change1hPct,
    change24hPct,
    volume1hUsd: volume1hUsd !== null && volume1hUsd > 0 ? volume1hUsd : null,
    volume24hUsd: volume24hUsd !== null && volume24hUsd > 0 ? volume24hUsd : null,
    trades1h,
    traders1h,
    trades24h,
    traders24h,
    mintAuthorityRevoked,
    freezeAuthorityRevoked,
    tags,
  };
}

/**
 * Fetches Jupiter Verified v2 tokens + verified Solana LSTs (`tag?query=lst`).
 * Uses https://api.jup.ag/tokens/v2/tag?query=verified with x-api-key when
 * JUPITER_API_KEY is configured, otherwise https://lite-api.jup.ag/tokens/v2/tag?query=verified.
 * Fails closed silently to an empty map on error.
 */
export async function fetchJupiterVerifiedSource(
  options: FetchJupiterOptions = {},
): Promise<Map<string, JupiterTokenRecord>> {
  const apiKey = options.apiKey?.trim();
  const endpoint =
    options.endpoint ??
    (apiKey ? JUPITER_PRO_VERIFIED_URL : JUPITER_LITE_VERIFIED_URL);
  const lstEndpoint =
    options.endpoint === undefined
      ? apiKey
        ? JUPITER_PRO_LST_URL
        : JUPITER_LITE_LST_URL
      : null;
  const stocksEndpoint =
    options.endpoint === undefined
      ? apiKey
        ? JUPITER_PRO_STOCKS_URL
        : JUPITER_LITE_STOCKS_URL
      : null;

  const now = options.nowMs ?? Date.now();
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  if (
    useCache &&
    jupiterVerifiedCache &&
    jupiterVerifiedCache.endpoint === endpoint &&
    now - jupiterVerifiedCache.fetchedAt >= 0 &&
    now - jupiterVerifiedCache.fetchedAt < JUPITER_VERIFIED_FRESH_TTL_MS
  ) {
    return new Map(jupiterVerifiedCache.records);
  }

  const result = new Map<string, JupiterTokenRecord>();
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers["x-api-key"] = apiKey;
  }
  const timeoutMs = options.timeoutMs ?? JUPITER_VERIFIED_TIMEOUT_MS;

  const [payload, lstPayload, stocksPayload] = await Promise.all([
    fetchJsonWithTimeout(endpoint, {
      headers,
      timeoutMs,
      fetchImpl: options.fetchImpl,
      edgeCacheTtlSeconds: 180,
    }),
    lstEndpoint
      ? fetchJsonWithTimeout(lstEndpoint, {
          headers,
          timeoutMs,
          fetchImpl: options.fetchImpl,
          edgeCacheTtlSeconds: 180,
        })
      : Promise.resolve(null),
    stocksEndpoint
      ? fetchJsonWithTimeout(stocksEndpoint, {
          headers,
          timeoutMs,
          fetchImpl: options.fetchImpl,
          edgeCacheTtlSeconds: 180,
        })
      : Promise.resolve(null),
  ]);

  if (Array.isArray(payload)) {
    for (const item of payload) {
      const rec = parseJupiterRecord(item, false);
      if (rec) result.set(rec.mint, rec);
    }
  }

  if (Array.isArray(lstPayload)) {
    for (const item of lstPayload) {
      const rec = parseJupiterRecord(item, false);
      if (rec && !result.has(rec.mint)) {
        if (!rec.tags.includes("lst")) rec.tags.push("lst");
        result.set(rec.mint, rec);
      }
    }
  }

  if (Array.isArray(stocksPayload)) {
    for (const item of stocksPayload) {
      const rec = parseJupiterRecord(item, false);
      if (rec && !result.has(rec.mint)) {
        if (!rec.tags.includes("stocks")) rec.tags.push("stocks");
        result.set(rec.mint, rec);
      }
    }
  }

  if (options.fetchImpl === undefined) {
    if (result.size > 0) {
      jupiterVerifiedCache = {
        endpoint,
        fetchedAt: now,
        records: new Map(result),
      };
    } else if (
      jupiterVerifiedCache &&
      jupiterVerifiedCache.endpoint === endpoint &&
      now - jupiterVerifiedCache.fetchedAt < JUPITER_VERIFIED_STALE_TTL_MS
    ) {
      // Transient 429 or timeout fallback: preserve last-known-good verified set within 15m
      return new Map(jupiterVerifiedCache.records);
    }
  }

  return result;
}

/**
 * Batch-enriches specific curated Solana mints (e.g. institutional RWAs and
 * curated tokens absent from Jupiter's `verified` tag list) via `/tokens/v2/search?query=mint1,mint2,...`.
 * Fails closed silently on error.
 */
export async function fetchJupiterTokensByMints(
  mints: readonly string[],
  options: FetchJupiterOptions = {},
): Promise<Map<string, JupiterTokenRecord>> {
  const result = new Map<string, JupiterTokenRecord>();
  const validMints = Array.from(new Set(mints.filter((m) => isValidSolanaMint(m))));
  if (validMints.length === 0) return result;

  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const now = options.nowMs ?? Date.now();
  const toFetch: string[] = [];

  if (useCache) {
    for (const mint of validMints) {
      const cached = jupiterSearchCache.get(mint);
      if (
        cached &&
        now - cached.fetchedAt >= 0 &&
        now - cached.fetchedAt < JUPITER_SEARCH_CACHE_TTL_MS
      ) {
        if (cached.record) result.set(mint, cached.record);
      } else {
        toFetch.push(mint);
      }
    }
  } else {
    toFetch.push(...validMints);
  }

  if (toFetch.length === 0) return result;

  const apiKey = options.apiKey?.trim();
  const baseUrl = apiKey ? JUPITER_PRO_SEARCH_URL : JUPITER_LITE_SEARCH_URL;
  const headers: Record<string, string> = {};
  if (apiKey) headers["x-api-key"] = apiKey;

  const BATCH = 100;
  const chunks: string[][] = [];
  for (let i = 0; i < toFetch.length; i += BATCH) {
    chunks.push(toFetch.slice(i, i + BATCH));
  }
  await runWithConcurrency(chunks, 4, async (chunk) => {
    const url = `${baseUrl}?query=${encodeURIComponent(chunk.join(","))}`;
    const payload = await fetchJsonWithTimeout(url, {
      headers,
      timeoutMs: options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS,
      fetchImpl: options.fetchImpl,
    });
    const found = new Set<string>();
    if (Array.isArray(payload)) {
      for (const item of payload) {
        const rec = parseJupiterRecord(item, true);
        if (!rec) continue;
        if (!rec.tags.includes("verified") && !rec.tags.includes("lst")) {
          rec.enrichmentOnly = true;
        }
        result.set(rec.mint, rec);
        found.add(rec.mint);
        if (useCache) {
          if (jupiterSearchCache.size >= JUPITER_SEARCH_MAX_CACHE) {
            const oldestKey = jupiterSearchCache.keys().next().value;
            if (oldestKey !== undefined) jupiterSearchCache.delete(oldestKey);
          }
          jupiterSearchCache.set(rec.mint, { fetchedAt: now, record: rec });
        }
      }
    }
    if (useCache && Array.isArray(payload)) {
      for (const mint of chunk) {
        if (!found.has(mint)) {
          if (jupiterSearchCache.size >= JUPITER_SEARCH_MAX_CACHE) {
            const oldestKey = jupiterSearchCache.keys().next().value;
            if (oldestKey !== undefined) jupiterSearchCache.delete(oldestKey);
          }
          jupiterSearchCache.set(mint, { fetchedAt: now, record: null });
        }
      }
    }
  });

  return result;
}

/**
 * Fetches live spot USD price and 24h change from Jupiter Price API v3
 * (`price/v3?ids=...`) in batches of 50 mints (capped at 150 mints).
 * Shares a 15-second in-memory cache + single-flight deduplication so thousands
 * of open tabs generate constant upstream cost. Fails closed to empty/partial map.
 */
export async function fetchJupiterLivePrices(
  mints: readonly string[],
  options: FetchJupiterOptions = {},
): Promise<Map<string, JupiterLivePriceTick>> {
  const unique = Array.from(new Set(mints.filter((m) => isValidSolanaMint(m)))).slice(
    0,
    JUPITER_LIVE_PRICE_MAX_MINTS,
  );
  if (unique.length === 0) return new Map();

  const apiKey = options.apiKey?.trim();
  const baseUrl = apiKey ? JUPITER_PRO_PRICE_V3_URL : JUPITER_LITE_PRICE_V3_URL;
  const fingerprint = `${apiKey ? "pro" : "lite"}:${unique.slice().sort().join(",")}`;
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const now = options.nowMs ?? Date.now();

  if (useCache) {
    const cached = jupiterLivePriceCache.get(fingerprint);
    if (
      cached &&
      now - cached.fetchedAt >= 0 &&
      now - cached.fetchedAt < JUPITER_LIVE_PRICE_TTL_MS
    ) {
      return new Map(cached.ticks);
    }
    const existing = jupiterLivePriceInFlight.get(fingerprint);
    if (existing) {
      try {
        return new Map(await existing);
      } catch {
        if (jupiterLivePriceInFlight.get(fingerprint) === existing) {
          jupiterLivePriceInFlight.delete(fingerprint);
        }
      }
    }
  }

  const headers: Record<string, string> = {};
  if (apiKey) headers["x-api-key"] = apiKey;

  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += JUPITER_LIVE_PRICE_BATCH_SIZE) {
    batches.push(unique.slice(i, i + JUPITER_LIVE_PRICE_BATCH_SIZE));
  }

  const promise = (async () => {
    const out = new Map<string, JupiterLivePriceTick>();
    await runWithConcurrency(batches, 3, async (batch) => {
      const url = `${baseUrl}?ids=${encodeURIComponent(batch.join(","))}`;
      const payload = await fetchJsonWithTimeout(url, {
        headers,
        timeoutMs: options.timeoutMs ?? JUPITER_LIVE_PRICE_TIMEOUT_MS,
        fetchImpl: options.fetchImpl,
      });
      if (!isRecord(payload)) return;
      for (const mint of batch) {
        const entry = payload[mint];
        if (!isRecord(entry)) continue;
        const priceUsd = positiveNumberOrNull(entry.usdPrice);
        if (priceUsd === null) continue;
        const change24hPct = finiteNumberOrNull(entry.priceChange24h);
        out.set(mint, { priceUsd, change24hPct });
      }
    });
    if (useCache && out.size > 0) {
      if (jupiterLivePriceCache.size >= 120) {
        const oldestKey = jupiterLivePriceCache.keys().next().value;
        if (oldestKey !== undefined) jupiterLivePriceCache.delete(oldestKey);
      }
      jupiterLivePriceCache.set(fingerprint, {
        fetchedAt: options.nowMs ?? Date.now(),
        ticks: new Map(out),
      });
    }
    return out;
  })()
    .catch(() => new Map<string, JupiterLivePriceTick>())
    .finally(() => {
      if (useCache && jupiterLivePriceInFlight.get(fingerprint) === promise) {
        jupiterLivePriceInFlight.delete(fingerprint);
      }
    });

  if (useCache) {
    jupiterLivePriceInFlight.set(fingerprint, promise);
  }

  return new Map(await promise);
}

function downsampleCloses(
  closes: readonly number[],
  maxPoints = JUPITER_SPARKLINE_POINTS,
): readonly number[] | null {
  if (closes.length < 2) return null;
  if (closes.length <= maxPoints) return closes;
  const sampled: number[] = [];
  const lastIdx = closes.length - 1;
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.round((i * lastIdx) / (maxPoints - 1));
    const v = closes[idx];
    if (v !== undefined) sampled.push(v);
  }
  return sampled.length >= 2 ? sampled : null;
}

/**
 * Fetches real 7-day hourly on-chain Solana price closes from Jupiter Datapi
 * (`datapi.jup.ag/v2/charts/:mint`) for a single mint, cached in-memory for 15 min.
 * Fails closed silently to null when unavailable or fewer than 2 valid closes.
 */
export async function fetchJupiterSparkline(
  mint: string,
  options: {
    fetchImpl?: typeof fetch;
    nowMs?: number;
    timeoutMs?: number;
    bypassCache?: boolean;
  } = {},
): Promise<readonly number[] | null> {
  if (!isValidSolanaMint(mint)) return null;
  const now = options.nowMs ?? Date.now();
  const useCache = !options.bypassCache && options.fetchImpl === undefined;

  if (useCache) {
    const cached = jupiterSparklineCache.get(mint);
    if (
      cached &&
      now - cached.fetchedAt >= 0 &&
      now - cached.fetchedAt < JUPITER_SPARKLINE_CACHE_TTL_MS
    ) {
      return cached.points;
    }
  }

  const queryTo = useCache ? Math.floor(now / 300_000) * 300_000 : Math.trunc(now);
  const url = `${JUPITER_DATAPI_CHARTS_BASE_URL}/${encodeURIComponent(mint)}?interval=1_HOUR&to=${queryTo}&candles=168&type=price`;
  const payload = await fetchJsonWithTimeout(url, {
    headers: { accept: "application/json" },
    timeoutMs: options.timeoutMs ?? JUPITER_SPARKLINE_TIMEOUT_MS,
    fetchImpl: options.fetchImpl,
    edgeCacheTtlSeconds: 600,
  });

  let points: readonly number[] | null = null;
  if (isRecord(payload) && Array.isArray(payload.candles)) {
    const closes: number[] = [];
    for (const item of payload.candles) {
      if (!isRecord(item)) continue;
      const close = positiveNumberOrNull(item.close);
      if (close !== null) closes.push(close);
    }
    points = downsampleCloses(closes);
  }

  if (useCache) {
    if (jupiterSparklineCache.size >= JUPITER_SPARKLINE_MAX_CACHE) {
      const oldestKey = jupiterSparklineCache.keys().next().value;
      if (oldestKey !== undefined) jupiterSparklineCache.delete(oldestKey);
    }
    jupiterSparklineCache.set(mint, { fetchedAt: now, points });
  }

  return points;
}

/**
 * Fetches real 1-month (4H candles, 180 pts) or 1-year (1D candles, 365 pts)
 * on-chain Solana price closes from Jupiter Datapi (`datapi.jup.ag/v2/charts/:mint`).
 * Downsamples to <= 168 points and caches in-memory for 15 min. Fails closed to null.
 */
export async function fetchJupiterChartSeries(
  mint: string,
  range: "1m" | "1y",
  options: {
    fetchImpl?: typeof fetch;
    nowMs?: number;
    timeoutMs?: number;
    bypassCache?: boolean;
  } = {},
): Promise<readonly number[] | null> {
  if (!isValidSolanaMint(mint)) return null;
  const now = options.nowMs ?? Date.now();
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const cacheKey = `${mint}:${range}`;

  if (useCache) {
    const cached = jupiterSparklineCache.get(cacheKey);
    if (
      cached &&
      now - cached.fetchedAt >= 0 &&
      now - cached.fetchedAt < JUPITER_SPARKLINE_CACHE_TTL_MS
    ) {
      return cached.points;
    }
  }

  const interval = range === "1m" ? "4_HOUR" : "1_DAY";
  const candles = range === "1m" ? 180 : 365;
  const queryTo = useCache ? Math.floor(now / 300_000) * 300_000 : Math.trunc(now);
  const url = `${JUPITER_DATAPI_CHARTS_BASE_URL}/${encodeURIComponent(mint)}?interval=${interval}&to=${queryTo}&candles=${candles}&type=price`;
  const payload = await fetchJsonWithTimeout(url, {
    headers: { accept: "application/json" },
    timeoutMs: options.timeoutMs ?? 3_000,
    fetchImpl: options.fetchImpl,
    edgeCacheTtlSeconds: 600,
  });

  let points: readonly number[] | null = null;
  if (isRecord(payload) && Array.isArray(payload.candles)) {
    const closes: number[] = [];
    for (const item of payload.candles) {
      if (!isRecord(item)) continue;
      const close = positiveNumberOrNull(item.close);
      if (close !== null) closes.push(close);
    }
    points = downsampleCloses(closes);
  }

  if (useCache) {
    if (jupiterSparklineCache.size >= JUPITER_SPARKLINE_MAX_CACHE) {
      const oldestKey = jupiterSparklineCache.keys().next().value;
      if (oldestKey !== undefined) jupiterSparklineCache.delete(oldestKey);
    }
    jupiterSparklineCache.set(cacheKey, { fetchedAt: now, points });
  }

  return points;
}

/**
 * Fetches real price closes + per-candle USD volume + directional bar sign
 * from Jupiter Datapi (`datapi.jup.ag/v2/charts/:mint`).
 * Consolidates cleanly to <= 168 buckets (summing real volume per bucket).
 * Cached in-memory for 15 min; fails closed to null on error or < 2 closes.
 */
export async function fetchJupiterChartWithVolume(
  mint: string,
  range: "7d" | "1m" | "1y",
  options: {
    fetchImpl?: typeof fetch;
    nowMs?: number;
    timeoutMs?: number;
    bypassCache?: boolean;
  } = {},
): Promise<JupiterChartSeries | null> {
  if (!isValidSolanaMint(mint)) return null;
  const now = options.nowMs ?? Date.now();
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const cacheKey = `${mint}:vol:${range}`;

  if (useCache) {
    const cached = jupiterChartSeriesCache.get(cacheKey);
    if (
      cached &&
      now - cached.fetchedAt >= 0 &&
      now - cached.fetchedAt < JUPITER_SPARKLINE_CACHE_TTL_MS
    ) {
      return cached.series;
    }
  }

  const interval = range === "7d" ? "1_HOUR" : range === "1m" ? "4_HOUR" : "1_DAY";
  const candles = range === "7d" ? 168 : range === "1m" ? 180 : 365;
  const queryTo = useCache ? Math.floor(now / 300_000) * 300_000 : Math.trunc(now);
  const url = `${JUPITER_DATAPI_CHARTS_BASE_URL}/${encodeURIComponent(mint)}?interval=${interval}&to=${queryTo}&candles=${candles}&type=price`;
  const payload = await fetchJsonWithTimeout(url, {
    headers: { accept: "application/json" },
    timeoutMs: options.timeoutMs ?? (range === "7d" ? JUPITER_SPARKLINE_TIMEOUT_MS : 3_000),
    fetchImpl: options.fetchImpl,
    edgeCacheTtlSeconds: 600,
  });

  let series: JupiterChartSeries | null = null;
  if (isRecord(payload) && Array.isArray(payload.candles)) {
    const valid: Array<{ open: number | null; close: number; volume: number }> = [];
    for (const item of payload.candles) {
      if (!isRecord(item)) continue;
      const close = positiveNumberOrNull(item.close);
      if (close === null) continue;
      const open = positiveNumberOrNull(item.open);
      const volume = nonNegativeNumberOrNull(item.volume) ?? 0;
      valid.push({ open, close, volume });
    }

    if (valid.length >= 2) {
      const closes: number[] = [];
      const volumes: number[] = [];
      const dirs: (-1 | 0 | 1)[] = [];
      let hasPositiveVol = false;

      if (valid.length <= JUPITER_SPARKLINE_POINTS) {
        let prevClose: number | null = null;
        for (const c of valid) {
          closes.push(c.close);
          volumes.push(c.volume);
          if (c.volume > 0) hasPositiveVol = true;
          const ref = c.open ?? prevClose;
          const dir: -1 | 0 | 1 =
            ref === null ? 0 : c.close > ref ? 1 : c.close < ref ? -1 : 0;
          dirs.push(dir);
          prevClose = c.close;
        }
      } else {
        const bucketCount = JUPITER_SPARKLINE_POINTS;
        const n = valid.length;
        let prevClose: number | null = null;
        for (let b = 0; b < bucketCount; b += 1) {
          const start = Math.floor((b * n) / bucketCount);
          const end = Math.max(start + 1, Math.floor(((b + 1) * n) / bucketCount));
          let volSum = 0;
          for (let j = start; j < end && j < n; j += 1) {
            volSum += valid[j]!.volume;
          }
          const first = valid[start]!;
          const last = valid[Math.min(end - 1, n - 1)]!;
          closes.push(last.close);
          volumes.push(volSum);
          if (volSum > 0) hasPositiveVol = true;
          const ref = first.open ?? prevClose;
          const dir: -1 | 0 | 1 =
            ref === null ? 0 : last.close > ref ? 1 : last.close < ref ? -1 : 0;
          dirs.push(dir);
          prevClose = last.close;
        }
      }

      series = {
        closes,
        volumes: hasPositiveVol ? volumes : null,
        dirs: hasPositiveVol ? dirs : null,
      };
    }
  }

  if (useCache) {
    if (jupiterChartSeriesCache.size >= JUPITER_CHART_SERIES_MAX_CACHE) {
      const oldestKey = jupiterChartSeriesCache.keys().next().value;
      if (oldestKey !== undefined) jupiterChartSeriesCache.delete(oldestKey);
    }
    jupiterChartSeriesCache.set(cacheKey, { fetchedAt: now, series });
  }

  return series;
}

/**
 * Concurrency-bounded batch fetch of real 7D Jupiter Datapi sparklines for
 * top active tokens that lack CoinGecko sparklines.
 */
export async function fetchJupiterSparklinesByMints(
  mints: readonly string[],
  options: {
    fetchImpl?: typeof fetch;
    nowMs?: number;
    maxMints?: number;
    concurrency?: number;
    bypassCache?: boolean;
  } = {},
): Promise<Map<string, readonly number[]>> {
  const result = new Map<string, readonly number[]>();
  const limited = mints
    .filter((m) => isValidSolanaMint(m))
    .slice(0, options.maxMints ?? 40);
  if (limited.length === 0) return result;

  await runWithConcurrency(
    limited,
    options.concurrency ?? 6,
    async (mint) => {
      const pts = await fetchJupiterSparkline(mint, {
        fetchImpl: options.fetchImpl,
        nowMs: options.nowMs,
        bypassCache: options.bypassCache,
      });
      if (pts && pts.length >= 2) {
        result.set(mint, pts);
      }
    },
  );

  return result;
}
