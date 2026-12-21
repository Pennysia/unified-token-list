import {
  SOL_NATIVE_MINT,
  type CuratedListId,
  type CuratedSeedToken,
  type PipelineStats,
  type TokenAdvisory,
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
      s === "orca"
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

const REGULATED_ISSUER_MATCHERS: ReadonlyArray<{ re: RegExp; label: string }> = [
  { re: /\b(circle|usdc|eurc)\b/i, label: "Circle (Regulated Issuer)" },
  { re: /\b(tether|usdt|xaut)\b/i, label: "Tether (Regulated Issuer)" },
  { re: /\b(paxos|pyusd|usdg|pax gold|paxg)\b/i, label: "Paxos (Regulated Issuer)" },
  { re: /\b(ondo|usdy|ousg)\b|\bon$/i, label: "Ondo Global Markets (Issuer)" },
  { re: /\b(xstock|backed|prestock)\b/i, label: "Backed / xStocks (Tokenized Equity)" },
  { re: /\b(blackrock|buidl|securitize)\b/i, label: "BlackRock / Securitize (Institutional RWA)" },
  { re: /\b(superstate|ustb)\b/i, label: "Superstate (Institutional RWA)" },
  { re: /\b(societe generale|eurcv|coinvertible)\b/i, label: "SG-FORGE (Regulated Euro Issuer)" },
  { re: /\b(agora|ausd)\b/i, label: "Agora (Regulated Stablecoin)" },
  { re: /\b(perena|usd\*)\b/i, label: "Perena Numeraire (Stablecoin)" },
  { re: /\b(apollo|acred|vaneck|vbill|janus|jaaa|hashnote|usyc|sky|usds|ethena|usde|susde|first digital|fdusd|world liberty|usd1|paypal)\b/i, label: "Regulated / Institutional Issuer" },
];

const BRIDGED_ASSET_MATCHERS: ReadonlyArray<{ re: RegExp; label: string }> = [
  { re: /\(portal\)|wormhole/i, label: "Wormhole Portal Bridge" },
  { re: /\bcoinbase\b|^cbbtc$|^cbeth$/i, label: "Coinbase Wrapped Asset" },
  { re: /\bthreshold\b|^tbtc$/i, label: "Threshold Network Bridge" },
  { re: /\bzeus\b|^zbtc$/i, label: "Zeus Network Bridge" },
  { re: /\b(wrapped|bridged|canonical|layerzero|oft|cctp)\b/i, label: "Cross-Chain Canonical Bridge" },
];

const LAUNCHPAD_ORIGIN_LABELS: Record<string, string> = {
  "pump.fun": "Pump.fun -> PumpSwap",
  "raydium-launchlab": "Raydium LaunchLab -> CPMM",
  "met-dbc": "Meteora DBC -> DAMM v2",
  "letsbonk.fun": "LetsBonk.fun -> Raydium",
  metadao: "MetaDAO Futarchy AMM",
  moonshot: "Moonshot Launchpad",
  "jup-studio": "Jupiter Studio -> Meteora",
  believe: "Believe Launchpad",
  bags: "Bags Launchpad",
};

/**
 * Classifies a token's true on-chain origin separately from aggregator listings,
 * and determines whether active mint/freeze authority is expected for its issuer type.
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
}): { origin: TokenOrigin; expectedIssuerAuthority: boolean; authorityContext: string | null } {
  if (input.mint === SOL_NATIVE_MINT) {
    return {
      origin: {
        category: "native",
        label: "Native Solana",
        detail: "Canonical Wrapped SOL (SPL Native Mint)",
      },
      expectedIssuerAuthority: false,
      authorityContext: "Protocol Native",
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
      expectedIssuerAuthority: true,
      authorityContext: "Regulated Issuer",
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
        expectedIssuerAuthority: true,
        authorityContext: "Bridge Custodian",
      };
    }
    if (chain?.toLowerCase() === "solana" && input.symbol.toUpperCase() === "SPCX") {
      return {
        origin: {
          category: "regulated-issuer",
          label: "Backpack Securities / Sunrise",
          detail: "Tokenized equity issued on Solana via Backpack Securities and Sunrise",
        },
        expectedIssuerAuthority: true,
        authorityContext: "Regulated Issuer",
      };
    }
  }

  const combined = `${input.symbol} ${input.name}`;

  if (input.lists.includes("lsts") || input.sources.includes("sanctum")) {
    return {
      origin: {
        category: "stake-pool-lst",
        label: "Solana Stake Pool LST",
        detail: input.sources.includes("sanctum")
          ? "Sanctum-verified Solana stake pool program mint"
          : "Program-controlled liquid staking token",
      },
      expectedIssuerAuthority: true,
      authorityContext: "Stake Pool Program",
    };
  }

  for (const matcher of REGULATED_ISSUER_MATCHERS) {
    if (matcher.re.test(combined)) {
      return {
        origin: {
          category: "regulated-issuer",
          label: matcher.label,
          detail: "Issuer-managed settlement, RWA, or tokenized equity mint",
        },
        expectedIssuerAuthority: true,
        authorityContext: "Regulated Issuer",
      };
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
      expectedIssuerAuthority: true,
      authorityContext: "Asset Issuer",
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
        expectedIssuerAuthority: true,
        authorityContext: "Bridge Custodian",
      };
    }
  }

  const realLaunchpad =
    input.launchpad && input.launchpad !== "dex-native" ? input.launchpad : null;
  if (realLaunchpad || input.mint.endsWith("pump") || input.mint.endsWith("bonk")) {
    const lpKey =
      realLaunchpad ??
      (input.mint.endsWith("pump") ? "pump.fun" : "letsbonk.fun");
    const lpLabel = LAUNCHPAD_ORIGIN_LABELS[lpKey] ?? `${lpKey} Launchpad`;
    return {
      origin: {
        category: "launchpad-graduated",
        label: lpLabel,
        detail: "Permissionless launchpad mint graduated to a Solana DEX pool",
      },
      expectedIssuerAuthority: false,
      authorityContext: null,
    };
  }

  return {
    origin: {
      category: "solana-protocol",
      label: "Solana Native Protocol / Community",
      detail: "Native Solana SPL or Token-2022 project mint",
    },
    expectedIssuerAuthority: false,
    authorityContext: null,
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
