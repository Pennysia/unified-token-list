import type { CuratedListId } from "./types.js";

export interface JupiterTagClassification {
  lists: CuratedListId[];
  excluded: boolean;
}

/**
 * Deterministically maps Jupiter Verified v2 tags into Pennysia curated list IDs.
 * Flags deprecated/duplicate/internal tags for exclusion unless explicitly curated.
 */
export function classifyJupiterTags(
  tags: readonly string[],
  symbol?: string,
  name?: string,
): JupiterTagClassification {
  const lower = new Set(tags.map((t) => t.toLowerCase()));
  const excluded =
    lower.has("deprecated") ||
    lower.has("duplicate") ||
    lower.has("internal");

  const lists: CuratedListId[] = [];
  if (lower.has("major")) lists.push("majors");
  if (lower.has("stable")) lists.push("stablecoins");
  if (lower.has("lst") || lower.has("original-lst")) {
    lists.push("lsts");
  }
  if (lower.has("defi") || lower.has("jup-lend-earn") || lower.has("yb")) {
    lists.push("defi");
  }
  if (lower.has("yb") && symbol && name && isFiatLikeNameOrSymbol(symbol, name)) {
    lists.push("stablecoins");
  }
  if (lower.has("rwa") || lower.has("commodities")) {
    lists.push("rwas");
  }
  if (
    lower.has("xstocks") ||
    lower.has("stocks") ||
    lower.has("equities") ||
    lower.has("ondo") ||
    lower.has("backpack") ||
    lower.has("pre-ipo") ||
    lower.has("prestocks")
  ) {
    lists.push("stocks");
  }
  if (lower.has("meme")) {
    lists.push("memes");
  }

  return { lists, excluded };
}

function isFiatLikeNameOrSymbol(symbol: string, name: string): boolean {
  const sym = symbol.trim();
  const nm = name.trim();
  if (/btc|eth|sol/i.test(sym) && !/usdc|usdt|usde|usdy|usd/i.test(sym)) {
    return false;
  }
  return (
    /(usd|eur|gbp|chf|jpy|sgd|try|brl|mxn|aud|cad)/i.test(sym) ||
    /\b(us dollar|usd|euro|stablecoin|treasury|t-bill)\b/i.test(nm)
  );
}

const WRAPPED_MAJOR_SYMBOL_RE =
  /^(w|cb|t|z|s|l|f|st|wst|re|we|uni|solv|gt|21|x|so)?(btc|eth)$/i;

/**
 * High-precision secondary classifier that ONLY runs when a verified token has
 * zero explicit curated lists from Pennysia seed, KV overrides, tokens.xyz, or
 * Jupiter category tags. Never guesses when ambiguous.
 */
export function inferSecondaryLists(input: {
  mint: string;
  symbol: string;
  name: string;
  priceUsd: number | null;
  jupTags?: readonly string[];
}): CuratedListId[] {
  const { mint, symbol, name, priceUsd, jupTags } = input;
  const sym = symbol.trim();
  const nm = name.trim();
  const lowerTags = new Set((jupTags ?? []).map((t) => t.toLowerCase()));

  // 1. Wrapped BTC / ETH majors
  if (WRAPPED_MAJOR_SYMBOL_RE.test(sym)) {
    return ["majors"];
  }

  // 2. Yield-bearing / fiat-referenced stablecoins trading near fiat par
  if (
    priceUsd !== null &&
    priceUsd >= 0.7 &&
    priceUsd <= 1.4 &&
    isFiatLikeNameOrSymbol(sym, nm)
  ) {
    return ["stablecoins"];
  }

  // 3. Liquid staked SOL tokens (verified *SOL symbols with realistic SOL price)
  if (
    sym.length >= 4 &&
    /sol$/i.test(sym) &&
    priceUsd !== null &&
    priceUsd >= 25 &&
    /(staked|sol|lst|liquid)/i.test(nm)
  ) {
    return ["lsts"];
  }

  // 4. Tokenized equities / RWA naming fallback
  if (/\b(xstock|ondo|tokenized\s+(stock|equity|etf|reinsurance|treasury))\b/i.test(nm)) {
    return /\b(reinsurance|treasury|bond|gold|silver)\b/i.test(nm)
      ? ["rwas"]
      : ["stocks"];
  }

  // 5. Pump.fun / Bonk / Moonshot launchpad community memes
  const isMemeLaunchpad =
    mint.endsWith("pump") ||
    mint.endsWith("bonk") ||
    lowerTags.has("moonshot") ||
    (lowerTags.has("launchpad") && lowerTags.has("moonshot-verified"));
  if (isMemeLaunchpad && !/\b(ai|agent|protocol|finance|network|swap|dao)\b/i.test(nm)) {
    return ["memes"];
  }

  return [];
}

export interface SanitizeJupiterMetricsInput {
  isStockLike: boolean;
  isCoreCurated: boolean;
  hasTokensXyz: boolean;
  cgMarketCapUsd: number | null;
  jupMarketCapUsd: number | null;
  jupFdvUsd: number | null;
  jupVolume24hUsd: number | null;
  jupVolume1hUsd: number | null;
  jupLiquidityUsd: number | null;
}

export interface SanitizedJupiterMetrics {
  marketCapUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  volume1hUsd: number | null;
  liquidityUsd: number | null;
}

/**
 * Fail-closed metric sanity checks on Jupiter DEX statistics:
 * 1. Tokenized stocks/ETFs often pre-mint treasury supply on Token-2022 -> do not trust Jupiter mcap/fdv.
 * 2. Uncorroborated pre-minted Jupiter-only mcap (> $100M without CoinGecko/curated backing
 *    and with < $50K 24h volume & < $200K liquidity) -> fail closed to null.
 * 3. Spoofed wash-volume or artificial liquidity pools disproportionate to mcap -> fail closed to null.
 */
export function sanitizeJupiterMarketMetrics(
  input: SanitizeJupiterMetricsInput,
): SanitizedJupiterMetrics {
  const {
    isStockLike,
    isCoreCurated,
    hasTokensXyz,
    cgMarketCapUsd,
    jupMarketCapUsd,
    jupFdvUsd,
    jupVolume24hUsd,
    jupVolume1hUsd,
    jupLiquidityUsd,
  } = input;

  const uncorroboratedInflatedMcap =
    !isCoreCurated &&
    !hasTokensXyz &&
    cgMarketCapUsd === null &&
    jupMarketCapUsd !== null &&
    jupMarketCapUsd > 100_000_000 &&
    (jupVolume24hUsd ?? 0) < 50_000 &&
    (jupLiquidityUsd ?? 0) < 200_000;

  const marketCapUsd =
    isStockLike || uncorroboratedInflatedMcap ? null : jupMarketCapUsd;
  const fdvUsd = isStockLike || uncorroboratedInflatedMcap ? null : jupFdvUsd;

  const refMcap = cgMarketCapUsd ?? marketCapUsd ?? null;

  const volume24hUsd =
    jupVolume24hUsd !== null &&
    jupVolume24hUsd > 100_000_000 &&
    refMcap !== null &&
    refMcap > 0 &&
    jupVolume24hUsd > refMcap * 50
      ? null
      : jupVolume24hUsd;

  const volume1hUsd =
    jupVolume1hUsd !== null &&
    jupVolume1hUsd > 50_000_000 &&
    refMcap !== null &&
    refMcap > 0 &&
    jupVolume1hUsd > refMcap * 25
      ? null
      : jupVolume1hUsd;

  const liquidityUsd =
    jupLiquidityUsd !== null &&
    jupLiquidityUsd > 100_000_000 &&
    refMcap !== null &&
    refMcap > 0 &&
    jupLiquidityUsd > refMcap * 20
      ? null
      : jupLiquidityUsd;

  return {
    marketCapUsd,
    fdvUsd,
    volume24hUsd,
    volume1hUsd,
    liquidityUsd,
  };
}
