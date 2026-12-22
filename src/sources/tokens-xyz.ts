import {
  type CuratedListId,
  isSafeHttpsUrl,
  isValidCoingeckoId,
  isValidSolanaMint,
  TOKEN_2022_PROGRAM_ID,
  type TokenAdvisory,
  type TokenProgram,
} from "../types.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  fetchJsonWithTimeout,
  finiteNumberOrNull,
  isRecord,
  positiveNumberOrNull,
  runWithConcurrency,
  trimmedStringOrNull,
} from "./fetch-utils.js";

export const TOKENS_XYZ_BASE_URL = "https://api.tokens.xyz";
export const TOKENS_XYZ_LISTS = [
  "majors",
  "currencies",
  "lsts",
  "rwas",
  "etfs",
  "metals",
  "stocks",
  "pre-ipo-t-tokens",
] as const;

const PAGE_LIMIT = 500;
const MAX_PAGES = 4; // 4 * 500 = 2,000 tokens max
const VARIANT_BATCH_SIZE = 50;
const MAX_VARIANT_MINTS = 1_000;
const MAX_VARIANT_CONCURRENCY = 6;
export const TOKENS_XYZ_CACHE_TTL_MS = 15 * 60 * 1000;

interface TokensXyzCacheEntry {
  fingerprint: string;
  fetchedAt: number;
  data: Map<string, TokensXyzTokenRecord>;
}

let tokensXyzCache: TokensXyzCacheEntry | null = null;
let tokensXyzInFlight: Promise<Map<string, TokensXyzTokenRecord>> | null = null;
let tokensXyzInFlightFp: string | null = null;

export function clearTokensXyzCache(): void {
  tokensXyzCache = null;
  tokensXyzInFlight = null;
  tokensXyzInFlightFp = null;
}

export interface TokensXyzTokenRecord {
  mint: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  program: TokenProgram | null;
  lists: CuratedListId[];
  logoUrl: string | null;
  coingeckoId: string | null;
  website: string | null;
  advisory: TokenAdvisory;
  priceUsd: number | null;
  change1hPct: number | null;
  change24hPct: number | null;
  volume1hUsd?: number | null;
  volume24hUsd: number | null;
  trades1h?: number | null;
  traders1h?: number | null;
  trades24h?: number | null;
  traders24h?: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  liquidityUsd: number | null;
  holders?: number | null;
  circulatingSupply?: number | null;
  totalSupply?: number | null;
}

export interface FetchTokensXyzOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  baseUrl?: string;
  nowMs?: number;
  bypassCache?: boolean;
}

export function mapTokensXyzListSlug(slug: string): CuratedListId | null {
  switch (slug.trim().toLowerCase()) {
    case "majors":
      return "majors";
    case "currencies":
    case "stablecoins":
      return "stablecoins";
    case "lsts":
      return "lsts";
    case "rwas":
    case "metals":
      return "rwas";
    case "etfs":
    case "stocks":
    case "pre-ipo-t-tokens":
      return "stocks";
    default:
      return null;
  }
}

function stripSolanaPrefix(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("solana:")) {
    return trimmed.slice("solana:".length);
  }
  return trimmed;
}

function extractMint(obj: Record<string, unknown>): string | null {
  const candidates = [
    obj.mint,
    obj.address,
    obj.tokenAddress,
    obj.key,
    obj.id,
  ];
  for (const candidate of candidates) {
    const cleaned = stripSolanaPrefix(candidate);
    if (cleaned && isValidSolanaMint(cleaned)) {
      return cleaned;
    }
  }
  return null;
}

function extractProgram(obj: Record<string, unknown>): TokenProgram | null {
  const raw = obj.tokenProgram ?? obj.program ?? obj.programId;
  if (typeof raw !== "string") return null;
  if (raw === TOKEN_2022_PROGRAM_ID || raw === "token-2022") {
    return "token-2022";
  }
  if (
    raw === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" ||
    raw === "spl-token"
  ) {
    return "spl-token";
  }
  return null;
}

function extractDecimals(obj: Record<string, unknown>): number | null {
  const raw = obj.decimals;
  if (
    typeof raw === "number" &&
    Number.isInteger(raw) &&
    raw >= 0 &&
    raw <= 18
  ) {
    return raw;
  }
  return null;
}

function extractAdvisory(obj: Record<string, unknown>): TokenAdvisory {
  if (obj.flagged === true || obj.hasAdvisory === true) {
    return "flagged";
  }
  if (typeof obj.advisory === "string") {
    const normalized = obj.advisory.trim().toLowerCase();
    if (normalized.length > 0 && normalized !== "none" && normalized !== "ok") {
      return "flagged";
    }
  }
  if (isRecord(obj.advisory)) {
    const status =
      typeof obj.advisory.status === "string"
        ? obj.advisory.status.trim().toLowerCase()
        : null;
    const severity =
      typeof obj.advisory.severity === "string"
        ? obj.advisory.severity.trim().toLowerCase()
        : null;
    if (
      (status !== null && status !== "none" && status !== "ok") ||
      (severity !== null && severity !== "none")
    ) {
      return "flagged";
    }
  }
  if (Array.isArray(obj.advisories) && obj.advisories.length > 0) {
    return "flagged";
  }
  if (isRecord(obj.risk) && Array.isArray(obj.risk.advisories) && obj.risk.advisories.length > 0) {
    return "flagged";
  }
  return "none";
}

function extractLists(obj: Record<string, unknown>): CuratedListId[] {
  const mapped = new Set<CuratedListId>();
  const addSlug = (val: unknown) => {
    if (typeof val === "string") {
      const id = mapTokensXyzListSlug(val);
      if (id) mapped.add(id);
    } else if (isRecord(val)) {
      const slug = val.slug ?? val.id ?? val.name;
      if (typeof slug === "string") {
        const id = mapTokensXyzListSlug(slug);
        if (id) mapped.add(id);
      }
    }
  };

  if (Array.isArray(obj.lists)) {
    for (const item of obj.lists) addSlug(item);
  }
  if (Array.isArray(obj.listSlugs)) {
    for (const item of obj.listSlugs) addSlug(item);
  }
  if (Array.isArray(obj.categories)) {
    for (const item of obj.categories) addSlug(item);
  }
  addSlug(obj.list);
  addSlug(obj.listSlug);
  addSlug(obj.category);

  return Array.from(mapped);
}

function extractLogoUrl(obj: Record<string, unknown>): string | null {
  const candidates = [
    obj.logoURI,
    obj.logoUri,
    obj.logoUrl,
    obj.imageUrl,
    obj.icon,
    isRecord(obj.asset) ? obj.asset.imageUrl : undefined,
  ];
  for (const candidate of candidates) {
    if (isSafeHttpsUrl(candidate)) return candidate;
  }
  return null;
}

function extractCoingeckoId(obj: Record<string, unknown>): string | null {
  const ext = isRecord(obj.extensions) ? obj.extensions : null;
  const asset = isRecord(obj.asset) ? obj.asset : null;
  const candidates = [
    obj.coingeckoId,
    obj.coingecko_id,
    ext?.coingeckoId,
    ext?.coingecko_id,
    asset?.coingeckoId,
  ];
  for (const candidate of candidates) {
    if (isValidCoingeckoId(candidate)) return candidate;
  }
  return null;
}

function extractWebsite(obj: Record<string, unknown>): string | null {
  const ext = isRecord(obj.extensions) ? obj.extensions : null;
  const candidates = [obj.website, ext?.website, obj.issuerUrl];
  for (const candidate of candidates) {
    if (isSafeHttpsUrl(candidate)) return candidate;
  }
  return null;
}

function extractMarketFields(obj: Record<string, unknown>): {
  priceUsd: number | null;
  change1hPct: number | null;
  change24hPct: number | null;
  volume1hUsd: number | null;
  volume24hUsd: number | null;
  trades1h: number | null;
  traders1h: number | null;
  trades24h: number | null;
  traders24h: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  liquidityUsd: number | null;
  holders: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
} {
  const stats = isRecord(obj.stats) ? obj.stats : null;
  const market = isRecord(obj.market) ? obj.market : null;

  const priceUsd =
    positiveNumberOrNull(obj.priceUsd) ??
    positiveNumberOrNull(obj.price) ??
    positiveNumberOrNull(obj.usdPrice) ??
    positiveNumberOrNull(stats?.price) ??
    positiveNumberOrNull(stats?.priceUsd) ??
    positiveNumberOrNull(market?.priceUsd) ??
    positiveNumberOrNull(market?.price);

  const change1hPct =
    finiteNumberOrNull(obj.change1hPct) ??
    finiteNumberOrNull(obj.priceChange1hPercent) ??
    finiteNumberOrNull(obj.change1h) ??
    finiteNumberOrNull(stats?.priceChange1hPercent) ??
    finiteNumberOrNull(stats?.change1hPct) ??
    finiteNumberOrNull(market?.change1hPct) ??
    finiteNumberOrNull(market?.priceChange1hPercent);

  const change24hPct =
    finiteNumberOrNull(obj.change24hPct) ??
    finiteNumberOrNull(obj.priceChange24hPercent) ??
    finiteNumberOrNull(obj.change24h) ??
    finiteNumberOrNull(stats?.priceChange24hPercent) ??
    finiteNumberOrNull(stats?.change24hPct) ??
    finiteNumberOrNull(market?.change24hPct) ??
    finiteNumberOrNull(market?.priceChange24hPercent);

  const volume1hUsd =
    positiveNumberOrNull(market?.volume1hUSD) ??
    positiveNumberOrNull(market?.volume1hUsd) ??
    positiveNumberOrNull(stats?.volume1hUSD);

  const volume24hUsd =
    positiveNumberOrNull(obj.volume24hUsd) ??
    positiveNumberOrNull(obj.volume24hUSD) ??
    positiveNumberOrNull(obj.volume24h) ??
    positiveNumberOrNull(stats?.volume24hUSD) ??
    positiveNumberOrNull(stats?.volume24hUsd) ??
    positiveNumberOrNull(stats?.volume24h) ??
    positiveNumberOrNull(market?.volume24hUSD) ??
    positiveNumberOrNull(market?.volume24hUsd);

  const nonNegInt = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : null;

  const trades1h = nonNegInt(market?.trade1h);
  const traders1h = nonNegInt(market?.uniqueWallet1h);
  const trades24h = nonNegInt(market?.trade24h);
  const traders24h = nonNegInt(market?.uniqueWallet24h);
  const holders = nonNegInt(market?.holder) ?? nonNegInt(obj.holders);

  const marketCapUsd =
    positiveNumberOrNull(obj.marketCapUsd) ??
    positiveNumberOrNull(obj.marketCap) ??
    positiveNumberOrNull(obj.mcap) ??
    positiveNumberOrNull(stats?.marketCap) ??
    positiveNumberOrNull(stats?.marketCapUsd) ??
    positiveNumberOrNull(market?.marketCapUsd) ??
    positiveNumberOrNull(market?.marketCap);

  const fdvUsd =
    positiveNumberOrNull(obj.fdvUsd) ??
    positiveNumberOrNull(obj.fdv) ??
    positiveNumberOrNull(stats?.fdv) ??
    positiveNumberOrNull(stats?.fdvUsd) ??
    positiveNumberOrNull(market?.fdvUsd) ??
    positiveNumberOrNull(market?.fdv);

  const liquidityUsd =
    positiveNumberOrNull(obj.liquidityUsd) ??
    positiveNumberOrNull(obj.liquidity) ??
    positiveNumberOrNull(stats?.liquidity) ??
    positiveNumberOrNull(stats?.liquidityUsd) ??
    positiveNumberOrNull(market?.liquidityUsd) ??
    positiveNumberOrNull(market?.liquidity);

  const circulatingSupply = positiveNumberOrNull(market?.circulatingSupply);
  const totalSupply = positiveNumberOrNull(market?.totalSupply);

  return {
    priceUsd,
    change1hPct,
    change24hPct,
    volume1hUsd,
    volume24hUsd,
    trades1h,
    traders1h,
    trades24h,
    traders24h,
    marketCapUsd,
    fdvUsd,
    liquidityUsd,
    holders,
    circulatingSupply,
    totalSupply,
  };
}

function extractItemsArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];
  if (Array.isArray(payload.tokens)) return payload.tokens;
  if (Array.isArray(payload.variants)) return payload.variants;
  if (Array.isArray(payload.items)) return payload.items;
  if (Array.isArray(payload.data)) return payload.data;
  return [];
}

function extractVariantEntries(
  payload: unknown,
): Array<{ mint: string; data: Record<string, unknown> }> {
  const entries: Array<{ mint: string; data: Record<string, unknown> }> = [];

  const arr = extractItemsArray(payload);
  if (arr.length > 0) {
    for (const item of arr) {
      if (!isRecord(item)) continue;
      const mint = extractMint(item);
      if (mint) {
        entries.push({ mint, data: item });
      }
    }
    return entries;
  }

  // Some batch variant endpoints return a keyed map: { "solana:<mint>": { ... } }
  if (isRecord(payload)) {
    const container = isRecord(payload.variants)
      ? payload.variants
      : isRecord(payload.data)
        ? payload.data
        : payload;
    for (const [key, val] of Object.entries(container)) {
      if (!isRecord(val)) continue;
      const keyMint = stripSolanaPrefix(key);
      const mint =
        keyMint && isValidSolanaMint(keyMint) ? keyMint : extractMint(val);
      if (mint) {
        entries.push({ mint, data: val });
      }
    }
  }

  return entries;
}

function mergeRecord(
  existing: TokensXyzTokenRecord | undefined,
  incoming: TokensXyzTokenRecord,
): TokensXyzTokenRecord {
  if (!existing) return incoming;
  const lists = Array.from(new Set([...existing.lists, ...incoming.lists]));
  return {
    mint: existing.mint,
    symbol: existing.symbol ?? incoming.symbol,
    name: existing.name ?? incoming.name,
    decimals: existing.decimals ?? incoming.decimals,
    program: existing.program ?? incoming.program,
    lists,
    logoUrl: existing.logoUrl ?? incoming.logoUrl,
    coingeckoId: existing.coingeckoId ?? incoming.coingeckoId,
    website: existing.website ?? incoming.website,
    advisory:
      existing.advisory === "flagged" || incoming.advisory === "flagged"
        ? "flagged"
        : "none",
    priceUsd: existing.priceUsd ?? incoming.priceUsd,
    change1hPct: existing.change1hPct ?? incoming.change1hPct,
    change24hPct: existing.change24hPct ?? incoming.change24hPct,
    volume1hUsd: existing.volume1hUsd ?? incoming.volume1hUsd ?? null,
    volume24hUsd: existing.volume24hUsd ?? incoming.volume24hUsd,
    trades1h: existing.trades1h ?? incoming.trades1h ?? null,
    traders1h: existing.traders1h ?? incoming.traders1h ?? null,
    trades24h: existing.trades24h ?? incoming.trades24h ?? null,
    traders24h: existing.traders24h ?? incoming.traders24h ?? null,
    marketCapUsd: existing.marketCapUsd ?? incoming.marketCapUsd,
    fdvUsd: existing.fdvUsd ?? incoming.fdvUsd,
    liquidityUsd: existing.liquidityUsd ?? incoming.liquidityUsd,
    holders: existing.holders ?? incoming.holders ?? null,
    circulatingSupply:
      existing.circulatingSupply ?? incoming.circulatingSupply ?? null,
    totalSupply: existing.totalSupply ?? incoming.totalSupply ?? null,
  };
}

/**
 * Fetches curated Solana Foundation token lists from tokens.xyz v2 and enriches
 * unpriced mints via bounded /v2/variants batches.
 * Fails closed silently to an empty map whenever API key is unset or upstream fails.
 */
async function fetchTokensXyzUncached(
  apiKey: string,
  baseUrl: string,
  timeoutMs: number,
  fetchImpl?: typeof fetch,
): Promise<Map<string, TokensXyzTokenRecord>> {
  const result = new Map<string, TokensXyzTokenRecord>();
  const headers = { "x-api-key": apiKey };
  const listsParam = TOKENS_XYZ_LISTS.join(",");

  // 1. Paginate /v2/lists/tokens (up to 4 pages / 2,000 tokens)
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const offset = page * PAGE_LIMIT;
    const url = `${baseUrl}/v2/lists/tokens?lists=${listsParam}&limit=${PAGE_LIMIT}&offset=${offset}`;
    const payload = await fetchJsonWithTimeout(url, {
      headers,
      timeoutMs,
      fetchImpl,
      edgeCacheTtlSeconds: 600,
    });
    if (payload === null) {
      break;
    }

    const items = extractItemsArray(payload);
    if (items.length === 0) {
      break;
    }

    for (const raw of items) {
      if (!isRecord(raw)) continue;
      const mint = extractMint(raw);
      if (!mint) continue;

      const market = extractMarketFields(raw);
      const record: TokensXyzTokenRecord = {
        mint,
        symbol: trimmedStringOrNull(raw.symbol, 32),
        name: trimmedStringOrNull(raw.name, 120),
        decimals: extractDecimals(raw),
        program: extractProgram(raw),
        lists: extractLists(raw),
        logoUrl: extractLogoUrl(raw),
        coingeckoId: extractCoingeckoId(raw),
        website: extractWebsite(raw),
        advisory: extractAdvisory(raw),
        ...market,
      };

      result.set(mint, mergeRecord(result.get(mint), record));
    }

    const hasMore =
      isRecord(payload) && typeof payload.hasMore === "boolean"
        ? payload.hasMore
        : items.length >= PAGE_LIMIT;
    if (!hasMore || items.length < PAGE_LIMIT) {
      break;
    }
  }

  if (result.size === 0) {
    return result;
  }

  // 2. Bounded batch enrichment via /v2/variants for unpriced mints
  const unpricedMints: string[] = [];
  for (const token of result.values()) {
    if (token.priceUsd === null) {
      unpricedMints.push(token.mint);
      if (unpricedMints.length >= MAX_VARIANT_MINTS) break;
    }
  }

  if (unpricedMints.length === 0) {
    return result;
  }

  const batches: string[][] = [];
  for (let i = 0; i < unpricedMints.length; i += VARIANT_BATCH_SIZE) {
    batches.push(unpricedMints.slice(i, i + VARIANT_BATCH_SIZE));
  }

  await runWithConcurrency(
    batches,
    MAX_VARIANT_CONCURRENCY,
    async (batch) => {
      const keysParam = batch.map((m) => `solana:${m}`).join(",");
      const url = `${baseUrl}/v2/variants?keys=${encodeURIComponent(keysParam)}`;
      const payload = await fetchJsonWithTimeout(url, {
        headers,
        timeoutMs,
        fetchImpl,
        edgeCacheTtlSeconds: 600,
      });
      if (payload === null) return;

      const variants = extractVariantEntries(payload);
      for (const { mint, data } of variants) {
        const existing = result.get(mint);
        if (!existing) continue;

        const market = extractMarketFields(data);
        const advisory = extractAdvisory(data);
        const logoUrl = extractLogoUrl(data);
        const coingeckoId = extractCoingeckoId(data);
        const website = extractWebsite(data);
        const decimals = extractDecimals(data);
        const program = extractProgram(data);

        result.set(mint, {
          ...existing,
          decimals: existing.decimals ?? decimals,
          program: existing.program ?? program,
          logoUrl: existing.logoUrl ?? logoUrl,
          coingeckoId: existing.coingeckoId ?? coingeckoId,
          website: existing.website ?? website,
          advisory:
            existing.advisory === "flagged" || advisory === "flagged"
              ? "flagged"
              : "none",
          priceUsd: existing.priceUsd ?? market.priceUsd,
          change1hPct: existing.change1hPct ?? market.change1hPct,
          change24hPct: existing.change24hPct ?? market.change24hPct,
          volume1hUsd: existing.volume1hUsd ?? market.volume1hUsd,
          volume24hUsd: existing.volume24hUsd ?? market.volume24hUsd,
          trades1h: existing.trades1h ?? market.trades1h,
          traders1h: existing.traders1h ?? market.traders1h,
          trades24h: existing.trades24h ?? market.trades24h,
          traders24h: existing.traders24h ?? market.traders24h,
          marketCapUsd: existing.marketCapUsd ?? market.marketCapUsd,
          fdvUsd: existing.fdvUsd ?? market.fdvUsd,
          liquidityUsd: existing.liquidityUsd ?? market.liquidityUsd,
          holders: existing.holders ?? market.holders,
          circulatingSupply:
            existing.circulatingSupply ?? market.circulatingSupply,
          totalSupply: existing.totalSupply ?? market.totalSupply,
        });
      }
    },
  );

  return result;
}

export async function fetchTokensXyzSource(
  options: FetchTokensXyzOptions = {},
): Promise<Map<string, TokensXyzTokenRecord>> {
  const apiKey = options.apiKey?.trim();
  if (!apiKey) {
    return new Map();
  }

  const baseUrl = (options.baseUrl ?? TOKENS_XYZ_BASE_URL).replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const now = options.nowMs ?? Date.now();
  const fingerprint = `${baseUrl}:key`;

  if (useCache && tokensXyzCache && tokensXyzCache.fingerprint === fingerprint) {
    const age = now - tokensXyzCache.fetchedAt;
    if (age >= 0 && age < TOKENS_XYZ_CACHE_TTL_MS) {
      return new Map(tokensXyzCache.data);
    }
  }

  if (useCache && tokensXyzInFlight && tokensXyzInFlightFp === fingerprint) {
    const pending = tokensXyzInFlight;
    try {
      return new Map(await pending);
    } catch {
      if (tokensXyzInFlight === pending) {
        tokensXyzInFlight = null;
        tokensXyzInFlightFp = null;
      }
    }
  }

  const promise = fetchTokensXyzUncached(apiKey, baseUrl, timeoutMs, options.fetchImpl)
    .then((data) => {
      if (useCache && data.size > 0) {
        tokensXyzCache = {
          fingerprint,
          fetchedAt: options.nowMs ?? Date.now(),
          data: new Map(data),
        };
      }
      return data;
    })
    .catch(() => new Map<string, TokensXyzTokenRecord>())
    .finally(() => {
      if (tokensXyzInFlight === promise) {
        tokensXyzInFlight = null;
        tokensXyzInFlightFp = null;
      }
    });

  if (useCache) {
    tokensXyzInFlight = promise;
    tokensXyzInFlightFp = fingerprint;
  }

  return new Map(await promise);
}
