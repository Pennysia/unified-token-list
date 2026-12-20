import {
  isSafeHttpsUrl,
  isValidCoingeckoId,
  isValidSolanaMint,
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

export const COINGECKO_SPARKLINE_POINTS = 84;
export const COINGECKO_PROFILE_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHED_PROFILES = 200;
const PROFILE_TIMEOUT_MS = 3_000;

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
}

export interface FetchCoinGeckoOptions {
  apiKey?: string;
  plan?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  nowMs?: number;
  bypassCache?: boolean;
}

interface CoinGeckoCacheEntry {
  fingerprint: string;
  fetchedAt: number;
  data: CoinGeckoSourceData;
}

let inMemoryCoinGeckoCache: CoinGeckoCacheEntry | null = null;
let inFlightCoinGeckoFetch: Promise<CoinGeckoSourceData> | null = null;
let inFlightFingerprint: string | null = null;

interface ProfileCacheEntry {
  fetchedAt: number;
  profile: TokenProfileDetails | null;
}

const inMemoryProfileCache = new Map<string, ProfileCacheEntry>();

export function clearCoinGeckoCache(): void {
  inMemoryCoinGeckoCache = null;
  inFlightCoinGeckoFetch = null;
  inFlightFingerprint = null;
  inMemoryProfileCache.clear();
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
  }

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
      if (isSafeHttpsUrl(h)) {
        website = h;
        break;
      }
    }
  }

  const twitterHandle =
    links && typeof links.twitter_screen_name === "string"
      ? links.twitter_screen_name.trim().replace(/^@+/, "")
      : "";
  const twitter =
    /^[A-Za-z0-9_]{1,30}$/.test(twitterHandle)
      ? `https://x.com/${twitterHandle}`
      : null;

  const tgHandle =
    links && typeof links.telegram_channel_identifier === "string"
      ? links.telegram_channel_identifier.trim().replace(/^@+/, "")
      : "";
  const telegram =
    /^[A-Za-z0-9_]{3,64}$/.test(tgHandle) ? `https://t.me/${tgHandle}` : null;

  const profile: TokenProfileDetails = {
    description,
    website,
    twitter,
    telegram,
  };

  if (useCache) {
    if (inMemoryProfileCache.size >= MAX_CACHED_PROFILES) {
      const oldestKey = inMemoryProfileCache.keys().next().value;
      if (oldestKey !== undefined) inMemoryProfileCache.delete(oldestKey);
    }
    inMemoryProfileCache.set(coingeckoId, { fetchedAt: now, profile });
  }

  return profile;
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
  };
}

/**
 * Downsamples a CoinGecko `sparkline_in_7d.price` series into at most 36 real
 * price points while preserving the first and last observations.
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
): Promise<CoinGeckoSourceData> {
  const { baseUrl, headers } = resolveCoinGeckoEndpoint(
    options.apiKey,
    options.plan,
  );
  const timeoutMs = options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl;

  const listUrl = `${baseUrl}/coins/list?include_platform=true`;
  const marketPage1Url = `${baseUrl}/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=1h,24h,7d`;
  const marketPage2Url = `${baseUrl}/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=2&sparkline=true&price_change_percentage=1h,24h,7d`;

  const [listPayload, page1Payload, page2Payload] = await Promise.all([
    fetchJsonWithTimeout(listUrl, { headers, timeoutMs, fetchImpl }),
    fetchJsonWithTimeout(marketPage1Url, { headers, timeoutMs, fetchImpl }),
    fetchJsonWithTimeout(marketPage2Url, { headers, timeoutMs, fetchImpl }),
  ]);

  // Extract coingeckoId -> Solana mint mapping from coins/list?include_platform=true
  const idToMint = new Map<string, string>();
  idToMint.set("solana", SOL_NATIVE_MINT);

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
        }
      }
    }
  }

  const byMint = new Map<string, CoinGeckoMarketRecord>();
  const byId = new Map<string, CoinGeckoMarketRecord>();

  const marketItems: unknown[] = [
    ...(Array.isArray(page1Payload) ? page1Payload : []),
    ...(Array.isArray(page2Payload) ? page2Payload : []),
  ];

  for (const item of marketItems) {
    if (!isRecord(item)) continue;
    if (!isValidCoingeckoId(item.id)) continue;

    const rawSymbol = trimmedStringOrNull(item.symbol, 32);
    const name = trimmedStringOrNull(item.name, 120);
    if (!rawSymbol || !name) continue;

    const mint = idToMint.get(item.id) ?? null;

    const record: CoinGeckoMarketRecord = {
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

    if (!byId.has(record.coingeckoId)) {
      byId.set(record.coingeckoId, record);
    }
    if (mint && !byMint.has(mint)) {
      byMint.set(mint, record);
    }
  }

  return { byMint, byId };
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
    return inFlightCoinGeckoFetch;
  }

  const promise = fetchCoinGeckoUncached(options)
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
