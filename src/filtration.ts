import {
  SOL_NATIVE_MINT,
  type CuratedListId,
  type CuratedSeedToken,
  type PipelineStats,
  type TokenAdvisory,
  type TokenIssuer,
  type TokenOrigin,
  type TokenRiskFlag,
  type TokenTrustTier,
} from "./types.js";

/**
 * Independent Solana admission sources (excluding enrichment-only CoinGecko).
 */
export const ADMISSION_SOURCE_IDS = new Set<string>([
  "pennysia",
  "kv-override",
  "tokens.xyz",
  "jupiter",
  "sanctum",
  "raydium",
  "orca",
]);

/**
 * Core high-value Solana symbols protected against single-source or launchpad
 * ticker spoofing (impersonation). Any mint claiming these symbols must either
 * match the canonical curated mint or be corroborated by >= 2 independent
 * institutional registries (and never solely a permissionless launchpad).
 */
export function buildProtectedSymbolMap(
  seedTokens: readonly CuratedSeedToken[],
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const token of seedTokens) {
    const key = token.symbol.trim().toUpperCase();
    if (key.length < 2) continue;
    let allowed = map.get(key);
    if (!allowed) {
      allowed = new Set<string>();
      map.set(key, allowed);
    }
    allowed.add(token.mint);
  }
  return map;
}

export interface SymbolImpersonationInput {
  mint: string;
  symbol: string;
  isCoreCurated: boolean;
  hasTokensXyz: boolean;
  isLaunchpadOnly: boolean;
  admissionSourceCount: number;
  protectedSymbols: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * Returns true if a candidate token is attempting to impersonate a protected
 * canonical Solana symbol with an uncorroborated mint address.
 */
export function isSymbolImpersonation(input: SymbolImpersonationInput): boolean {
  if (input.isCoreCurated) return false;
  const key = input.symbol.trim().toUpperCase();
  const canonicalMints = input.protectedSymbols.get(key);
  if (!canonicalMints) return false;
  if (canonicalMints.has(input.mint)) return false;

  // Permissionless launchpad tokens can NEVER claim a protected canonical symbol
  if (input.isLaunchpadOnly) return true;

  // Institutional tokens.xyz or >= 2 independent registries (e.g. Jupiter + Raydium/Orca/Sanctum)
  // may legitimately list a second wrapped variant (e.g. different bridge wrapper)
  if (input.hasTokensXyz || input.admissionSourceCount >= 2) {
    return false;
  }

  return true;
}

/**
 * Computes percentage divergence between two positive observed USD prices.
 * Returns null if either price is missing/non-positive or divergence <= thresholdPct.
 */
export function computePriceDivergencePct(
  priceA: number | null,
  priceB: number | null,
  thresholdPct = 15,
): number | null {
  if (
    priceA === null ||
    priceB === null ||
    !Number.isFinite(priceA) ||
    !Number.isFinite(priceB) ||
    priceA <= 0 ||
    priceB <= 0
  ) {
    return null;
  }
  const mid = (priceA + priceB) / 2;
  const pct = (Math.abs(priceA - priceB) / mid) * 100;
  return pct > thresholdPct ? Number(pct.toFixed(2)) : null;
}

/**
 * Assigns a deterministic transparency trust tier to every published token.
 */
export function computeTrustTier(input: {
  advisory: TokenAdvisory;
  isCoreCurated: boolean;
  isLaunchpadOnly: boolean;
  sources: readonly string[];
}): TokenTrustTier {
  if (input.advisory === "flagged") {
    return "flagged";
  }
  if (input.isCoreCurated) {
    return "core-curated";
  }
  if (input.isLaunchpadOnly) {
    return "launchpad-graduated";
  }
  let externalAdmissionCount = 0;
  for (const s of input.sources) {
    if (
      s === "tokens.xyz" ||
      s === "jupiter" ||
      s === "sanctum" ||
      s === "raydium" ||
      s === "orca" ||
      s === "backpack" ||
      s === "sunrise"
    ) {
      externalAdmissionCount += 1;
    }
  }
  if (externalAdmissionCount >= 2) {
    return "multi-source";
  }
  return "active-verified";
}

export interface RiskFlagEvaluationInput {
  advisory: TokenAdvisory;
  mintAuthorityRevoked: boolean | null;
  freezeAuthorityRevoked: boolean | null;
  organicScore: number | null;
  topHoldersPct: number | null;
  devBalancePct: number | null;
  liquidityUsd: number | null;
  sellVolume24hUsd: number | null;
  numSells24h: number | null;
  priceDivergencePct: number | null;
  rpcVerified: boolean | null;
  metadataMutable: boolean | null;
  graduatedPool: string | null;
  rugcheckScore?: number | null;
  lpLockedPct?: number | null;
  roundtripSellable?: boolean | null;
  expectedIssuerAuthority?: boolean;
  admissionSourceCount: number;
  isCoreCurated: boolean;
}

interface RegulatedIssuerMatcher {
  re: RegExp;
  id: string;
  name: string;
  label: string;
  isMintRedeem?: boolean;
}

const REGULATED_ISSUER_MATCHERS: ReadonlyArray<RegulatedIssuerMatcher> = [
  { re: /\b(apollo|acred)\b/i, id: "apollo", name: "Apollo", label: "Apollo / Securitize (Institutional RWA)", isMintRedeem: true },
  { re: /\b(neuberger|hinc)\b/i, id: "neuberger-berman", name: "Neuberger Berman", label: "Neuberger Berman / Securitize (Institutional RWA)", isMintRedeem: true },
  { re: /\b(blackrock|buidl)\b/i, id: "blackrock", name: "BlackRock", label: "BlackRock / Securitize (Institutional RWA)", isMintRedeem: true },
  { re: /\b(securitize|secz)\b/i, id: "securitize", name: "Securitize", label: "Securitize (Institutional RWA & Tokenized Equity)", isMintRedeem: true },
  { re: /\b(hashnote|usyc)\b/i, id: "circle", name: "Circle", label: "Circle / Hashnote (Institutional RWA)", isMintRedeem: true },
  { re: /\b(circle|usdc|eurc)\b/i, id: "circle", name: "Circle", label: "Circle (Regulated Issuer)" },
  { re: /\b(tether|usdt|xaut)\b/i, id: "tether", name: "Tether", label: "Tether (Regulated Issuer)" },
  { re: /\b(paxos|pyusd|usdg|pax gold|paxg)\b/i, id: "paxos", name: "Paxos", label: "Paxos (Regulated Issuer)" },
  { re: /\b(ondo|usdy|ousg)\b|\bon$/i, id: "ondo", name: "Ondo", label: "Ondo Global Markets (Issuer)" },
  { re: /\btessera\b|^t(?:spacex|kalshi|openai|anthropic|stripe|anduril)\b/i, id: "tessera", name: "Tessera", label: "Tessera (Tokenized Pre-IPO Equity)" },
  { re: /\brepublic\b|\bpreopai\b/i, id: "republic", name: "Republic", label: "Republic (Tokenized Pre-IPO Equity)" },
  { re: /\bprestocks?\b/i, id: "prestocks", name: "PreStocks", label: "PreStocks (Tokenized Pre-IPO Equity)" },
  { re: /\bshift\b|\b(tsl1s|tsl2l|sox3l|spx3l|spcx2s)\b/i, id: "shift", name: "Shift", label: "Shift (Leveraged Tokenized Equity)" },
  { re: /\b(xstock|backed)\b/i, id: "backed-xstocks", name: "Backed / xStocks", label: "Backed / xStocks (Tokenized Equity)" },
  { re: /\b(matrixdock|xaum)\b/i, id: "matrixdock", name: "Matrixdock", label: "Matrixdock (Tokenized Precious Metals)" },
  { re: /\b(vnxau|vnx|vchf|vgbp|veur)\b/i, id: "vnx", name: "VNX", label: "VNX (Regulated European RWA & Gold)" },
  { re: /\bdgld\b|\bdigital gold\b/i, id: "digital-gold", name: "Digital Gold", label: "Digital Gold (Tokenized Gold)" },
  { re: /\boro\b|^gold\s+gold$/i, id: "oro", name: "Oro", label: "Oro (Tokenized Gold on Solana)" },
  { re: /\b(superstate|ustb)\b/i, id: "superstate", name: "Superstate", label: "Superstate (Institutional RWA)", isMintRedeem: true },
  { re: /\b(centrifuge|anemoy|janus|jaaa)\b/i, id: "centrifuge", name: "Centrifuge", label: "Centrifuge / Anemoy (Institutional RWA)", isMintRedeem: true },
  { re: /\b(hastra|wylds|prime)\b/i, id: "hastra", name: "Hastra", label: "Hastra (Institutional RWA)", isMintRedeem: true },
  { re: /\b(onre|onyc)\b/i, id: "onre", name: "OnRe", label: "OnRe (Tokenized Reinsurance)" },
  { re: /\b(re protocol|reusd|re-protocol)\b/i, id: "re-protocol", name: "Re Protocol", label: "Re Protocol (Tokenized Reinsurance)" },
  { re: /\b(wrappedm|by m0|kast dollar)\b|^(wm|usdk)\b/i, id: "m0", name: "M0", label: "M0 Protocol (Institutional Stablecoin Infrastructure)" },
  { re: /\b(sofiusd|sofid|sofi bank)\b/i, id: "sofi", name: "SoFi Bank", label: "SoFi Bank, N.A. (Regulated U.S. Bank Stablecoin)" },
  { re: /\b(usdbridge|squads usd|takenos usd|squsd)\b|^(usdb|tako)\b/i, id: "bridge-xyz", name: "Bridge (Stripe)", label: "Bridge Open Issuance (Stripe)" },
  { re: /\b(coinflow usd|cfusd)\b/i, id: "brale", name: "Brale", label: "Brale Regulated Stablecoin Issuance" },
  { re: /\b(nopal|nest|liquidstone)\b/i, id: "nest", name: "Nest", label: "Nest / BlackOpal (Institutional RWA)", isMintRedeem: true },
  { re: /\b(otfy|obligate)\b/i, id: "obligate", name: "Obligate", label: "Obligate (Tokenized Trade Finance)", isMintRedeem: true },
  { re: /\b(societe generale|eurcv|coinvertible)\b/i, id: "sg-forge", name: "SG-FORGE", label: "SG-FORGE (Regulated Euro Issuer)" },
  { re: /\b(agora|ausd)\b/i, id: "agora", name: "Agora", label: "Agora (Regulated Stablecoin)" },
  { re: /\b(perena|usd\*)\b/i, id: "perena", name: "Perena", label: "Perena Numeraire (Stablecoin)" },
  { re: /\b(sky|usds)\b/i, id: "sky", name: "Sky", label: "Sky (Decentralized Issuer)" },
  { re: /\b(ethena|usde|susde)\b/i, id: "ethena", name: "Ethena", label: "Ethena (Synthetic Dollar Issuer)" },
  { re: /\b(world liberty|wlfi|usd1)\b/i, id: "wlfi", name: "WLFI", label: "World Liberty Financial (Issuer)" },
  { re: /\b(vaneck|vbill)\b/i, id: "vaneck", name: "VanEck", label: "VanEck (Institutional RWA)", isMintRedeem: true },
  { re: /\b(first digital|fdusd)\b/i, id: "first-digital", name: "First Digital", label: "First Digital (Regulated Issuer)" },
  { re: /\bpaypal\b/i, id: "paxos", name: "Paxos", label: "Paxos / PayPal (Regulated Issuer)" },
];

const BRIDGED_ASSET_MATCHERS: ReadonlyArray<{ re: RegExp; id: string; name: string; label: string }> = [
  { re: /\(portal\)|wormhole/i, id: "wormhole", name: "Wormhole", label: "Wormhole Portal Bridge" },
  { re: /\bcoinbase\b|^cbbtc$|^cbeth$/i, id: "coinbase", name: "Coinbase", label: "Coinbase Wrapped Asset" },
  { re: /\bthreshold\b|^tbtc$/i, id: "threshold", name: "Threshold", label: "Threshold Network Bridge" },
  { re: /\bzeus\b|^zbtc$/i, id: "zeus", name: "Zeus Network", label: "Zeus Network Bridge" },
  { re: /\b(wrapped|bridged|canonical|layerzero|oft|cctp)\b/i, id: "bridge", name: "Canonical Bridge", label: "Cross-Chain Canonical Bridge" },
];

const CANONICAL_BRIDGED_MINTS: ReadonlyMap<
  string,
  { id: string; name: string; label: string; detail: string }
> = new Map([
  [
    "LinkhB3afbBKb2EQQu7s7umdZceV3wcvAUJhQAfQ23L",
    {
      id: "ccip",
      name: "Chainlink CCIP",
      label: "Chainlink CCIP Bridge (Ethereum)",
      detail: "Canonical Chainlink (LINK) bridged from Ethereum via Chainlink CCIP",
    },
  ],
  [
    "A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS",
    {
      id: "omnibridge",
      name: "OmniBridge",
      label: "OmniBridge (Zcash)",
      detail: "Canonical Zcash (ZEC) bridged to Solana via OmniBridge",
    },
  ],
  [
    "9fQdbtgJDvBXAX9QefbsSXBiEzMsv79ve4Lj7cbJeh2M",
    {
      id: "layerzero",
      name: "LayerZero",
      label: "LayerZero OFT (Canton)",
      detail: "Canton Coin (CC) bridged to Solana via LayerZero OFT",
    },
  ],
  [
    "GThUuvC3NMqgJbu5PKCa1NnrPFSPwQehRjt656p4JTub",
    {
      id: "layerzero",
      name: "LayerZero",
      label: "LayerZero OFT (GateChain)",
      detail: "GateToken (GT) bridged to Solana via LayerZero OFT",
    },
  ],
  [
    "PEPEqnuuCDbBC89p1u9vpnP1KQ2oj1xTcQBsjt9X55m",
    {
      id: "bridge",
      name: "Canonical Bridge",
      label: "Cross-Chain Bridge (Ethereum)",
      detail: "Ethereum PEPE bridged to Solana",
    },
  ],
]);

const LST_POOL_MATCHERS: ReadonlyArray<{ re: RegExp; id: string; name: string }> = [
  { re: /\bjitosol\b|\bjito\b/i, id: "jito", name: "Jito" },
  { re: /\bmsol\b|\bmarinade\b/i, id: "marinade", name: "Marinade" },
  { re: /\bbnsol\b|\bbinance\b/i, id: "binance", name: "Binance" },
  { re: /\bbbsol\b|\bbybit\b/i, id: "bybit", name: "Bybit" },
  { re: /\bdsol\b|\bdrift\b/i, id: "drift", name: "Drift" },
];

const LAUNCHPAD_ORIGIN_META: Record<string, { id: string; name: string; label: string }> = {
  "pump.fun": { id: "pump-fun", name: "Pump.fun", label: "Pump.fun -> PumpSwap" },
  "raydium-launchlab": { id: "raydium-launchlab", name: "Raydium LaunchLab", label: "Raydium LaunchLab -> CPMM" },
  "met-dbc": { id: "met-dbc", name: "Meteora DBC", label: "Meteora DBC -> DAMM v2" },
  "letsbonk.fun": { id: "letsbonk-fun", name: "LetsBonk.fun", label: "LetsBonk.fun -> Raydium" },
  metadao: { id: "metadao", name: "MetaDAO", label: "MetaDAO Futarchy AMM" },
  moonshot: { id: "moonshot", name: "Moonshot", label: "Moonshot Launchpad" },
  "jup-studio": { id: "jup-studio", name: "Jupiter Studio", label: "Jupiter Studio -> Meteora" },
  believe: { id: "believe", name: "Believe", label: "Believe Launchpad" },
  bags: { id: "bags", name: "Bags", label: "Bags Launchpad" },
  "daos-fun": { id: "daos-fun", name: "daos.fun", label: "daos.fun Launchpad" },
  stonkfun: { id: "stonkfun", name: "StonkFun", label: "StonkFun Launchpad" },
};

const WEEKDAY_EQUITY_TAGS = new Set([
  "stocks",
  "xstocks",
  "equities",
  "ondo",
  "prestocks",
  "shift",
  "tessera",
  "pre-ipo",
]);

const COMMODITY_ASSET_RE =
  /\b(gold|xau|xaum|xaut0?|paxg|dgld|vnxau|gldx|gldon|iauon|gdx|kau|silver|xag|slvx|slvon|silon|kag|agon|oil|brent|crude|usoon|usox|bnoon|xopx|oihon|copper|cperon|copx|copxon|copxx|sccoon|platinum|palladium|pplt|pplton|ppltx|pall|pallon|pallx|uranium|urax|urnmx|nlrx|commodity|commodities|dbcon|ftgcon)\b/i;

const PHYSICAL_24_7_COMMODITY_SYMS = new Set([
  "PAXG",
  "XAUT",
  "XAUT0",
  "XAUM",
  "DGLD",
  "VNXAU",
  "GOLD",
  "KAU",
  "KAG",
]);

const ORO_CANONICAL_GOLD_MINT = "GoLDppdjB1vDTPSGxyMJFqdnj134yH6Prg9eqsGDiw6A";

/**
 * Identifies tokenized physical precious metals and commodity ETFs/equities
 * while strictly excluding meme tokens that happen to contain metal/energy words.
 */
export function isCommodityAsset(input: {
  symbol: string;
  name: string;
  lists: readonly CuratedListId[];
  jupTags?: readonly string[];
}): boolean {
  const hasCommodityTag = Boolean(
    input.jupTags?.some((t) => {
      const low = t.toLowerCase();
      return low === "commodities" || low === "rwa";
    }),
  );
  if (
    !input.lists.includes("rwas") &&
    !input.lists.includes("stocks") &&
    !hasCommodityTag
  ) {
    return false;
  }
  return COMMODITY_ASSET_RE.test(`${input.symbol} ${input.name}`);
}

/**
 * Identifies tokenized equities, ETFs, PreStocks, leveraged stocks, and tokenized
 * commodity ETFs that follow traditional Mon-Fri market hours (primary liquidity pauses
 * on weekends and market holidays). 24/7 physical gold/silver tokens remain 24/7 unless
 * listed as a stock/ETF.
 */
export function isWeekdayMarketHoursAsset(input: {
  symbol: string;
  name: string;
  lists: readonly CuratedListId[];
  jupTags?: readonly string[];
  isBackpackEquity?: boolean;
  isSunriseEquity?: boolean;
}): boolean {
  if (
    input.lists.includes("stocks") ||
    input.isBackpackEquity === true ||
    input.isSunriseEquity === true
  ) {
    return true;
  }
  if (input.jupTags) {
    for (const tag of input.jupTags) {
      if (WEEKDAY_EQUITY_TAGS.has(tag.toLowerCase())) {
        return true;
      }
    }
  }
  if (
    isCommodityAsset(input) &&
    !PHYSICAL_24_7_COMMODITY_SYMS.has(input.symbol.trim().toUpperCase())
  ) {
    return true;
  }
  return false;
}

/**
 * Classifies a token's true on-chain origin separately from aggregator listings,
 * extracts its structured issuer/provider entity, and determines whether active
 * mint/freeze authority or mint/redeem settlement is expected for its asset type.
 */
export function classifyTokenOrigin(input: {
  mint: string;
  symbol: string;
  name: string;
  lists: readonly CuratedListId[];
  sources: readonly string[];
  launchpad: string | null;
  isBackpackEquity?: boolean;
  sunriseOriginChain?: string | null;
  sunriseBridgeRoute?: string | null;
}): {
  origin: TokenOrigin;
  issuer: TokenIssuer | null;
  expectedIssuerAuthority: boolean;
  authorityContext: string | null;
  isMintRedeemRwa: boolean;
} {
  if (input.mint === SOL_NATIVE_MINT) {
    return {
      origin: {
        category: "native",
        label: "Native Solana",
        detail: "Native Layer 1 gas and staking token of the Solana network",
      },
      issuer: { id: "solana", name: "Solana", kind: "protocol" },
      expectedIssuerAuthority: false,
      authorityContext: "Protocol Native",
      isMintRedeemRwa: false,
    };
  }

  if (
    input.isBackpackEquity ||
    (input.sources.includes("backpack") && input.symbol.toUpperCase().endsWith(".US"))
  ) {
    return {
      origin: {
        category: "regulated-issuer",
        label: "Backpack Securities",
        detail: "Tokenized US equity or ETF issued on Solana via Backpack Securities",
      },
      issuer: { id: "backpack-securities", name: "Backpack Securities", kind: "issuer" },
      expectedIssuerAuthority: true,
      authorityContext: "Regulated Issuer",
      isMintRedeemRwa: false,
    };
  }

  if (input.sunriseOriginChain || input.sunriseBridgeRoute) {
    const chain = input.sunriseOriginChain?.trim() || null;
    const bridge = input.sunriseBridgeRoute?.trim() || "Wormhole NTT";
    if (chain && chain.toLowerCase() !== "solana") {
      return {
        origin: {
          category: "bridged-asset",
          label: `Sunrise / ${bridge} (${chain})`,
          detail: `Canonical Solana gateway mint bridged from ${chain} via Sunrise`,
        },
        issuer: { id: "sunrise", name: "Sunrise", kind: "bridge" },
        expectedIssuerAuthority: true,
        authorityContext: "Bridge Custodian",
        isMintRedeemRwa: false,
      };
    }
    if (chain?.toLowerCase() === "solana" && input.symbol.toUpperCase() === "SPCX") {
      return {
        origin: {
          category: "regulated-issuer",
          label: "Backpack Securities / Sunrise",
          detail: "Tokenized equity issued on Solana via Backpack Securities and Sunrise",
        },
        issuer: { id: "backpack-securities", name: "Backpack Securities", kind: "issuer" },
        expectedIssuerAuthority: true,
        authorityContext: "Regulated Issuer",
        isMintRedeemRwa: false,
      };
    }
  }

  const combined = `${input.symbol} ${input.name}`;

  if (input.lists.includes("lsts") || input.sources.includes("sanctum")) {
    let lstIssuer: TokenIssuer = { id: "sanctum", name: "Sanctum", kind: "lst-pool" };
    for (const m of LST_POOL_MATCHERS) {
      if (m.re.test(combined)) {
        lstIssuer = { id: m.id, name: m.name, kind: "lst-pool" };
        break;
      }
    }
    return {
      origin: {
        category: "stake-pool-lst",
        label: "Solana Stake Pool LST",
        detail: input.sources.includes("sanctum")
          ? "Sanctum-verified Solana stake pool program mint"
          : "Program-controlled liquid staking token",
      },
      issuer: lstIssuer,
      expectedIssuerAuthority: true,
      authorityContext: "Stake Pool Program",
      isMintRedeemRwa: false,
    };
  }

  const canonicalBridge = CANONICAL_BRIDGED_MINTS.get(input.mint);
  if (canonicalBridge) {
    return {
      origin: {
        category: "bridged-asset",
        label: canonicalBridge.label,
        detail: canonicalBridge.detail,
      },
      issuer: { id: canonicalBridge.id, name: canonicalBridge.name, kind: "bridge" },
      expectedIssuerAuthority: true,
      authorityContext: "Bridge Custodian",
      isMintRedeemRwa: false,
    };
  }

  if (input.mint === ORO_CANONICAL_GOLD_MINT) {
    return {
      origin: {
        category: "regulated-issuer",
        label: "Oro (Tokenized Gold on Solana)",
        detail: "Vaulted physical gold token issued on Solana via Oro",
      },
      issuer: { id: "oro", name: "Oro", kind: "issuer" },
      expectedIssuerAuthority: true,
      authorityContext: "Regulated Issuer",
      isMintRedeemRwa: false,
    };
  }

  if (
    (input.lists.includes("stocks") || input.lists.includes("rwas")) &&
    /^[A-Z0-9]{2,8}on$/.test(input.symbol.trim())
  ) {
    return {
      origin: {
        category: "regulated-issuer",
        label: "Ondo Global Markets (Issuer)",
        detail: "Issuer-managed settlement, RWA, or tokenized equity mint",
      },
      issuer: { id: "ondo", name: "Ondo", kind: "issuer" },
      expectedIssuerAuthority: true,
      authorityContext: "Regulated Issuer",
      isMintRedeemRwa: false,
    };
  }

  // Never classify pure launchpad/memecoin tokens as regulated institutional issuers
  // on generic English substrings (e.g. "prime", "nest", "sky", "circle", "shift", "on$").
  const isPureLaunchpad =
    Boolean(input.launchpad) &&
    !input.sources.includes("pennysia") &&
    !input.sources.includes("tokens.xyz") &&
    !input.lists.includes("rwas") &&
    !input.lists.includes("stocks") &&
    !input.lists.includes("stablecoins");

  if (!isPureLaunchpad) {
    for (const matcher of REGULATED_ISSUER_MATCHERS) {
      if (matcher.re.test(combined)) {
        return {
          origin: {
            category: "regulated-issuer",
            label: matcher.label,
            detail: "Issuer-managed settlement, RWA, or tokenized equity mint",
          },
          issuer: { id: matcher.id, name: matcher.name, kind: "issuer" },
          expectedIssuerAuthority: true,
          authorityContext: "Regulated Issuer",
          isMintRedeemRwa: Boolean(matcher.isMintRedeem),
        };
      }
    }
  }

  if (
    input.lists.includes("stablecoins") ||
    input.lists.includes("rwas") ||
    input.lists.includes("stocks")
  ) {
    return {
      origin: {
        category: "regulated-issuer",
        label: input.lists.includes("stocks")
          ? "Tokenized Equity / ETF Issuer"
          : input.lists.includes("rwas")
            ? "Institutional RWA Issuer"
            : "Fiat-Referenced Stablecoin Issuer",
        detail: "Mint and compliance authorities governed by the asset issuer",
      },
      issuer: null,
      expectedIssuerAuthority: true,
      authorityContext: "Asset Issuer",
      isMintRedeemRwa: false,
    };
  }

  for (const matcher of BRIDGED_ASSET_MATCHERS) {
    if (matcher.re.test(combined)) {
      return {
        origin: {
          category: "bridged-asset",
          label: matcher.label,
          detail: "Cross-chain bridge mint backed by locked origin-chain reserves",
        },
        issuer: { id: matcher.id, name: matcher.name, kind: "bridge" },
        expectedIssuerAuthority: true,
        authorityContext: "Bridge Custodian",
        isMintRedeemRwa: false,
      };
    }
  }

  const realLaunchpad =
    input.launchpad && input.launchpad !== "dex-native" ? input.launchpad : null;
  if (realLaunchpad || input.mint.endsWith("pump") || input.mint.endsWith("bonk")) {
    const lpKey =
      realLaunchpad ??
      (input.mint.endsWith("pump") ? "pump.fun" : "letsbonk.fun");
    const lpMeta = LAUNCHPAD_ORIGIN_META[lpKey];
    const lpLabel = lpMeta?.label ?? `${lpKey} Launchpad`;
    const lpIssuer: TokenIssuer = lpMeta
      ? { id: lpMeta.id, name: lpMeta.name, kind: "launchpad" }
      : { id: lpKey.replace(/[^a-z0-9]+/gi, "-").toLowerCase(), name: lpKey, kind: "launchpad" };
    return {
      origin: {
        category: "launchpad-graduated",
        label: lpLabel,
        detail: "Permissionless launchpad mint graduated to a Solana DEX pool",
      },
      issuer: lpIssuer,
      expectedIssuerAuthority: false,
      authorityContext: null,
      isMintRedeemRwa: false,
    };
  }

  return {
    origin: {
      category: "solana-protocol",
      label: "Solana Native Protocol / Community",
      detail: "Native Solana SPL or Token-2022 project mint",
    },
    issuer: null,
    expectedIssuerAuthority: false,
    authorityContext: null,
    isMintRedeemRwa: false,
  };
}

/**
 * Computes transparent, deterministic parameter & risk flags for UI display.
 * Surfaces both positive verification passes and concrete risk warnings without
 * ever guessing missing data.
 */
export function computeTokenRiskFlags(
  input: RiskFlagEvaluationInput,
): TokenRiskFlag[] {
  const flags: TokenRiskFlag[] = [];

  if (input.advisory === "flagged") {
    flags.push({
      code: "advisory_flagged",
      label: "Advisory Caution",
      severity: "critical",
    });
  }
  if (input.rpcVerified === true) {
    flags.push({
      code: "rpc_verified",
      label: "RPC Verified",
      severity: "pass",
    });
  }
  if (input.graduatedPool) {
    flags.push({
      code: "graduated_dex_pool",
      label: "Graduated DEX Pool",
      severity: "pass",
    });
  }
  if (
    input.mintAuthorityRevoked === true &&
    input.freezeAuthorityRevoked === true
  ) {
    flags.push({
      code: "authorities_revoked",
      label: "Authorities Revoked",
      severity: "pass",
    });
  } else {
    if (input.mintAuthorityRevoked === false) {
      flags.push({
        code: input.expectedIssuerAuthority
          ? "issuer_mint_authority"
          : "mint_authority_active",
        label: input.expectedIssuerAuthority
          ? "Issuer Mint Authority"
          : "Mint Authority Active",
        severity: "warn",
      });
    }
    if (input.freezeAuthorityRevoked === false) {
      flags.push({
        code: input.expectedIssuerAuthority
          ? "issuer_freeze_authority"
          : "freeze_authority_active",
        label: input.expectedIssuerAuthority
          ? "Issuer Freeze Authority"
          : "Active Freeze Authority (Non-Issuer)",
        severity: input.expectedIssuerAuthority ? "warn" : "critical",
      });
    }
  }
  if (input.roundtripSellable === true) {
    flags.push({
      code: "roundtrip_sellable",
      label: "Round-Trip Quote Verified",
      severity: "pass",
    });
  } else if (input.roundtripSellable === false) {
    flags.push({
      code: "roundtrip_failed",
      label: "Sell-Route Risk",
      severity: "critical",
    });
  }
  if (
    input.numSells24h !== null &&
    input.numSells24h >= 10 &&
    input.sellVolume24hUsd !== null &&
    input.sellVolume24hUsd > 0
  ) {
    flags.push({
      code: "two_sided_sellable",
      label: "Sellability Verified",
      severity: "pass",
    });
  }
  if (input.admissionSourceCount >= 2) {
    flags.push({
      code: "multi_source_corroborated",
      label: `${input.admissionSourceCount}-Source Corroborated`,
      severity: "pass",
    });
  }
  if (input.priceDivergencePct !== null && input.priceDivergencePct > 15) {
    flags.push({
      code: "price_divergence",
      label: `Feed Divergence (${input.priceDivergencePct.toFixed(1)}%)`,
      severity: "warn",
    });
  }
  if (input.topHoldersPct !== null && input.topHoldersPct > 30) {
    flags.push({
      code: "high_top10_concentration",
      label: `Top-10 Hold ${input.topHoldersPct.toFixed(1)}%`,
      severity: input.topHoldersPct > 50 ? "critical" : "warn",
    });
  }
  if (input.devBalancePct !== null && input.devBalancePct > 2) {
    flags.push({
      code: "high_dev_balance",
      label: `Dev Holds ${input.devBalancePct.toFixed(1)}%`,
      severity: input.devBalancePct > 5 ? "critical" : "warn",
    });
  }
  if (input.organicScore !== null && input.organicScore < 50) {
    flags.push({
      code: "low_organic_score",
      label: `Low Organic (${Math.round(input.organicScore)})`,
      severity: "warn",
    });
  }
  if (
    !input.isCoreCurated &&
    input.liquidityUsd !== null &&
    input.liquidityUsd < 10_000
  ) {
    flags.push({
      code: "low_liquidity",
      label: "Thin Liquidity (<$10K)",
      severity: "warn",
    });
  }
  if (input.metadataMutable === true) {
    flags.push({
      code: "metadata_mutable",
      label: "Mutable Metadata",
      severity: "warn",
    });
  }
  if (
    typeof input.rugcheckScore === "number" &&
    Number.isFinite(input.rugcheckScore)
  ) {
    const rounded = Math.round(input.rugcheckScore);
    if (rounded <= 45) {
      flags.push({
        code: "rugcheck_pass",
        label: `RugCheck Pass (${rounded}/100 risk)`,
        severity: "pass",
      });
    } else {
      flags.push({
        code: "rugcheck_warn",
        label: `RugCheck Risk (${rounded}/100)`,
        severity: rounded >= 70 ? "critical" : "warn",
      });
    }
  }
  if (
    typeof input.lpLockedPct === "number" &&
    Number.isFinite(input.lpLockedPct) &&
    input.lpLockedPct >= 80
  ) {
    flags.push({
      code: "lp_locked",
      label: `LP Locked ${Math.round(input.lpLockedPct)}%`,
      severity: "pass",
    });
  }

  return flags;
}

export function createEmptyPipelineStats(): PipelineStats {
  return {
    rawCandidates: 0,
    blocked: 0,
    deprecatedExcluded: 0,
    symbolImpersonationsBlocked: 0,
    dustOrUnpricedPruned: 0,
    launchpadEvaluated: 0,
    launchpadRejected: 0,
    launchpadAdmitted: 0,
    launchpadRejectionReasons: {},
    stalePricesOverridden: 0,
    priceDivergenceWarnings: 0,
    publishedTotal: 0,
    tierCounts: {
      "core-curated": 0,
      "multi-source": 0,
      "active-verified": 0,
      "launchpad-graduated": 0,
      flagged: 0,
    },
    sourceCounts: {
      pennysia: 0,
      "tokens.xyz": 0,
      jupiter: 0,
      sanctum: 0,
      raydium: 0,
      orca: 0,
      launchpads: 0,
      coingecko: 0,
    },
    rugcheckEvaluated: 0,
    rugcheckRejected: 0,
    singleVenuePromoted: 0,
    d1AutoVerified: 0,
    d1AuditedTotal: 0,
    venuesActive: [],
  };
}
