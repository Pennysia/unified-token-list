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

const JUPITER_SPARKLINE_CACHE_TTL_MS = 15 * 60 * 1000;
const JUPITER_SPARKLINE_MAX_CACHE = 400;
const JUPITER_SPARKLINE_TIMEOUT_MS = 3_500;
const JUPITER_SPARKLINE_POINTS = 168;
const JUPITER_VERIFIED_TIMEOUT_MS = 8_000;
const JUPITER_VERIFIED_FRESH_TTL_MS = 3 * 60 * 1000;
const JUPITER_VERIFIED_STALE_TTL_MS = 15 * 60 * 1000;

interface SparklineCacheEntry {
  fetchedAt: number;
  points: readonly number[] | null;
}

interface VerifiedCacheEntry {
  endpoint: string;
  fetchedAt: number;
  records: Map<string, JupiterTokenRecord>;
}

const jupiterSparklineCache = new Map<string, SparklineCacheEntry>();
let jupiterVerifiedCache: VerifiedCacheEntry | null = null;

export function clearJupiterSparklineCache(): void {
  jupiterSparklineCache.clear();
}

export function clearJupiterVerifiedCache(): void {
  jupiterVerifiedCache = null;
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
  sellVolume24hUsd?: number | null;
  numSells24h?: number | null;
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
    sellVolume24hUsd: sellVol,
    numSells24h: sells24h,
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
    }),
    lstEndpoint
      ? fetchJsonWithTimeout(lstEndpoint, {
          headers,
          timeoutMs,
          fetchImpl: options.fetchImpl,
        })
      : Promise.resolve(null),
    stocksEndpoint
      ? fetchJsonWithTimeout(stocksEndpoint, {
          headers,
          timeoutMs,
          fetchImpl: options.fetchImpl,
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
  const validMints = mints.filter((m) => isValidSolanaMint(m));
  if (validMints.length === 0) return result;

  const apiKey = options.apiKey?.trim();
  const baseUrl = apiKey ? JUPITER_PRO_SEARCH_URL : JUPITER_LITE_SEARCH_URL;
  const headers: Record<string, string> = {};
  if (apiKey) headers["x-api-key"] = apiKey;

  const BATCH = 100;
  for (let i = 0; i < validMints.length; i += BATCH) {
    const chunk = validMints.slice(i, i + BATCH);
    const url = `${baseUrl}?query=${encodeURIComponent(chunk.join(","))}`;
    const payload = await fetchJsonWithTimeout(url, {
      headers,
      timeoutMs: options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS,
      fetchImpl: options.fetchImpl,
    });
    if (!Array.isArray(payload)) continue;
    for (const item of payload) {
      const rec = parseJupiterRecord(item, true);
      if (rec) {
        if (!rec.tags.includes("verified") && !rec.tags.includes("lst")) {
          rec.enrichmentOnly = true;
        }
        result.set(rec.mint, rec);
      }
    }
  }

  return result;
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

  const url = `${JUPITER_DATAPI_CHARTS_BASE_URL}/${encodeURIComponent(mint)}?interval=1_HOUR&to=${Math.trunc(now)}&candles=168&type=price`;
  const payload = await fetchJsonWithTimeout(url, {
    headers: { accept: "application/json" },
    timeoutMs: options.timeoutMs ?? JUPITER_SPARKLINE_TIMEOUT_MS,
    fetchImpl: options.fetchImpl,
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
  const url = `${JUPITER_DATAPI_CHARTS_BASE_URL}/${encodeURIComponent(mint)}?interval=${interval}&to=${Math.trunc(now)}&candles=${candles}&type=price`;
  const payload = await fetchJsonWithTimeout(url, {
    headers: { accept: "application/json" },
    timeoutMs: options.timeoutMs ?? 3_000,
    fetchImpl: options.fetchImpl,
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
