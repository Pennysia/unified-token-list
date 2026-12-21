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
  if (lower.has("rwa") || lower.has("commodities") || lower.has("securitize")) {
    lists.push("rwas");
  }
  if (
    lower.has("xstocks") ||
    lower.has("stocks") ||
    lower.has("equities") ||
    lower.has("ondo") ||
    lower.has("backpack") ||
    lower.has("pre-ipo") ||
    lower.has("prestocks") ||
    lower.has("shift") ||
    lower.has("tessera")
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
const LEVERAGED_DERIVATIVE_NAME_RE =
  /\b(leveraged|2x|3x|short|inverse|bull|bear)\b/i;
const LEVERAGED_DERIVATIVE_SYM_RE = /(2l|2s|3l|3s)$/i;

const KNOWN_MAJOR_SYMBOLS = new Set([
  "SOL",
  "WSOL",
  "AVAX",
  "WAVAX",
  "BNB",
  "WBNB",
  "LINK",
  "AAVE",
  "UNI",
  "ARB",
  "OP",
  "SUI",
  "APT",
  "NEAR",
  "ATOM",
  "DOT",
  "ADA",
  "XRP",
  "LTC",
  "BCH",
  "HBAR",
  "TON",
  "POL",
  "MATIC",
  "TRX",
  "INJ",
  "SEI",
  "TIA",
  "STRK",
  "MNT",
  "CRO",
  "OKB",
  "GT",
  "KCS",
  "BGB",
  "ENA",
  "LDO",
  "MKR",
  "SKY",
  "ONDO",
  "BAT",
  "CAKE",
  "WLFI",
  "CC",
  "SOON",
  "BORG",
  "CHZ",
  "RNDR",
  "RENDER",
  "TAO",
  "FET",
  "FIL",
  "GRT",
  "ICP",
  "STX",
  "IMX",
  "VET",
  "ALGO",
  "XLM",
]);

const KNOWN_MEME_SYMBOLS = new Set([
  "PEPE",
  "SHIB",
  "DOGE",
  "FLOKI",
  "BONK",
  "WIF",
  "POPCAT",
  "MEW",
  "PNUT",
  "FARTCOIN",
  "GOAT",
  "MOODENG",
  "SPX",
  "GIGA",
  "PONKE",
  "BOME",
  "SLERF",
  "MYRO",
  "SAMO",
  "WEN",
  "PENGU",
  "TRUMP",
  "MELANIA",
  "BRETT",
  "MOG",
  "TURBO",
  "NEIRO",
  "DOG",
  "MEME",
  "MEMECOIN",
  "WOJAK",
  "CHAD",
  "TOSHI",
  "USELESS",
  "AURA",
  "TROLL",
  "VINE",
  "CHILLGUY",
  "FWOG",
  "MICHI",
  "SIGMA",
  "MANEKI",
  "MOTHER",
  "DADDY",
  "BILLY",
  "RETARDIO",
  "LOCKIN",
  "HARAMBE",
  "COPE",
  "LOL",
  "FOXY",
  "NYAN",
  "CBUCKS",
]);

const ONDO_STOCK_SYMBOL_RE = /^[A-Z0-9]{2,8}on$/;
const XSTOCK_SYMBOL_RE = /^[A-Z0-9]{2,6}x$/;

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
  const upperSym = sym.toUpperCase();
  const nm = name.trim();
  const lowerTags = new Set((jupTags ?? []).map((t) => t.toLowerCase()));

  // 1. Wrapped BTC / ETH & well-known L1 / blue-chip bridged majors (exclude leveraged derivatives)
  const isLeveraged =
    LEVERAGED_DERIVATIVE_NAME_RE.test(nm) ||
    LEVERAGED_DERIVATIVE_SYM_RE.test(sym);
  if (
    !isLeveraged &&
    (WRAPPED_MAJOR_SYMBOL_RE.test(sym) || KNOWN_MAJOR_SYMBOLS.has(upperSym))
  ) {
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

  // 4. Tokenized equities / ETFs (xStocks, Ondo *on, Backed) & RWAs
  if (
    ONDO_STOCK_SYMBOL_RE.test(sym) ||
    /\b(xstock|ondo|prestock|tokenized\s+(stock|equity|etf)|etf\s*\(ondo\)|equity)\b/i.test(
      nm,
    ) ||
    (XSTOCK_SYMBOL_RE.test(sym) && /\b(stock|etf|inc\.?|corp\.?|holdings)\b/i.test(nm))
  ) {
    return /\b(reinsurance|treasury|bond|gold|silver|credit|money market)\b/i.test(nm)
      ? ["rwas"]
      : ["stocks"];
  }

  if (
    /\b(securitize|secz)\b/i.test(`${sym} ${nm}`)
  ) {
    return ["rwas", "stocks"];
  }

  if (
    /\b(treasury|t-bill|tokenized\s+(reinsurance|gold|silver|bond|credit)|liquidstone|money market|blackrock|apollo|vaneck|superstate|centrifuge|securitize|spiko|matrixdock|pax gold|tether gold|hastra|vnxau|digital gold)\b/i.test(
      nm,
    ) ||
    /^(XAUM|DGLD|VNXAU|XAUT0?|PAXG|SMB)$/i.test(sym)
  ) {
    return ["rwas"];
  }

  // 5. AI & DePIN infrastructure / agent tokens
  if (
    /\b(ai|a\.i\.|artificial intelligence|neural|agent|agents|llm|compute|gpu|inference|robotics|model)\b/i.test(
      nm,
    ) ||
    /(^ai|ai$)/i.test(sym)
  ) {
    return ["ai"];
  }
  if (
    /\b(depin|wireless|iot|mapping|bandwidth|storage|decentralized physical|sensors|telemetry|telecom)\b/i.test(
      nm,
    )
  ) {
    return ["depin"];
  }

  // 6. Perpetuals & derivatives tokens
  if (/\b(perp|perps|perpetual|derivatives|futures|leverage)\b/i.test(nm)) {
    return ["perps"];
  }

  // 7. Canonical memes & Pump.fun / Bonk / Moonshot launchpad community memes
  const isMemeLaunchpad =
    mint.endsWith("pump") ||
    mint.endsWith("bonk") ||
    lowerTags.has("moonshot") ||
    (lowerTags.has("launchpad") && lowerTags.has("moonshot-verified"));
  if (
    KNOWN_MEME_SYMBOLS.has(upperSym) ||
    (isMemeLaunchpad && !/\b(ai|agent|protocol|finance|network|swap|dao)\b/i.test(nm)) ||
    /\b(inu|doge|pepe|shiba|cat|frog|meme|wojak|wif|bonk|coin of|moon)\b/i.test(nm)
  ) {
    return ["memes"];
  }

  // 8. DeFi / protocol / infrastructure tokens
  if (
    /\b(swap|dex|finance|protocol|lend|lending|yield|vault|bridge|oracle|network|chain|layer|rollup|liquidity|stake|staking|dao|governance|exchange|capital|labs|game|gaming|pay|payments|wallet|studio|world|meta|cloud|data)\b/i.test(
      nm,
    )
  ) {
    return ["defi"];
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
