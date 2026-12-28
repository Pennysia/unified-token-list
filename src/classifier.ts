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
  /^(w|cb|t|z|s|l|f|uni|solv|gt|21|x|so)?(btc|eth)$/i;
const KNOWN_ETH_LST_SYMBOLS = new Set([
  "STETH",
  "WSTETH",
  "CBETH",
  "RETH",
  "WEETH",
  "EZETH",
  "METH",
  "RSETH",
  "SFRXETH",
  "SWETH",
  "OSETH",
]);
const LEVERAGED_DERIVATIVE_NAME_RE =
  /\b(leveraged|2x|3x|short|inverse|bull|bear)\b/i;
const LEVERAGED_DERIVATIVE_SYM_RE = /(2l|2s|3l|3s)$/i;

/** Pure Layer-1, Layer-2 & canonical blue-chip network majors (no DeFi/AI/DePIN mixing). */
const KNOWN_MAJOR_SYMBOLS = new Set([
  "SOL",
  "WSOL",
  "BTC",
  "ETH",
  "AVAX",
  "WAVAX",
  "BNB",
  "WBNB",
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
  "ZEC",
  "HYPE",
  "ICP",
  "STX",
  "IMX",
  "VET",
  "ALGO",
  "XLM",
  "CC",
  "SOON",
  "CHZ",
]);

/** DeFi blue-chip & protocol tokens (DEXs, lending, oracles, yield, perps). */
const KNOWN_DEFI_SYMBOLS = new Set([
  "LINK",
  "AAVE",
  "UNI",
  "ENA",
  "LDO",
  "MKR",
  "SKY",
  "ONDO",
  "CAKE",
  "CRV",
  "COMP",
  "SNX",
  "SUSHI",
  "PENDLE",
  "GMX",
  "DYDX",
  "JUP",
  "RAY",
  "ORCA",
  "KMNO",
  "MET",
  "PYTH",
  "JLP",
  "DRIFT",
  "JTO",
  "MPLX",
  "DBR",
  "ORE",
  "WLFI",
  "BORG",
  "BAT",
  "MORPHO",
  "EIGEN",
  "ETHFI",
  "SPK",
  "SYRUP",
  "USUAL",
  "AERO",
  "FLUID",
]);

/** AI compute, model, data & agent ecosystem tokens. */
const KNOWN_AI_SYMBOLS = new Set([
  "RNDR",
  "RENDER",
  "TAO",
  "FET",
  "VIRTUAL",
  "AI16Z",
  "ARC",
  "ZEREBRO",
  "GRIFFAIN",
  "SWARMS",
  "PIPPIN",
  "ACT",
  "NOS",
  "GRASS",
  "IO",
  "AIXBT",
  "OLAS",
  "ARKM",
  "WLD",
  "ASI",
  "AGIX",
  "OCEAN",
  "NMR",
  "TRAC",
  "PHA",
]);

/** Decentralized physical infrastructure (DePIN) tokens. */
const KNOWN_DEPIN_SYMBOLS = new Set([
  "FIL",
  "GRT",
  "HNT",
  "MOBILE",
  "IOT",
  "AKT",
  "AR",
  "SHDW",
  "HONEY",
  "SKR",
  "DIMO",
  "GEOD",
  "ANKR",
  "LPT",
  "POKT",
  "STORJ",
  "FLUX",
  "THETA",
]);

/** Tokenized ETFs, treasury funds, and precious metals that belong in RWAs (Funds & Gold), not individual Stocks. */
const KNOWN_RWA_FUND_OR_METAL_SYMBOLS = new Set([
  "SPYX",
  "QQQX",
  "SPY",
  "QQQ",
  "SPYON",
  "QQQON",
  "IVVON",
  "TLTON",
  "SGOVON",
  "AGGON",
  "IEFAON",
  "MAG7XON",
  "BLKGRWON",
  "BRAINON",
  "GLDX",
  "SLVX",
  "SLVON",
  "PAXG",
  "XAUT",
  "XAUT0",
  "XAUM",
  "DGLD",
  "VNXAU",
  "BUIDL",
  "USYC",
  "OUSG",
  "USTB",
  "JAAA",
  "DEJAAA",
  "VBILL",
  "ACRED",
  "HINC",
  "SMB",
]);

const KNOWN_MEME_SYMBOLS = new Set([
  "PEPE",
  "SHIB",
  "DOGE",
  "FLOKI",
  "BONK",
  "WIF",
  "PUMP",
  "JELLYJELLY",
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
const MEME_NAME_RE = /\b(inu|doge|pepe|shiba|dogwif|meme|wojak)\b/i;

function isMemeNamedToken(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return MEME_NAME_RE.test(lower) || lower.includes("cat in a");
}

/** Canonical 8-category primary market taxonomy shared across Pennysia products (core-first order). */
export const PRIMARY_MARKET_CATEGORIES = [
  "majors",
  "stable",
  "stock",
  "rwa",
  "staking",
  "defi",
  "ai",
  "meme",
] as const;

export type PrimaryMarketCategory = (typeof PRIMARY_MARKET_CATEGORIES)[number];

/**
 * Resolves a token's single primary market category from its curated `lists` and identity.
 * Ensures exchange-grade separation: Majors (L1/blue-chip), DeFi, Stablecoins, Stocks,
 * Funds & Gold (RWAs/ETFs/metals), Staking (LSTs), AI & DePIN, and Memes.
 */
export function resolvePrimaryCategory(input: {
  symbol: string;
  name?: string;
  lists?: readonly CuratedListId[];
}): PrimaryMarketCategory {
  const upperSym = input.symbol.trim().toUpperCase();
  const nm = (input.name ?? "").trim();
  const lists = new Set<CuratedListId>(input.lists ?? []);

  if (upperSym === "SOL" || upperSym === "WSOL") return "majors";
  if (lists.has("stablecoins")) return "stable";
  if (lists.has("lsts") || KNOWN_ETH_LST_SYMBOLS.has(upperSym)) return "staking";

  const isMemeNamed = isMemeNamedToken(nm);
  const isRwaFundOrMetal =
    KNOWN_RWA_FUND_OR_METAL_SYMBOLS.has(upperSym) ||
    (!isMemeNamed &&
      !lists.has("memes") &&
      /\b(etf|index fund|treasury|t-bill|money market|reinsurance|bond|credit|gold|silver)\b/i.test(
        nm,
      ));

  if (lists.has("stocks")) {
    return isRwaFundOrMetal ? "rwa" : "stock";
  }
  if (lists.has("rwas") || isRwaFundOrMetal) return "rwa";
  if (lists.has("memes") || KNOWN_MEME_SYMBOLS.has(upperSym) || isMemeNamed) return "meme";
  if (
    lists.has("ai") ||
    lists.has("depin") ||
    KNOWN_AI_SYMBOLS.has(upperSym) ||
    KNOWN_DEPIN_SYMBOLS.has(upperSym)
  ) {
    return "ai";
  }
  if (lists.has("defi") || KNOWN_DEFI_SYMBOLS.has(upperSym)) {
    return upperSym === "HYPE" ? "majors" : "defi";
  }
  if (
    lists.has("majors") ||
    WRAPPED_MAJOR_SYMBOL_RE.test(input.symbol.trim()) ||
    KNOWN_MAJOR_SYMBOLS.has(upperSym)
  ) {
    return "majors";
  }
  return "defi";
}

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

  // 1. Liquid-staked ETH / canonical ETH LSTs before wrapped major check
  if (KNOWN_ETH_LST_SYMBOLS.has(upperSym)) {
    return ["lsts"];
  }

  // 2. Wrapped BTC / ETH & well-known L1 / blue-chip network majors (exclude leveraged derivatives)
  const isLeveraged =
    LEVERAGED_DERIVATIVE_NAME_RE.test(nm) ||
    LEVERAGED_DERIVATIVE_SYM_RE.test(sym);
  if (
    !isLeveraged &&
    (WRAPPED_MAJOR_SYMBOL_RE.test(sym) || KNOWN_MAJOR_SYMBOLS.has(upperSym))
  ) {
    return ["majors"];
  }

  // 3. Explicit blue-chip DeFi, AI & DePIN sector registries
  if (KNOWN_DEFI_SYMBOLS.has(upperSym)) {
    return ["defi"];
  }
  if (KNOWN_AI_SYMBOLS.has(upperSym)) {
    return ["ai"];
  }
  if (KNOWN_DEPIN_SYMBOLS.has(upperSym)) {
    return ["depin"];
  }

  const isMemeNamed = isMemeNamedToken(nm);

  // 4. Yield-bearing / fiat-referenced stablecoins trading near fiat par
  if (
    !isMemeNamed &&
    priceUsd !== null &&
    priceUsd >= 0.7 &&
    priceUsd <= 1.4 &&
    isFiatLikeNameOrSymbol(sym, nm)
  ) {
    return ["stablecoins"];
  }

  // 5. Liquid staked SOL tokens (verified *SOL symbols with realistic SOL price)
  if (
    !isMemeNamed &&
    sym.length >= 4 &&
    /sol$/i.test(sym) &&
    priceUsd !== null &&
    priceUsd >= 25 &&
    /(staked|sol|lst|liquid)/i.test(nm)
  ) {
    return ["lsts"];
  }

  // 6. Tokenized ETFs, treasury funds, commodities (RWAs) vs individual equities (Stocks)
  const isFundOrCommodity =
    KNOWN_RWA_FUND_OR_METAL_SYMBOLS.has(upperSym) ||
    (!isMemeNamed &&
      /\b(etf|index fund|reinsurance|treasury|t-bill|bond|gold|silver|credit|money market|liquidstone|blackrock|apollo|vaneck|superstate|centrifuge|spiko|matrixdock|pax gold|tether gold|hastra|vnxau|digital gold)\b/i.test(
        nm,
      ));

  if (isFundOrCommodity) {
    return ["rwas"];
  }

  if (
    ONDO_STOCK_SYMBOL_RE.test(sym) ||
    /\b(xstock|ondo|prestock|tokenized\s+(stock|equity)|equity)\b/i.test(nm) ||
    (XSTOCK_SYMBOL_RE.test(sym) && /\b(stock|inc\.?|corp\.?|holdings)\b/i.test(nm))
  ) {
    return ["stocks"];
  }

  if (/\b(securitize|secz)\b/i.test(`${sym} ${nm}`)) {
    return ["rwas", "stocks"];
  }

  // 7. AI & DePIN infrastructure / agent tokens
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

  // 8. Perpetuals & derivatives tokens
  if (/\b(perp|perps|perpetual|derivatives|futures|leverage)\b/i.test(nm)) {
    return ["perps"];
  }

  // 9. Canonical memes & Pump.fun / Bonk / Moonshot launchpad community memes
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

  // 10. DeFi / protocol / infrastructure tokens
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
