import {
  isSafeHttpsUrl,
  isSafeWebsiteUrl,
  isValidCoingeckoId,
  isValidSolanaMint,
  normalizeOfficialDiscordUrl,
  normalizeOfficialGithubUrl,
  normalizeOfficialTelegramUrl,
  normalizeOfficialTwitterUrl,
  SOL_NATIVE_MINT,
  type TokenProfileDetails,
} from "../types.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  fetchJsonWithTimeout,
  finiteNumberOrNull,
  isRecord,
  positiveIntOrNull,
  positiveNumberOrNull,
  runWithConcurrency,
  trimmedStringOrNull,
} from "./fetch-utils.js";

export const COINGECKO_PRO_BASE_URL = "https://pro-api.coingecko.com/api/v3";
export const COINGECKO_PUBLIC_BASE_URL = "https://api.coingecko.com/api/v3";

/**
 * COMPLIANCE: CoinGecko market data MUST ONLY live in short-lived in-memory
 * cache (<= 5 min fresh TTL, hard ceiling <= 15 min) and MUST NEVER be written
 * to Cloudflare KV or disk.
 */
export const COINGECKO_CACHE_TTL_MS = 5 * 60 * 1000;
export const MAX_COINGECKO_CACHE_TTL_MS = 15 * 60 * 1000;
export const COINGECKO_COIN_LIST_TTL_MS = 6 * 60 * 60 * 1000;

export const COINGECKO_SPARKLINE_POINTS = 168;
export const COINGECKO_PROFILE_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHED_PROFILES = 200;
const PROFILE_TIMEOUT_MS = 4_500;

export interface CoinGeckoMarketRecord {
  coingeckoId: string;
  mint: string | null;
  symbol: string;
  name: string;
  logoUrl: string | null;
  priceUsd: number | null;
  change1hPct: number | null;
  change24hPct: number | null;
  change7dPct: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  marketCapRank: number | null;
  volume24hUsd: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  maxSupply: number | null;
  sparkline7d: readonly number[] | null;
}

export interface CoinGeckoSourceData {
  byMint: Map<string, CoinGeckoMarketRecord>;
  byId: Map<string, CoinGeckoMarketRecord>;
  /** In-memory Solana platform mint -> coingeckoId map from /coins/list?include_platform=true */
  mintToId?: Map<string, string>;
  /** In-memory coingeckoId -> Solana platform mint map */
  idToMint?: Map<string, string>;
  /** Stage-2 IDs already attempted in this cache cycle (prevents re-querying misses every 3m). */
  attemptedIds?: Set<string>;
}

export interface FetchCoinGeckoOptions {
  apiKey?: string;
  plan?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  nowMs?: number;
  bypassCache?: boolean;
  /** Optional D1-loaded reference identifier map (`mint <-> coingeckoId`, zero market data). */
  preloadedIdMap?: {
    idToMint: Map<string, string>;
    mintToId: Map<string, string>;
  };
}

interface CoinGeckoCacheEntry {
  fingerprint: string;
  fetchedAt: number;
  data: CoinGeckoSourceData;
}

interface CoinListCacheEntry {
  fingerprint: string;
  fetchedAt: number;
  idToMint: Map<string, string>;
  mintToId: Map<string, string>;
}

let inMemoryCoinGeckoCache: CoinGeckoCacheEntry | null = null;
let inMemoryCoinListCache: CoinListCacheEntry | null = null;
let inFlightCoinGeckoFetch: Promise<CoinGeckoSourceData> | null = null;
let inFlightFingerprint: string | null = null;

interface ProfileCacheEntry {
  fetchedAt: number;
  profile: TokenProfileDetails | null;
}

const inMemoryProfileCache = new Map<string, ProfileCacheEntry>();
const inFlightProfileFetches = new Map<string, Promise<TokenProfileDetails | null>>();

export interface CoinGeckoVolumeSeries {
  readonly volumes: readonly number[];
  readonly dirs: readonly (-1 | 0 | 1)[];
  readonly rollingSubDay: boolean;
}

interface MarketVolumeCacheEntry {
  fetchedAt: number;
  series: CoinGeckoVolumeSeries | null;
}

const inMemoryMarketVolumeCache = new Map<string, MarketVolumeCacheEntry>();
const inFlightMarketVolumeFetches = new Map<string, Promise<CoinGeckoVolumeSeries | null>>();

export function clearCoinGeckoCache(): void {
  inMemoryCoinGeckoCache = null;
  inMemoryCoinListCache = null;
  inFlightCoinGeckoFetch = null;
  inFlightFingerprint = null;
  inMemoryProfileCache.clear();
  inFlightProfileFetches.clear();
  inMemoryMarketVolumeCache.clear();
  inFlightMarketVolumeFetches.clear();
}

function stripHtmlToPlainText(raw: string): string | null {
  const cleaned = raw
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replace(/\r?\n\s*\r?\n/g, "\n\n")
    .replace(/[ \t]+/g, " ")
    .trim();
  if (cleaned.length === 0) return null;
  return cleaned.length > 2_000 ? `${cleaned.slice(0, 1_997)}...` : cleaned;
}

/**
 * Fetches rich project description & official links for a viewed token detail page.
 * Strictly cached in-memory only (<= 10 min TTL) — NEVER written to KV or disk.
 * Fails closed silently to null on error or HTTP 429.
 */
export async function fetchCoinGeckoTokenProfile(
  coingeckoId: string | null | undefined,
  options: FetchCoinGeckoOptions = {},
): Promise<TokenProfileDetails | null> {
  if (!coingeckoId || !isValidCoingeckoId(coingeckoId)) return null;

  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const now = options.nowMs ?? Date.now();

  if (useCache) {
    const cached = inMemoryProfileCache.get(coingeckoId);
    if (
      cached &&
      now - cached.fetchedAt >= 0 &&
      now - cached.fetchedAt < COINGECKO_PROFILE_CACHE_TTL_MS
    ) {
      return cached.profile;
    }
    const pending = inFlightProfileFetches.get(coingeckoId);
    if (pending) {
      return pending;
    }
  }

  const runFetch = async (): Promise<TokenProfileDetails | null> => {
    const { baseUrl, headers } = resolveCoinGeckoEndpoint(
      options.apiKey,
      options.plan,
    );
    const url = `${baseUrl}/coins/${encodeURIComponent(coingeckoId)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`;

    const payload = await fetchJsonWithTimeout(url, {
      headers,
      timeoutMs: options.timeoutMs ?? PROFILE_TIMEOUT_MS,
      fetchImpl: options.fetchImpl,
    });

    if (!isRecord(payload)) return null;

    const rawDesc =
      isRecord(payload.description) && typeof payload.description.en === "string"
        ? payload.description.en
        : "";
    const description = stripHtmlToPlainText(rawDesc);

    const links = isRecord(payload.links) ? payload.links : null;
    let website: string | null = null;
    if (links && Array.isArray(links.homepage)) {
      for (const h of links.homepage) {
        if (isSafeWebsiteUrl(h)) {
          website = h;
          break;
        }
      }
    }

    const rawTwitter =
      links && typeof links.twitter_screen_name === "string"
        ? links.twitter_screen_name
        : null;
    const twitter = normalizeOfficialTwitterUrl(rawTwitter);

    const rawTelegram =
      links && typeof links.telegram_channel_identifier === "string"
        ? links.telegram_channel_identifier
        : null;
    const telegram = normalizeOfficialTelegramUrl(rawTelegram);

    let discord: string | null = null;
    if (links && Array.isArray(links.chat_url)) {
      for (const entry of links.chat_url) {
        const normalized = normalizeOfficialDiscordUrl(entry);
        if (normalized) {
          discord = normalized;
          break;
        }
      }
    }

    let github: string | null = null;
    const githubList =
      links && isRecord(links.repos_url) && Array.isArray(links.repos_url.github)
        ? links.repos_url.github
        : null;
    if (githubList) {
      for (const entry of githubList) {
        const normalized = normalizeOfficialGithubUrl(entry);
        if (normalized) {
          github = normalized;
          break;
        }
      }
    }

    const profile: TokenProfileDetails = {
      description,
      website,
      twitter,
      telegram,
      discord,
      github,
    };

    if (useCache) {
      for (const [key, entry] of inMemoryProfileCache) {
        if (
          now - entry.fetchedAt < 0 ||
          now - entry.fetchedAt >= COINGECKO_PROFILE_CACHE_TTL_MS
        ) {
          inMemoryProfileCache.delete(key);
        }
      }
      if (inMemoryProfileCache.size >= MAX_CACHED_PROFILES) {
        const oldestKey = inMemoryProfileCache.keys().next().value;
        if (oldestKey !== undefined) inMemoryProfileCache.delete(oldestKey);
      }
      inMemoryProfileCache.set(coingeckoId, { fetchedAt: now, profile });
    }

    return profile;
  };

  if (!useCache) {
    return runFetch();
  }

  const promise = runFetch().finally(() => {
    if (inFlightProfileFetches.get(coingeckoId) === promise) {
      inFlightProfileFetches.delete(coingeckoId);
    }
  });
  inFlightProfileFetches.set(coingeckoId, promise);
  return promise;
}

/**
 * Fetches real CoinGecko `total_volumes` + directional price signs for a token
 * detail chart fallback when Jupiter Datapi candles lack volume.
 * Strictly cached in-memory only (<= 10 min TTL) — NEVER written to D1, KV, or disk.
 * Fails closed silently to null on error or HTTP 429.
 */
export async function fetchCoinGeckoMarketChartVolume(
  coingeckoId: string | null | undefined,
  days: 7 | 30 | 365 = 7,
  options: FetchCoinGeckoOptions = {},
): Promise<CoinGeckoVolumeSeries | null> {
  if (!coingeckoId || !isValidCoingeckoId(coingeckoId)) return null;

  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const now = options.nowMs ?? Date.now();
  const cacheKey = `${coingeckoId}:${days}`;

  if (useCache) {
    const cached = inMemoryMarketVolumeCache.get(cacheKey);
    if (
      cached &&
      now - cached.fetchedAt >= 0 &&
      now - cached.fetchedAt < COINGECKO_PROFILE_CACHE_TTL_MS
    ) {
      return cached.series;
    }
    const pending = inFlightMarketVolumeFetches.get(cacheKey);
    if (pending) return pending;
  }

  const runFetch = async (): Promise<CoinGeckoVolumeSeries | null> => {
    const { baseUrl, headers } = resolveCoinGeckoEndpoint(
      options.apiKey,
      options.plan,
    );
    const url = `${baseUrl}/coins/${encodeURIComponent(coingeckoId)}/market_chart?vs_currency=usd&days=${days}`;
    const payload = await fetchJsonWithTimeout(url, {
      headers,
      timeoutMs: options.timeoutMs ?? 4_000,
      fetchImpl: options.fetchImpl,
    });

    if (!isRecord(payload) || !Array.isArray(payload.total_volumes)) return null;

    const rawVols: Array<[number, number]> = [];
    for (const entry of payload.total_volumes) {
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const ts = entry[0];
      const vol = entry[1];
      if (
        typeof ts === "number" &&
        Number.isFinite(ts) &&
        typeof vol === "number" &&
        Number.isFinite(vol) &&
        vol > 0
      ) {
        rawVols.push([ts, vol]);
      }
    }
    if (rawVols.length < 2) return null;

    const rawPrices: Array<[number, number]> = [];
    if (Array.isArray(payload.prices)) {
      for (const entry of payload.prices) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const ts = entry[0];
        const pr = entry[1];
        if (
          typeof ts === "number" &&
          Number.isFinite(ts) &&
          typeof pr === "number" &&
          Number.isFinite(pr) &&
          pr > 0
        ) {
          rawPrices.push([ts, pr]);
        }
      }
    }

    const tStart = rawVols[0]![0];
    const tEnd = rawVols[rawVols.length - 1]![0];
    const tSpan = tEnd - tStart;
    if (!(tSpan > 0)) return null;

    const rollingSubDay = days < 90;
    const targetBuckets = Math.min(COINGECKO_SPARKLINE_POINTS, rawVols.length);
    const step = tSpan / targetBuckets;
    const volSums = new Float64Array(targetBuckets);
    const volCounts = new Uint32Array(targetBuckets);
    for (const [ts, v] of rawVols) {
      const idx = Math.min(targetBuckets - 1, Math.max(0, Math.floor((ts - tStart) / step)));
      volSums[idx] = (volSums[idx] ?? 0) + v;
      volCounts[idx] = (volCounts[idx] ?? 0) + 1;
    }

    const priceLast = new Float64Array(targetBuckets);
    const priceHas = new Uint8Array(targetBuckets);
    for (const [ts, p] of rawPrices) {
      const idx = Math.min(targetBuckets - 1, Math.max(0, Math.floor((ts - tStart) / step)));
      priceLast[idx] = p;
      priceHas[idx] = 1;
    }

    const volumes: number[] = [];
    const dirs: (-1 | 0 | 1)[] = [];
    let prevPrice: number | null = null;
    for (let i = 0; i < targetBuckets; i += 1) {
      const cnt = volCounts[i] ?? 0;
      const sum = volSums[i] ?? 0;
      const v = cnt > 0 ? (rollingSubDay ? sum / cnt : sum) : 0;
      volumes.push(v);
      const curPrice = priceHas[i] ? priceLast[i]! : null;
      const dir: -1 | 0 | 1 =
        curPrice === null || prevPrice === null
          ? 0
          : curPrice > prevPrice
            ? 1
            : curPrice < prevPrice
              ? -1
              : 0;
      dirs.push(dir);
      if (curPrice !== null) prevPrice = curPrice;
    }

    const positiveCount = volumes.filter((v) => v > 0).length;
    if (positiveCount < 2) return null;

    const series: CoinGeckoVolumeSeries = { volumes, dirs, rollingSubDay };

    if (useCache) {
      for (const [key, entry] of inMemoryMarketVolumeCache) {
        if (
          now - entry.fetchedAt < 0 ||
          now - entry.fetchedAt >= COINGECKO_PROFILE_CACHE_TTL_MS
        ) {
          inMemoryMarketVolumeCache.delete(key);
        }
      }
      if (inMemoryMarketVolumeCache.size >= MAX_CACHED_PROFILES) {
        const oldestKey = inMemoryMarketVolumeCache.keys().next().value;
        if (oldestKey !== undefined) inMemoryMarketVolumeCache.delete(oldestKey);
      }
      inMemoryMarketVolumeCache.set(cacheKey, { fetchedAt: now, series });
    }

    return series;
  };

  if (!useCache) return runFetch();

  const promise = runFetch().finally(() => {
    if (inFlightMarketVolumeFetches.get(cacheKey) === promise) {
      inFlightMarketVolumeFetches.delete(cacheKey);
    }
  });
  inFlightMarketVolumeFetches.set(cacheKey, promise);
  return promise;
}

export function resolveCoinGeckoEndpoint(
  apiKey?: string,
  plan?: string,
): { baseUrl: string; headers: Record<string, string>; mode: "pro" | "demo" | "public" } {
  const key = apiKey?.trim();
  const normalizedPlan = plan?.trim().toLowerCase();

  if (key && normalizedPlan !== "demo") {
    return {
      baseUrl: COINGECKO_PRO_BASE_URL,
      headers: { "x-cg-pro-api-key": key },
      mode: "pro",
    };
  }

  if (key) {
    return {
      baseUrl: COINGECKO_PUBLIC_BASE_URL,
      headers: { "x-cg-demo-api-key": key },
      mode: "demo",
    };
  }

  return {
    baseUrl: COINGECKO_PUBLIC_BASE_URL,
    headers: {},
    mode: "public",
  };
}

function emptyCoinGeckoData(): CoinGeckoSourceData {
  return {
    byMint: new Map(),
    byId: new Map(),
    mintToId: new Map(),
    idToMint: new Map(),
    attemptedIds: new Set(),
  };
}

function parseCoinGeckoMarketItem(
  item: unknown,
  idToMint: ReadonlyMap<string, string>,
): CoinGeckoMarketRecord | null {
  if (!isRecord(item)) return null;
  if (!isValidCoingeckoId(item.id)) return null;

  const rawSymbol = trimmedStringOrNull(item.symbol, 32);
  const name = trimmedStringOrNull(item.name, 120);
  if (!rawSymbol || !name) return null;

  const mint = idToMint.get(item.id) ?? null;

  return {
    coingeckoId: item.id,
    mint,
    symbol: rawSymbol.toUpperCase(),
    name,
    logoUrl: isSafeHttpsUrl(item.image) ? item.image : null,
    priceUsd: positiveNumberOrNull(item.current_price),
    change1hPct: finiteNumberOrNull(
      item.price_change_percentage_1h_in_currency,
    ),
    change24hPct:
      finiteNumberOrNull(item.price_change_percentage_24h_in_currency) ??
      finiteNumberOrNull(item.price_change_percentage_24h),
    change7dPct: finiteNumberOrNull(
      item.price_change_percentage_7d_in_currency,
    ),
    marketCapUsd: positiveNumberOrNull(item.market_cap),
    fdvUsd: positiveNumberOrNull(item.fully_diluted_valuation),
    marketCapRank: positiveIntOrNull(item.market_cap_rank),
    volume24hUsd: positiveNumberOrNull(item.total_volume),
    circulatingSupply: positiveNumberOrNull(item.circulating_supply),
    totalSupply: positiveNumberOrNull(item.total_supply),
    maxSupply: positiveNumberOrNull(item.max_supply),
    sparkline7d: compactSparkline7d(item.sparkline_in_7d),
  };
}

/**
 * Preserves up to 168 real hourly observations from CoinGecko's
 * `sparkline_in_7d.price` series (so 1D slicing keeps all 25 exact hourly points).
 * Fails closed to null when missing, empty, or fewer than 2 valid positive points.
 * NEVER synthesizes sparkline data.
 */
export function compactSparkline7d(
  rawSparkline: unknown,
  maxPoints: number = COINGECKO_SPARKLINE_POINTS,
): readonly number[] | null {
  if (!isRecord(rawSparkline) || !Array.isArray(rawSparkline.price)) {
    return null;
  }

  const valid: number[] = [];
  for (const pt of rawSparkline.price) {
    if (typeof pt === "number" && Number.isFinite(pt) && pt > 0) {
      valid.push(pt);
    }
  }

  if (valid.length < 2) {
    return null;
  }

  if (valid.length <= maxPoints) {
    return valid;
  }

  const targetCount = Math.max(2, Math.trunc(maxPoints));
  const sampled: number[] = [];
  const lastIdx = valid.length - 1;
  for (let i = 0; i < targetCount; i += 1) {
    const idx = Math.round((i * lastIdx) / (targetCount - 1));
    const val = valid[idx];
    if (val !== undefined) {
      sampled.push(val);
    }
  }
  return sampled.length >= 2 ? sampled : null;
}

async function fetchCoinGeckoUncached(
  options: FetchCoinGeckoOptions,
  fingerprint: string,
  useCache: boolean,
): Promise<CoinGeckoSourceData> {
  const { baseUrl, headers } = resolveCoinGeckoEndpoint(
    options.apiKey,
    options.plan,
  );
  const timeoutMs = options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl;
  const now = options.nowMs ?? Date.now();

  const hasPreloadedMap =
    options.preloadedIdMap !== undefined &&
    options.preloadedIdMap.mintToId.size > 0 &&
    options.preloadedIdMap.idToMint.size > 0;
  const cachedListValid =
    hasPreloadedMap ||
    (useCache &&
      inMemoryCoinListCache &&
      inMemoryCoinListCache.fingerprint === fingerprint &&
      now - inMemoryCoinListCache.fetchedAt >= 0 &&
      now - inMemoryCoinListCache.fetchedAt < COINGECKO_COIN_LIST_TTL_MS);

  const listUrl = `${baseUrl}/coins/list?include_platform=true`;
  const marketPage1Url = `${baseUrl}/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=1h,24h,7d`;
  const marketPage2Url = `${baseUrl}/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=2&sparkline=true&price_change_percentage=1h,24h,7d`;
  const marketPage3Url = `${baseUrl}/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=3&sparkline=true&price_change_percentage=1h,24h,7d`;
  const marketPage4Url = `${baseUrl}/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=4&sparkline=true&price_change_percentage=1h,24h,7d`;

  const [listPayload, page1Payload, page2Payload, page3Payload, page4Payload] =
    await Promise.all([
      cachedListValid
        ? Promise.resolve(null)
        : fetchJsonWithTimeout(listUrl, { headers, timeoutMs, fetchImpl }),
      fetchJsonWithTimeout(marketPage1Url, { headers, timeoutMs, fetchImpl }),
      fetchJsonWithTimeout(marketPage2Url, { headers, timeoutMs, fetchImpl }),
      fetchJsonWithTimeout(marketPage3Url, { headers, timeoutMs, fetchImpl }),
      fetchJsonWithTimeout(marketPage4Url, { headers, timeoutMs, fetchImpl }),
    ]);

  // Extract coingeckoId <-> Solana mint mapping from D1 preloaded IDs, warm 6h cache, or /coins/list.
  let idToMint: Map<string, string>;
  let mintToId: Map<string, string>;

  if (hasPreloadedMap && options.preloadedIdMap) {
    idToMint = new Map(options.preloadedIdMap.idToMint);
    mintToId = new Map(options.preloadedIdMap.mintToId);
    idToMint.set("solana", SOL_NATIVE_MINT);
    mintToId.set(SOL_NATIVE_MINT, "solana");
  } else if (cachedListValid && inMemoryCoinListCache) {
    idToMint = inMemoryCoinListCache.idToMint;
    mintToId = inMemoryCoinListCache.mintToId;
  } else {
    idToMint = new Map<string, string>();
    mintToId = new Map<string, string>();
    idToMint.set("solana", SOL_NATIVE_MINT);
    mintToId.set(SOL_NATIVE_MINT, "solana");

    if (Array.isArray(listPayload)) {
      for (const item of listPayload) {
        if (!isRecord(item)) continue;
        if (!isValidCoingeckoId(item.id)) continue;
        if (!isRecord(item.platforms)) continue;
        const solAddress = item.platforms.solana;
        if (typeof solAddress === "string") {
          const cleaned = solAddress.trim();
          if (isValidSolanaMint(cleaned)) {
            idToMint.set(item.id, cleaned);
            if (!mintToId.has(cleaned)) {
              mintToId.set(cleaned, item.id);
            }
          }
        }
      }
      if (useCache && listPayload.length > 0) {
        inMemoryCoinListCache = {
          fingerprint,
          fetchedAt: now,
          idToMint,
          mintToId,
        };
      }
    }
  }

  const byMint = new Map<string, CoinGeckoMarketRecord>();
  const byId = new Map<string, CoinGeckoMarketRecord>();

  const marketItems: unknown[] = [
    ...(Array.isArray(page1Payload) ? page1Payload : []),
    ...(Array.isArray(page2Payload) ? page2Payload : []),
    ...(Array.isArray(page3Payload) ? page3Payload : []),
    ...(Array.isArray(page4Payload) ? page4Payload : []),
  ];

  for (const item of marketItems) {
    const record = parseCoinGeckoMarketItem(item, idToMint);
    if (!record) continue;

    if (!byId.has(record.coingeckoId)) {
      byId.set(record.coingeckoId, record);
    }
    if (record.mint && !byMint.has(record.mint)) {
      byMint.set(record.mint, record);
    }
  }

  return { byMint, byId, mintToId, idToMint, attemptedIds: new Set() };
}

const CG_IDS_BATCH_SIZE = 250;
const CG_PRO_MAX_EXTRA_BATCHES = 6; // up to 1,500 additional IDs (WBTC, ETH, dSOL, xStocks, Ondo, Backpack, etc.)
const CG_PUBLIC_MAX_EXTRA_BATCHES = 2; // up to 500 additional IDs on demo/public tier

/**
 * Stage-2 in-memory enrichment: fetches live CoinGecko market stats & 84-point 7D
 * sparklines for curated/verified tokens that have a known CoinGecko ID outside
 * `category=solana-ecosystem` (e.g., WBTC, ETH, dSOL, WYLDS, WM, xStocks, Backpack, Ondo).
 * Strictly cached in-memory only (<= 5 min TTL) — never persisted to KV or disk.
 */
export async function enrichCoinGeckoMarketsByIds(
  baseData: CoinGeckoSourceData,
  prioritizedIds: readonly string[],
  options: FetchCoinGeckoOptions = {},
): Promise<CoinGeckoSourceData> {
  if (prioritizedIds.length === 0) return baseData;
  const { baseUrl, headers, mode } = resolveCoinGeckoEndpoint(
    options.apiKey,
    options.plan,
  );
  const maxBatches =
    mode === "pro" ? CG_PRO_MAX_EXTRA_BATCHES : CG_PUBLIC_MAX_EXTRA_BATCHES;
  const maxIds = maxBatches * CG_IDS_BATCH_SIZE;

  if (!baseData.attemptedIds) {
    baseData.attemptedIds = new Set<string>();
  }
  const attempted = baseData.attemptedIds;
  const missingIds: string[] = [];
  const seen = new Set<string>();
  for (const rawId of prioritizedIds) {
    const id = rawId.trim();
    if (
      !isValidCoingeckoId(id) ||
      seen.has(id) ||
      baseData.byId.has(id) ||
      attempted.has(id)
    ) {
      continue;
    }
    seen.add(id);
    attempted.add(id);
    missingIds.push(id);
    if (missingIds.length >= maxIds) break;
  }

  if (missingIds.length === 0) return baseData;

  const batches: string[][] = [];
  for (let i = 0; i < missingIds.length; i += CG_IDS_BATCH_SIZE) {
    batches.push(missingIds.slice(i, i + CG_IDS_BATCH_SIZE));
  }

  const idToMint = baseData.idToMint ?? new Map<string, string>();
  const timeoutMs = options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const fetchedRecords: CoinGeckoMarketRecord[] = [];

  await runWithConcurrency(batches, 6, async (batch) => {
    const url = `${baseUrl}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(batch.join(","))}&per_page=${CG_IDS_BATCH_SIZE}&sparkline=true&price_change_percentage=1h,24h,7d`;
    const payload = await fetchJsonWithTimeout(url, {
      headers,
      timeoutMs,
      fetchImpl: options.fetchImpl,
    });
    if (!Array.isArray(payload)) return;
    for (const item of payload) {
      const record = parseCoinGeckoMarketItem(item, idToMint);
      if (record) fetchedRecords.push(record);
    }
  });

  if (fetchedRecords.length === 0) return baseData;

  for (const record of fetchedRecords) {
    if (!baseData.byId.has(record.coingeckoId)) {
      baseData.byId.set(record.coingeckoId, record);
    }
    if (record.mint && !baseData.byMint.has(record.mint)) {
      baseData.byMint.set(record.mint, record);
    }
  }

  return baseData;
}

/**
 * Fetches CoinGecko Solana Ecosystem markets + Solana platform mint index.
 * Strictly cached in memory only (<= 5 min TTL, hard ceiling <= 15 min) — never KV or disk.
 * Fails closed silently to empty maps on error or HTTP 429.
 */
export async function fetchCoinGeckoSource(
  options: FetchCoinGeckoOptions = {},
): Promise<CoinGeckoSourceData> {
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const now = options.nowMs ?? Date.now();
  const { mode } = resolveCoinGeckoEndpoint(options.apiKey, options.plan);
  // Fingerprint never stores raw API keys
  const fingerprint = `${mode}:${options.apiKey?.trim() ? "key" : "nokey"}`;

  if (
    useCache &&
    inMemoryCoinGeckoCache &&
    inMemoryCoinGeckoCache.fingerprint === fingerprint
  ) {
    const age = now - inMemoryCoinGeckoCache.fetchedAt;
    if (age >= 0 && age < Math.min(COINGECKO_CACHE_TTL_MS, MAX_COINGECKO_CACHE_TTL_MS)) {
      return inMemoryCoinGeckoCache.data;
    }
  }

  if (useCache && inFlightCoinGeckoFetch && inFlightFingerprint === fingerprint) {
    const pending = inFlightCoinGeckoFetch;
    try {
      return await pending;
    } catch {
      if (inFlightCoinGeckoFetch === pending) {
        inFlightCoinGeckoFetch = null;
        inFlightFingerprint = null;
      }
    }
  }

  const promise = fetchCoinGeckoUncached(options, fingerprint, useCache)
    .then((data) => {
      if (useCache && (data.byMint.size > 0 || data.byId.size > 0)) {
        inMemoryCoinGeckoCache = {
          fingerprint,
          fetchedAt: options.nowMs ?? Date.now(),
          data,
        };
      }
      return data;
    })
    .catch(() => emptyCoinGeckoData())
    .finally(() => {
      if (inFlightCoinGeckoFetch === promise) {
        inFlightCoinGeckoFetch = null;
        inFlightFingerprint = null;
      }
    });

  if (useCache) {
    inFlightCoinGeckoFetch = promise;
    inFlightFingerprint = fingerprint;
  }

  return promise;
}
