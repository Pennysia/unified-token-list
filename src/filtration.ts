import type {
  CuratedSeedToken,
  PipelineStats,
  TokenAdvisory,
  TokenTrustTier,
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
  };
}
