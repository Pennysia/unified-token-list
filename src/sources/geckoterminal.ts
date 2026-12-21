import {
  isSafeHttpsUrl,
  isValidSolanaMint,
  SOL_NATIVE_MINT,
  type SolanaPoolMarket,
} from "../types.js";
import {
  fetchJsonWithTimeout,
  finiteNumberOrNull,
  isRecord,
  nonNegativeIntOrNull,
  nonNegativeNumberOrNull,
} from "./fetch-utils.js";

const GECKOTERMINAL_POOLS_BASE =
  "https://api.geckoterminal.com/api/v2/networks/solana/tokens";

/** Short in-memory cache TTL (2 minutes), strictly never persisted to KV or disk. */
export const POOLS_CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_CACHED_MINTS = 200;
const POOLS_TIMEOUT_MS = 3_500;

interface PoolsCacheEntry {
  fetchedAt: number;
  pools: readonly SolanaPoolMarket[];
}

const poolsCache = new Map<string, PoolsCacheEntry>();

export function clearSolanaPoolsCache(): void {
  poolsCache.clear();
}

export function formatDexLabel(dexId: string): string {
  const key = dexId.trim().toLowerCase();
  switch (key) {
    case "orca":
    case "orca-whirlpool":
      return "Orca";
    case "raydium":
      return "Raydium";
    case "raydium-clmm":
      return "Raydium CLMM";
    case "raydium-cpmm":
      return "Raydium CPMM";
    case "meteora":
      return "Meteora";
    case "meteora-dlmm":
      return "Meteora DLMM";
    case "meteora-damm-v2":
      return "Meteora DAMM";
    case "pumpswap":
    case "pump-fun":
      return "PumpSwap";
    case "humidifi":
      return "HumidiFi";
    case "phoenix":
      return "Phoenix";
    case "lifinity":
    case "lifinity-v2":
      return "Lifinity";
    case "manifest":
      return "Manifest";
    case "byreal":
      return "Byreal";
    case "openbook":
    case "openbook-v2":
      return "OpenBook";
    case "pancakeswap-v3-solana":
      return "PancakeSwap";
    case "stabble":
      return "Stabble";
    default:
      return key
        .split(/[-_]+/)
        .filter((p) => p.length > 0)
        .map((p) => p[0]!.toUpperCase() + p.slice(1))
        .join(" ");
  }
}

function parseNumericString(raw: unknown): number | null {
  if (typeof raw === "number") return nonNegativeNumberOrNull(raw);
  if (typeof raw === "string" && raw.trim().length > 0) {
    const n = Number(raw);
    return nonNegativeNumberOrNull(n);
  }
  return null;
}

function parseFiniteString(raw: unknown): number | null {
  if (typeof raw === "number") return finiteNumberOrNull(raw);
  if (typeof raw === "string" && raw.trim().length > 0) {
    const n = Number(raw);
    return finiteNumberOrNull(n);
  }
  return null;
}

export interface FetchSolanaPoolsOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  nowMs?: number;
  bypassCache?: boolean;
  limit?: number;
}

/**
 * Fetches live top Solana DEX pools for a mint on-demand from GeckoTerminal's
 * keyless public API. Filters out zero-liquidity wash pools and obvious spoofed
 * reserve pools (> $500M reserve with tiny tx count). Fails closed to [].
 */
export async function fetchSolanaTokenPools(
  mint: string,
  options: FetchSolanaPoolsOptions = {},
): Promise<readonly SolanaPoolMarket[]> {
  if (!isValidSolanaMint(mint)) return [];

  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const now = options.nowMs ?? Date.now();
  const limit = options.limit ?? 8;

  if (useCache) {
    const cached = poolsCache.get(mint);
    if (
      cached &&
      now - cached.fetchedAt >= 0 &&
      now - cached.fetchedAt < POOLS_CACHE_TTL_MS
    ) {
      return cached.pools.slice(0, limit);
    }
  }

  const url = `${GECKOTERMINAL_POOLS_BASE}/${encodeURIComponent(mint)}/pools?include=base_token,quote_token&sort=h24_volume_usd_desc&page=1`;
  const payload = await fetchJsonWithTimeout(url, {
    timeoutMs: options.timeoutMs ?? POOLS_TIMEOUT_MS,
    fetchImpl: options.fetchImpl,
  });

  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    return [];
  }

  // Parse included token metadata strictly in memory (zero KV/D1/disk persistence)
  const includedTokens = new Map<
    string,
    { symbol: string | null; logoUrl: string | null }
  >();
  if (Array.isArray(payload.included)) {
    for (const inc of payload.included) {
      if (!isRecord(inc) || typeof inc.id !== "string") continue;
      const incAttrs = isRecord(inc.attributes) ? inc.attributes : null;
      if (!incAttrs) continue;
      const symbol =
        typeof incAttrs.symbol === "string" && incAttrs.symbol.trim().length > 0
          ? incAttrs.symbol.trim().slice(0, 24)
          : null;
      const rawImg =
        typeof incAttrs.image_url === "string" ? incAttrs.image_url.trim() : "";
      const logoUrl =
        rawImg &&
        !rawImg.toLowerCase().includes("missing.png") &&
        isSafeHttpsUrl(rawImg)
          ? rawImg
          : null;
      includedTokens.set(inc.id.trim(), { symbol, logoUrl });
    }
  }

  const parseRelMint = (relId: string | null): string | null => {
    if (!relId) return null;
    const raw = relId.startsWith("solana_") ? relId.slice(7) : relId;
    return isValidSolanaMint(raw) ? raw : null;
  };

  const seen = new Set<string>();
  const pools: SolanaPoolMarket[] = [];

  for (const item of payload.data) {
    if (!isRecord(item)) continue;
    const attrs = isRecord(item.attributes) ? item.attributes : null;
    if (!attrs) continue;

    const poolAddress =
      typeof attrs.address === "string" ? attrs.address.trim() : "";
    if (!isValidSolanaMint(poolAddress) || seen.has(poolAddress)) continue;

    const pairName =
      typeof attrs.name === "string" && attrs.name.trim().length > 0
        ? attrs.name.trim().slice(0, 64)
        : null;
    if (!pairName) continue;

    const liquidityUsd = parseNumericString(attrs.reserve_in_usd);
    const volume24hUsd = isRecord(attrs.volume_usd)
      ? parseNumericString(attrs.volume_usd.h24)
      : null;

    const txH24 =
      isRecord(attrs.transactions) && isRecord(attrs.transactions.h24)
        ? attrs.transactions.h24
        : null;
    const buys = nonNegativeIntOrNull(txH24?.buys);
    const sells = nonNegativeIntOrNull(txH24?.sells);
    const trades24h =
      buys !== null || sells !== null ? (buys ?? 0) + (sells ?? 0) : null;

    const priceChange24hPct = isRecord(attrs.price_change_percentage)
      ? parseFiniteString(attrs.price_change_percentage.h24)
      : null;

    // Filter out zero-liquidity wash pools, fake reserve pools, and wash-bot micro-liquidity pools
    if (liquidityUsd === null || liquidityUsd < 500) continue;
    if (liquidityUsd > 500_000_000 && (trades24h ?? 0) < 5_000) continue;
    if (
      liquidityUsd < 25_000 &&
      volume24hUsd !== null &&
      volume24hUsd > liquidityUsd * 200
    ) {
      continue;
    }

    const relDex =
      isRecord(item.relationships) &&
      isRecord(item.relationships.dex) &&
      isRecord(item.relationships.dex.data) &&
      typeof item.relationships.dex.data.id === "string"
        ? item.relationships.dex.data.id.trim()
        : "solana-dex";

    const baseRelId =
      isRecord(item.relationships) &&
      isRecord(item.relationships.base_token) &&
      isRecord(item.relationships.base_token.data) &&
      typeof item.relationships.base_token.data.id === "string"
        ? item.relationships.base_token.data.id.trim()
        : null;
    const quoteRelId =
      isRecord(item.relationships) &&
      isRecord(item.relationships.quote_token) &&
      isRecord(item.relationships.quote_token.data) &&
      typeof item.relationships.quote_token.data.id === "string"
        ? item.relationships.quote_token.data.id.trim()
        : null;

    const baseInc = baseRelId ? includedTokens.get(baseRelId) : undefined;
    const quoteInc = quoteRelId ? includedTokens.get(quoteRelId) : undefined;

    seen.add(poolAddress);
    pools.push({
      poolAddress,
      pairName,
      dexId: relDex,
      dexLabel: formatDexLabel(relDex),
      liquidityUsd,
      volume24hUsd,
      trades24h,
      priceChange24hPct,
      baseMint: parseRelMint(baseRelId),
      quoteMint: parseRelMint(quoteRelId),
      baseSymbol: baseInc?.symbol ?? null,
      quoteSymbol: quoteInc?.symbol ?? null,
      baseLogoUrl: baseInc?.logoUrl ?? null,
      quoteLogoUrl: quoteInc?.logoUrl ?? null,
    });
  }

  if (mint === SOL_NATIVE_MINT) {
    pools.sort(
      (a, b) =>
        (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1) ||
        (b.volume24hUsd ?? -1) - (a.volume24hUsd ?? -1),
    );
  } else {
    pools.sort((a, b) => (b.volume24hUsd ?? -1) - (a.volume24hUsd ?? -1));
  }
  const bounded = pools.slice(0, 12);

  if (useCache) {
    if (poolsCache.size >= MAX_CACHED_MINTS) {
      const oldestKey = poolsCache.keys().next().value;
      if (oldestKey !== undefined) poolsCache.delete(oldestKey);
    }
    poolsCache.set(mint, { fetchedAt: now, pools: bounded });
  }

  return bounded.slice(0, limit);
}
