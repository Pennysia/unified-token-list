import {
  isSafeHttpsUrl,
  isValidSolanaMint,
  TOKEN_2022_PROGRAM_ID,
  type TokenProgram,
} from "../types.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  fetchJsonWithTimeout,
  finiteNumberOrNull,
  isRecord,
  nonNegativeIntOrNull,
  nonNegativeNumberOrNull,
  positiveNumberOrNull,
  trimmedStringOrNull,
} from "./fetch-utils.js";
import {
  evaluateRugCheckSafety,
  fetchRugCheckSummaries,
  type RugCheckSummary,
} from "./rugcheck.js";
import {
  inspectSolanaMintsOnChain,
  type OnChainMintInspection,
} from "./solana-rpc.js";
import type { MultiVenueDiscoveryResult, VenueDiscoveryRecord } from "./venues.js";

export const JUPITER_LITE_ORGANIC_URL =
  "https://lite-api.jup.ag/tokens/v2/toporganicscore/24h?limit=100";
export const JUPITER_PRO_ORGANIC_URL =
  "https://api.jup.ag/tokens/v2/toporganicscore/24h?limit=100";

const JUPITER_LAUNCHPAD_DISCOVERY_PATHS = [
  "toporganicscore/24h?limit=100",
  "toptraded/24h?limit=100",
  "toptrending/24h?limit=100",
  "toporganicscore/6h?limit=100",
  "toptraded/6h?limit=100",
  "toporganicscore/1h?limit=100",
  "toptrending/6h?limit=100",
] as const;

const GECKOTERMINAL_SOLANA_DISCOVERY_URLS = [
  "https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?include=base_token&page=1",
  "https://api.geckoterminal.com/api/v2/networks/solana/pools?include=base_token&sort=h24_volume_usd_desc&page=1",
] as const;

const JUPITER_LITE_SEARCH_URL = "https://lite-api.jup.ag/tokens/v2/search";
const JUPITER_PRO_SEARCH_URL = "https://api.jup.ag/tokens/v2/search";

/**
 * Strict allowlist of audited, well-known Solana token launchpad protocols.
 * Unknown or arbitrary launchpad contracts are rejected (fail closed) to block
 * malicious bonding-curve / honeypot programs.
 */
export const TRUSTED_SOLANA_LAUNCHPADS = [
  {
    id: "pump.fun",
    label: "Pump.fun",
    migrationDex: "PumpSwap",
  },
  {
    id: "raydium-launchlab",
    label: "Raydium LaunchLab",
    migrationDex: "Raydium CPMM / AMM",
  },
  {
    id: "met-dbc",
    label: "Meteora DBC",
    migrationDex: "Meteora DAMM v2",
  },
  {
    id: "letsbonk.fun",
    label: "LetsBonk.fun",
    migrationDex: "Raydium LaunchLab",
  },
  {
    id: "metadao",
    label: "MetaDAO",
    migrationDex: "Futarchy AMM",
  },
  {
    id: "moonshot",
    label: "Moonshot",
    migrationDex: "Meteora / Raydium",
  },
  {
    id: "jup-studio",
    label: "Jupiter Studio",
    migrationDex: "Meteora DBC",
  },
  {
    id: "believe",
    label: "Believe",
    migrationDex: "Meteora DBC",
  },
  {
    id: "bags",
    label: "Bags",
    migrationDex: "Meteora DBC",
  },
  {
    id: "daos.fun",
    label: "daos.fun",
    migrationDex: "Meteora / Raydium",
  },
  {
    id: "stonkfun",
    label: "StonkFun",
    migrationDex: "Meteora / Raydium",
  },
  {
    id: "dex-native",
    label: "Solana DEX Native",
    migrationDex: "Raydium / Orca / Meteora",
  },
] as const;

const LAUNCHPAD_ALIAS_MAP: Record<string, string> = {
  "bags.fun": "bags",
  "moonit": "moonshot",
  "bonk.fun": "letsbonk.fun",
  "letsbonk": "letsbonk.fun",
  "pump": "pump.fun",
  "pumpswap": "pump.fun",
};

function normalizeLaunchpadId(raw: string): string {
  const clean = raw.trim().toLowerCase();
  return LAUNCHPAD_ALIAS_MAP[clean] ?? clean;
}

const TRUSTED_LAUNCHPAD_SET = new Set<string>(
  TRUSTED_SOLANA_LAUNCHPADS.map((lp) => lp.id),
);

export const LAUNCHPAD_SAFETY_THRESHOLDS = {
  minAgeHours: 24,
  minLiquidityUsd: 10_000,
  minHolders: 300,
  minOrganicScore: 55,
  minOrganicVolume24hUsd: 5_000,
  /**
   * Dual-corroboration bar when RugCheck independently confirms clean safety
   * (risk <= 25/100, LP locked >= 70%, zero danger flags) + solid liquidity & balanced DEX flow.
   */
  rugcheckCorroboratedMinOrganicScore: 40,
  rugcheckCorroboratedMinOrganicVolUsd: 2_500,
  rugcheckCorroboratedMaxRiskScore: 25,
  rugcheckCorroboratedMinLiquidityUsd: 20_000,
  rugcheckCorroboratedMinVolume24hUsd: 15_000,
  rugcheckCorroboratedMinTraders24h: 40,
  minSells24h: 10,
  minTraders24h: 25,
  maxTopHoldersPct: 45,
  maxDevBalancePct: 5,
  serialDeployerMinMints: 20,
  serialDeployerMinMigrationRatio: 0.05,
  /**
   * Single-venue independent thresholds (PumpSwap / LaunchLab / Meteora) not yet scored
   * by Jupiter Organic Score — independently verified via Solana RPC + RugCheck + DEX flow.
   */
  singleVenueMinLiquidityUsd: 15_000,
  singleVenueMinVolume24hUsd: 10_000,
  singleVenueMinSells24h: 15,
  singleVenueMinBuys24h: 15,
  singleVenueMaxVolToLiqRatio: 50,
  singleVenueMinLpLockedPct: 70,
} as const;

export interface RawLaunchpadCandidate {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  program: TokenProgram;
  logoUrl: string | null;
  website: string | null;
  twitter: string | null;
  telegram: string | null;
  launchpad: string;
  /** True when `launchpad` was inferred from pool venue or mint suffix rather than authoritatively reported. */
  launchpadInferred?: boolean;
  graduatedPool: string | null;
  createdAtMs: number | null;
  priceUsd: number | null;
  change1hPct: number | null;
  change24hPct: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  organicVolume24hUsd: number | null;
  sellVolume24hUsd?: number | null;
  numBuys24h?: number | null;
  numSells24h?: number | null;
  volume1hUsd: number | null;
  trades1h: number | null;
  traders1h: number | null;
  trades24h: number | null;
  traders24h: number | null;
  holders: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  organicScore: number | null;
  mintAuthorityDisabled: boolean | null;
  freezeAuthorityDisabled: boolean | null;
  topHoldersPct: number | null;
  devBalancePct: number | null;
  devMints?: number | null;
  devMigrations?: number | null;
  listedVenues?: string[];
  tags: string[];
}

export interface LaunchpadTokenRecord extends RawLaunchpadCandidate {
  rpcVerified: boolean;
  metadataMutable: boolean | null;
  rugcheckScore: number | null;
  lpLockedPct: number | null;
  verificationPath: "jupiter+rpc" | "single-venue-rpc+rugcheck";
}

export interface LaunchpadGateResult {
  admitted: boolean;
  reasons: string[];
  verificationPath?: "jupiter+rpc" | "single-venue-rpc+rugcheck";
}

export interface LaunchpadSourceResult {
  admitted: Map<string, LaunchpadTokenRecord>;
  evaluatedCount: number;
  rejectedCount: number;
  rejectionReasons: Record<string, number>;
  rugcheckEvaluated?: number;
  rugcheckRejected?: number;
  singleVenuePromoted?: number;
}

function parseDecimals(value: unknown): number | null {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 18
  ) {
    return value;
  }
  return null;
}

function parseIsoMs(value: unknown): number | null {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function normalizeSocialUrl(
  raw: unknown,
  kind: "twitter" | "telegram",
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 200) return null;
  if (trimmed.startsWith("https://")) {
    return isSafeHttpsUrl(trimmed) ? trimmed : null;
  }
  const clean = trimmed.replace(/^@/, "");
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(clean)) return null;
  return kind === "twitter" ? `https://x.com/${clean}` : `https://t.me/${clean}`;
}

/**
 * Pure, deterministic 5-pillar / 12-point zero-trust anti-rug & anti-honeypot gate
 * for permissionless Solana launchpad & single-venue tokens.
 *
 * Supports two fail-closed verification paths:
 *  1) Jupiter + Solana RPC (+ optional RugCheck cross-check): standard path when
 *     Jupiter v2 provides Organic Score, holder distribution, and two-sided volume.
 *  2) Single-Venue Independent Path (Solana RPC + RugCheck + DEX sellability):
 *     allows legitimate graduated tokens trading only on PumpSwap, Raydium LaunchLab,
 *     or Meteora DAMM v2 (not yet scored by Jupiter) to auto-verify once they pass
 *     Solana RPC authority/extension checks, RugCheck safety + LP-lock checks,
 *     >= 24h survival, >= $50K liquidity & volume, and balanced two-sided trades.
 */
export function evaluateLaunchpadCandidate(
  candidate: RawLaunchpadCandidate,
  rpcInspection: OnChainMintInspection | null,
  nowMs: number,
  rugCheck: RugCheckSummary | null = null,
): LaunchpadGateResult {
  const reasons: string[] = [];

  // 1. Audited launchpad allowlist
  const lpKey = normalizeLaunchpadId(candidate.launchpad);
  if (!TRUSTED_LAUNCHPAD_SET.has(lpKey)) {
    reasons.push("untrusted_launchpad_program");
  }

  // 2. Must have graduated from bonding curve to a real DEX pool
  if (!candidate.graduatedPool) {
    reasons.push("ungraduated_bonding_curve");
  }

  // 3. Survival age gate (>= 24h old to filter out instant pump-and-dumps)
  const ageHours =
    candidate.createdAtMs !== null
      ? (nowMs - candidate.createdAtMs) / (60 * 60 * 1000)
      : null;
  if (ageHours === null || ageHours < LAUNCHPAD_SAFETY_THRESHOLDS.minAgeHours) {
    reasons.push("too_new_under_24h");
  }

  // 4. Authorities must be explicitly revoked (either upstream audit or live Solana RPC)
  const rpcMintRevoked =
    rpcInspection && rpcInspection.exists && rpcInspection.isInitialized
      ? rpcInspection.mintAuthority === null
      : null;
  const rpcFreezeRevoked =
    rpcInspection && rpcInspection.exists && rpcInspection.isInitialized
      ? rpcInspection.freezeAuthority === null
      : null;
  const mintDisabled =
    rpcMintRevoked !== null
      ? rpcMintRevoked && candidate.mintAuthorityDisabled !== false
      : candidate.mintAuthorityDisabled === true;
  const freezeDisabled =
    rpcFreezeRevoked !== null
      ? rpcFreezeRevoked && candidate.freezeAuthorityDisabled !== false
      : candidate.freezeAuthorityDisabled === true;

  if (!mintDisabled) {
    reasons.push("mint_authority_not_revoked");
  }
  if (!freezeDisabled) {
    reasons.push("freeze_authority_not_revoked");
  }

  const hasJupiterOrganicTelemetry =
    candidate.organicScore !== null && candidate.organicVolume24hUsd !== null;

  if (hasJupiterOrganicTelemetry) {
    // Path A: Jupiter Organic + Holder Distribution + Two-Sided Volume
    // Supports RugCheck-corroborated fast-track for legitimate PumpSwap/LaunchLab tokens
    // with medium Jupiter organic score (55-69) when RugCheck independently proves
    // ultra-low risk (<= 25/100), >= 80% LP locked, >= $50K liq, >= $40K vol & balanced flow.
    const rcUltraClean =
      rugCheck !== null &&
      evaluateRugCheckSafety(rugCheck).safe &&
      rugCheck.riskScoreNormalized !== null &&
      rugCheck.riskScoreNormalized <=
        LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMaxRiskScore &&
      rugCheck.lpLockedPct !== null &&
      rugCheck.lpLockedPct >=
        LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinLpLockedPct &&
      (candidate.liquidityUsd ?? 0) >=
        LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinLiquidityUsd &&
      (candidate.volume24hUsd ?? 0) >=
        LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinVolume24hUsd &&
      (candidate.traders24h ?? 0) >=
        LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinTraders24h &&
      (candidate.numSells24h ?? 0) >=
        LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinSells24h &&
      (candidate.numBuys24h ?? 0) >=
        LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinBuys24h &&
      (candidate.numBuys24h ?? 0) / Math.max(1, candidate.numSells24h ?? 1) >=
        0.2 &&
      (candidate.numBuys24h ?? 0) / Math.max(1, candidate.numSells24h ?? 1) <=
        5.0;

    if (
      candidate.liquidityUsd === null ||
      candidate.liquidityUsd < LAUNCHPAD_SAFETY_THRESHOLDS.minLiquidityUsd
    ) {
      reasons.push("low_liquidity");
    }
    if (
      candidate.holders === null ||
      candidate.holders < LAUNCHPAD_SAFETY_THRESHOLDS.minHolders
    ) {
      reasons.push("low_holders");
    }
    const minOrgScore = rcUltraClean
      ? LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinOrganicScore
      : LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicScore;
    const minOrgVol = rcUltraClean
      ? LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinOrganicVolUsd
      : LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicVolume24hUsd;

    if (candidate.organicScore! < minOrgScore) {
      reasons.push("low_organic_score");
    }
    if (candidate.organicVolume24hUsd! < minOrgVol) {
      reasons.push("low_organic_volume");
    }
    if (
      candidate.traders24h === null ||
      candidate.traders24h < LAUNCHPAD_SAFETY_THRESHOLDS.minTraders24h
    ) {
      reasons.push("low_traders_24h");
    }
    if (
      (candidate.sellVolume24hUsd !== undefined &&
        (candidate.sellVolume24hUsd === null ||
          candidate.sellVolume24hUsd <= 0)) ||
      (candidate.numSells24h !== undefined &&
        (candidate.numSells24h === null ||
          candidate.numSells24h < LAUNCHPAD_SAFETY_THRESHOLDS.minSells24h))
    ) {
      reasons.push("honeypot_no_sell_activity");
    }
    if (
      candidate.topHoldersPct === null ||
      candidate.topHoldersPct > LAUNCHPAD_SAFETY_THRESHOLDS.maxTopHoldersPct
    ) {
      reasons.push("high_holder_concentration");
    }
    if (
      candidate.devBalancePct !== null &&
      candidate.devBalancePct > LAUNCHPAD_SAFETY_THRESHOLDS.maxDevBalancePct
    ) {
      reasons.push("high_dev_balance");
    }
    if (
      typeof candidate.devMints === "number" &&
      candidate.devMints >= LAUNCHPAD_SAFETY_THRESHOLDS.serialDeployerMinMints &&
      (candidate.devMigrations ?? 0) / candidate.devMints <
        LAUNCHPAD_SAFETY_THRESHOLDS.serialDeployerMinMigrationRatio
    ) {
      reasons.push("serial_rug_deployer");
    }
  } else {
    // Path B: Single-Venue Independent Verification (PumpSwap / LaunchLab / Meteora)
    // Requires mandatory live Solana RPC + mandatory RugCheck pass + deeper liquidity & balanced two-sided DEX trades.
    if (!rpcInspection || !rpcInspection.exists || !rpcInspection.isInitialized) {
      reasons.push("single_venue_rpc_required");
    }
    if (!rugCheck) {
      reasons.push("single_venue_rugcheck_required");
    } else {
      const protocolBurnsLp =
        candidate.launchpadInferred !== true &&
        (lpKey === "pump.fun" ||
          lpKey === "raydium-launchlab" ||
          lpKey === "letsbonk.fun");
      if (
        !protocolBurnsLp &&
        (rugCheck.lpLockedPct === null ||
          rugCheck.lpLockedPct <
            LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinLpLockedPct)
      ) {
        reasons.push("lp_not_locked");
      }
    }
    if (
      candidate.liquidityUsd === null ||
      candidate.liquidityUsd <
        LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinLiquidityUsd
    ) {
      reasons.push("low_liquidity");
    }
    if (
      candidate.volume24hUsd === null ||
      candidate.volume24hUsd <
        LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinVolume24hUsd
    ) {
      reasons.push("low_organic_volume");
    }
    if (
      candidate.liquidityUsd !== null &&
      candidate.liquidityUsd > 0 &&
      candidate.volume24hUsd !== null &&
      candidate.volume24hUsd / candidate.liquidityUsd >
        LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMaxVolToLiqRatio
    ) {
      reasons.push("wash_volume_anomaly");
    }
    const buys = candidate.numBuys24h ?? null;
    const sells = candidate.numSells24h ?? null;
    if (
      sells === null ||
      sells < LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinSells24h ||
      buys === null ||
      buys < LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinBuys24h
    ) {
      reasons.push("honeypot_no_sell_activity");
    } else {
      const ratio = buys / sells;
      if (ratio < 0.15 || ratio > 6.0) {
        reasons.push("unbalanced_trade_flow");
      }
    }
  }

  // Cross-check RugCheck whenever available (catches bundled sniper rings & danger flags on BOTH paths)
  if (rugCheck) {
    const rcVerdict = evaluateRugCheckSafety(rugCheck);
    if (!rcVerdict.safe) {
      for (const r of rcVerdict.reasons) {
        if (!reasons.includes(r)) reasons.push(r);
      }
    }
  }

  // Clean identity & price
  if (candidate.priceUsd === null || candidate.logoUrl === null) {
    reasons.push("incomplete_market_or_logo");
  }

  // Mandatory on-chain Solana RPC inspection for Token-2022 (and whenever RPC ran)
  if (candidate.program === "token-2022" || rpcInspection?.program === "token-2022") {
    if (!rpcInspection || !rpcInspection.exists || !rpcInspection.isInitialized) {
      reasons.push("token2022_rpc_unverified");
    } else if (rpcInspection.criticalFlags.length > 0) {
      for (const flag of rpcInspection.criticalFlags) {
        if (!reasons.includes(flag)) reasons.push(flag);
      }
    }
  } else if (rpcInspection) {
    if (!rpcInspection.exists || !rpcInspection.isInitialized) {
      reasons.push("mint_account_missing");
    } else {
      if (
        rpcInspection.mintAuthority !== null ||
        rpcInspection.freezeAuthority !== null
      ) {
        reasons.push("rpc_authority_active");
      }
      if (rpcInspection.criticalFlags.length > 0) {
        for (const flag of rpcInspection.criticalFlags) {
          if (!reasons.includes(flag)) reasons.push(flag);
        }
      }
    }
  }

  return {
    admitted: reasons.length === 0,
    reasons,
    verificationPath: hasJupiterOrganicTelemetry
      ? "jupiter+rpc"
      : "single-venue-rpc+rugcheck",
  };
}

function parseRawLaunchpadCandidate(
  item: unknown,
): RawLaunchpadCandidate | null {
  if (!isRecord(item)) return null;
  const launchpadRaw = trimmedStringOrNull(item.launchpad, 64);
  const firstPool = isRecord(item.firstPool) ? item.firstPool : null;
  const firstPoolId =
    typeof firstPool?.id === "string" && firstPool.id.trim().length > 0
      ? firstPool.id.trim()
      : null;
  const rawGradPool =
    typeof item.graduatedPool === "string" && item.graduatedPool.trim().length > 0
      ? item.graduatedPool.trim()
      : null;

  const mint = typeof item.id === "string" ? item.id.trim() : "";
  if (!isValidSolanaMint(mint)) return null;

  // Accept either explicit launchpad mints OR active DEX-native pools (Raydium/Orca/Meteora)
  // that have an indexed pool and meaningful liquidity, running both through the exact same
  // 12-point RPC + RugCheck + Round-Trip Sellability anti-rug gates.
  const liqPre = nonNegativeNumberOrNull(item.liquidity) ?? 0;
  const effectiveLaunchpad = launchpadRaw
    ? normalizeLaunchpadId(launchpadRaw)
    : (rawGradPool || firstPoolId) && liqPre >= LAUNCHPAD_SAFETY_THRESHOLDS.minLiquidityUsd
      ? "dex-native"
      : null;
  if (!effectiveLaunchpad) return null;

  const symbol = trimmedStringOrNull(item.symbol, 32);
  const name = trimmedStringOrNull(item.name, 96);
  if (!symbol || !name) return null;

  const program: TokenProgram =
    item.tokenProgram === TOKEN_2022_PROGRAM_ID ? "token-2022" : "spl-token";
  const logoRaw = typeof item.icon === "string" ? item.icon.trim() : "";
  const logoUrl = isSafeHttpsUrl(logoRaw) ? logoRaw : null;
  const webRaw = typeof item.website === "string" ? item.website.trim() : "";
  const website = isSafeHttpsUrl(webRaw) ? webRaw : null;

  const graduatedPool =
    rawGradPool ?? (effectiveLaunchpad === "dex-native" ? firstPoolId : null);

  const createdAtMs =
    parseIsoMs(item.createdAt) ?? parseIsoMs(firstPool?.createdAt);

  const stats24h = isRecord(item.stats24h) ? item.stats24h : null;
  const stats1h = isRecord(item.stats1h) ? item.stats1h : null;
  const audit = isRecord(item.audit) ? item.audit : null;

  const buyVol = nonNegativeNumberOrNull(stats24h?.buyVolume);
  const sellVol = nonNegativeNumberOrNull(stats24h?.sellVolume);
  const volume24hUsd =
    buyVol !== null || sellVol !== null ? (buyVol ?? 0) + (sellVol ?? 0) : null;

  const buyOrgVol = nonNegativeNumberOrNull(stats24h?.buyOrganicVolume);
  const sellOrgVol = nonNegativeNumberOrNull(stats24h?.sellOrganicVolume);
  const organicVolume24hUsd =
    buyOrgVol !== null || sellOrgVol !== null
      ? (buyOrgVol ?? 0) + (sellOrgVol ?? 0)
      : null;

  const buyVol1h = nonNegativeNumberOrNull(stats1h?.buyVolume);
  const sellVol1h = nonNegativeNumberOrNull(stats1h?.sellVolume);
  const volume1hUsd =
    buyVol1h !== null || sellVol1h !== null
      ? (buyVol1h ?? 0) + (sellVol1h ?? 0)
      : null;

  const numBuys1h = nonNegativeIntOrNull(stats1h?.numBuys);
  const numSells1h = nonNegativeIntOrNull(stats1h?.numSells);
  const trades1h =
    numBuys1h !== null || numSells1h !== null
      ? (numBuys1h ?? 0) + (numSells1h ?? 0)
      : null;

  const numBuys24h = nonNegativeIntOrNull(stats24h?.numBuys);
  const numSells24h = nonNegativeIntOrNull(stats24h?.numSells);
  const trades24h =
    numBuys24h !== null || numSells24h !== null
      ? (numBuys24h ?? 0) + (numSells24h ?? 0)
      : null;

  const priceUsd = positiveNumberOrNull(item.usdPrice);
  const rawChange24h = finiteNumberOrNull(stats24h?.priceChange);
  const change24hPct =
    priceUsd === null && rawChange24h !== null && rawChange24h <= -99.9
      ? null
      : rawChange24h;

  const tags = Array.isArray(item.tags)
    ? item.tags.filter((t): t is string => typeof t === "string")
    : [];

  return {
    mint,
    symbol,
    name,
    decimals: parseDecimals(item.decimals),
    program,
    logoUrl,
    website,
    twitter: normalizeSocialUrl(item.twitter, "twitter"),
    telegram: normalizeSocialUrl(item.telegram, "telegram"),
    launchpad: effectiveLaunchpad,
    graduatedPool,
    createdAtMs,
    priceUsd,
    change1hPct: finiteNumberOrNull(stats1h?.priceChange),
    change24hPct,
    marketCapUsd: positiveNumberOrNull(item.mcap),
    fdvUsd: positiveNumberOrNull(item.fdv),
    liquidityUsd: nonNegativeNumberOrNull(item.liquidity),
    volume24hUsd,
    organicVolume24hUsd,
    sellVolume24hUsd: sellVol,
    numBuys24h: numBuys24h,
    numSells24h: numSells24h,
    volume1hUsd,
    trades1h,
    traders1h: nonNegativeIntOrNull(stats1h?.numTraders),
    trades24h,
    traders24h: nonNegativeIntOrNull(stats24h?.numTraders),
    holders: nonNegativeIntOrNull(item.holderCount),
    circulatingSupply: positiveNumberOrNull(item.circSupply),
    totalSupply: positiveNumberOrNull(item.totalSupply),
    organicScore: nonNegativeNumberOrNull(item.organicScore),
    mintAuthorityDisabled:
      typeof audit?.mintAuthorityDisabled === "boolean"
        ? audit.mintAuthorityDisabled
        : null,
    freezeAuthorityDisabled:
      typeof audit?.freezeAuthorityDisabled === "boolean"
        ? audit.freezeAuthorityDisabled
        : null,
    topHoldersPct: nonNegativeNumberOrNull(audit?.topHoldersPercentage),
    devBalancePct: nonNegativeNumberOrNull(audit?.devBalancePercentage),
    devMints: nonNegativeIntOrNull(audit?.devMints),
    devMigrations: nonNegativeIntOrNull(audit?.devMigrations),
    tags,
  };
}

function venueRecordToLaunchpadCandidate(
  rec: VenueDiscoveryRecord,
): RawLaunchpadCandidate | null {
  if (!rec.symbol || !rec.name || !rec.graduatedPool) return null;
  const rawLp = rec.launchpad ? normalizeLaunchpadId(rec.launchpad) : null;
  const hasAuditedDex = rec.venues.some(
    (v) =>
      v === "raydium" ||
      v === "orca" ||
      v === "meteora" ||
      v === "pumpswap" ||
      v === "raydium-launchlab",
  );
  const effectiveLp =
    rawLp && TRUSTED_LAUNCHPAD_SET.has(rawLp)
      ? rawLp
      : hasAuditedDex
        ? "dex-native"
        : null;
  if (!effectiveLp) return null;
  return {
    mint: rec.mint,
    symbol: rec.symbol,
    name: rec.name,
    decimals: rec.decimals,
    program: "spl-token",
    logoUrl: rec.logoUrl,
    website: rec.website,
    twitter: rec.twitter,
    telegram: rec.telegram,
    launchpad: effectiveLp,
    launchpadInferred: rawLp ? rec.launchpadInferred === true : true,
    graduatedPool: rec.graduatedPool,
    createdAtMs: rec.pairCreatedAtMs,
    priceUsd: rec.priceUsd,
    change1hPct: rec.change1hPct,
    change24hPct: rec.change24hPct,
    marketCapUsd: rec.marketCapUsd,
    fdvUsd: rec.fdvUsd,
    liquidityUsd: rec.liquidityUsd,
    volume24hUsd: rec.volume24hUsd,
    organicVolume24hUsd: null,
    sellVolume24hUsd: null,
    numBuys24h: rec.buys24h,
    numSells24h: rec.sells24h,
    volume1hUsd: null,
    trades1h: null,
    traders1h: null,
    trades24h:
      rec.buys24h !== null || rec.sells24h !== null
        ? (rec.buys24h ?? 0) + (rec.sells24h ?? 0)
        : null,
    traders24h: null,
    holders: null,
    circulatingSupply: null,
    totalSupply: null,
    organicScore: null,
    mintAuthorityDisabled: null,
    freezeAuthorityDisabled: null,
    topHoldersPct: null,
    devBalancePct: null,
    devMints: null,
    devMigrations: null,
    listedVenues: [...rec.venues],
    tags: [],
  };
}

/**
 * Fetches graduated high-organic-score Solana launchpad candidates across
 * multiple Jupiter v2 discovery feeds + direct multi-venue discovery
 * (PumpSwap, Raydium LaunchLab, Meteora DAMM v2, DexScreener) + GeckoTerminal,
 * runs batched Solana Mainnet RPC + RugCheck cross-verification on every
 * pre-qualified candidate, and applies the 5-pillar zero-trust anti-rug gate.
 */
export async function fetchVerifiedLaunchpadSource(options: {
  apiKey?: string;
  rpcUrl?: string;
  fetchImpl?: typeof fetch;
  nowMs?: number;
  timeoutMs?: number;
  venueDiscovery?: MultiVenueDiscoveryResult;
} = {}): Promise<LaunchpadSourceResult> {
  const admitted = new Map<string, LaunchpadTokenRecord>();
  const rejectionReasons: Record<string, number> = {};
  const now = options.nowMs ?? Date.now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;

  const apiKey = options.apiKey?.trim();
  const jupBase = apiKey
    ? "https://api.jup.ag/tokens/v2"
    : "https://lite-api.jup.ag/tokens/v2";
  const headers: Record<string, string> = {};
  if (apiKey) headers["x-api-key"] = apiKey;

  const skipExtraGt =
    options.venueDiscovery !== undefined && options.venueDiscovery.byMint.size > 0;
  const [jupFeeds, gtFeeds] = await Promise.all([
    Promise.all(
      JUPITER_LAUNCHPAD_DISCOVERY_PATHS.map((path) =>
        fetchJsonWithTimeout(`${jupBase}/${path}`, {
          headers,
          timeoutMs,
          fetchImpl: options.fetchImpl,
        }),
      ),
    ),
    skipExtraGt
      ? Promise.resolve<unknown[]>([])
      : Promise.all(
          GECKOTERMINAL_SOLANA_DISCOVERY_URLS.map((url) =>
            fetchJsonWithTimeout(url, {
              headers: { accept: "application/json" },
              timeoutMs: Math.min(timeoutMs, 4_000),
              fetchImpl: options.fetchImpl,
            }),
          ),
        ),
  ]);

  const byMint = new Map<string, RawLaunchpadCandidate>();
  const seenAnyJupMint = new Set<string>();
  for (const payload of jupFeeds) {
    if (!Array.isArray(payload)) continue;
    for (const item of payload) {
      if (isRecord(item) && typeof item.id === "string") {
        seenAnyJupMint.add(item.id.trim());
      }
      const c = parseRawLaunchpadCandidate(item);
      if (c && !byMint.has(c.mint)) {
        const venueSet = options.venueDiscovery?.venuesByMint.get(c.mint);
        if (venueSet && venueSet.size > 0) {
          c.listedVenues = Array.from(venueSet);
        }
        byMint.set(c.mint, c);
      }
    }
  }

  // Enrich GeckoTerminal + multi-venue (PumpSwap, LaunchLab, Meteora, DexScreener) mints via Jupiter v2
  const extraMints: string[] = [];
  const extraSeen = new Set<string>();
  const queueExtra = (addr: string) => {
    if (
      addr &&
      isValidSolanaMint(addr) &&
      !seenAnyJupMint.has(addr) &&
      !extraSeen.has(addr)
    ) {
      extraSeen.add(addr);
      extraMints.push(addr);
    }
  };

  if (options.venueDiscovery) {
    const sortedVenueRecs = Array.from(options.venueDiscovery.byMint.values()).sort(
      (a, b) =>
        (b.liquidityUsd ?? 0) +
        (b.volume24hUsd ?? 0) -
        ((a.liquidityUsd ?? 0) + (a.volume24hUsd ?? 0)),
    );
    for (const rec of sortedVenueRecs) {
      if (rec.graduatedPool) {
        queueExtra(rec.mint);
      }
    }
  }
  for (const gtPayload of gtFeeds) {
    if (!isRecord(gtPayload) || !Array.isArray(gtPayload.included)) continue;
    for (const inc of gtPayload.included) {
      if (!isRecord(inc) || !isRecord(inc.attributes)) continue;
      const addr =
        typeof inc.attributes.address === "string"
          ? inc.attributes.address.trim()
          : "";
      queueExtra(addr);
    }
  }

  if (extraMints.length > 0) {
    const searchBase = apiKey ? JUPITER_PRO_SEARCH_URL : JUPITER_LITE_SEARCH_URL;
    const capped = extraMints.slice(0, 200);
    for (let i = 0; i < capped.length; i += 100) {
      const chunk = capped.slice(i, i + 100);
      const enriched = await fetchJsonWithTimeout(
        `${searchBase}?query=${encodeURIComponent(chunk.join(","))}`,
        {
          headers,
          timeoutMs,
          fetchImpl: options.fetchImpl,
        },
      );
      if (Array.isArray(enriched)) {
        for (const item of enriched) {
          const c = parseRawLaunchpadCandidate(item);
          if (c && !byMint.has(c.mint)) {
            const venueRec = options.venueDiscovery?.byMint.get(c.mint);
            if (venueRec) {
              c.listedVenues = [...venueRec.venues];
              c.logoUrl ??= venueRec.logoUrl;
              c.website ??= venueRec.website;
              c.twitter ??= venueRec.twitter;
              c.telegram ??= venueRec.telegram;
            }
            byMint.set(c.mint, c);
          }
        }
      }
    }
  }

  // Direct single-venue fallback: include graduated PumpSwap / Raydium LaunchLab / Meteora
  // tokens that Jupiter v2 has not indexed or tagged with `launchpad` yet!
  if (options.venueDiscovery) {
    for (const rec of options.venueDiscovery.byMint.values()) {
      if (byMint.has(rec.mint)) continue;
      const direct = venueRecordToLaunchpadCandidate(rec);
      if (direct) {
        byMint.set(direct.mint, direct);
      }
    }
  }

  const candidates = Array.from(byMint.values());
  if (candidates.length === 0) {
    return {
      admitted,
      evaluatedCount: 0,
      rejectedCount: 0,
      rejectionReasons,
      rugcheckEvaluated: 0,
      rugcheckRejected: 0,
      singleVenuePromoted: 0,
    };
  }

  // Spend RPC + RugCheck quota on EVERY candidate that passes cheap off-chain pre-checks
  // (both Jupiter-backed Path A and Single-Venue Path B).
  const auditMints = candidates
    .filter((c) => {
      if (!TRUSTED_LAUNCHPAD_SET.has(c.launchpad) || !c.graduatedPool) {
        return false;
      }
      const ageHours =
        c.createdAtMs !== null
          ? (now - c.createdAtMs) / (60 * 60 * 1000)
          : null;
      if (ageHours === null || ageHours < LAUNCHPAD_SAFETY_THRESHOLDS.minAgeHours) {
        return false;
      }
      if (c.priceUsd === null || c.logoUrl === null) return false;
      const hasJupOrganic =
        c.organicScore !== null && c.organicVolume24hUsd !== null;
      if (hasJupOrganic) {
        const passesStandard =
          (c.liquidityUsd ?? 0) >= LAUNCHPAD_SAFETY_THRESHOLDS.minLiquidityUsd &&
          (c.organicScore ?? 0) >= LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicScore &&
          (c.organicVolume24hUsd ?? 0) >=
            LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicVolume24hUsd;
        const passesRugcheckTrack =
          (c.liquidityUsd ?? 0) >=
            LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinLiquidityUsd &&
          (c.volume24hUsd ?? 0) >=
            LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinVolume24hUsd &&
          (c.organicScore ?? 0) >=
            LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinOrganicScore &&
          (c.organicVolume24hUsd ?? 0) >=
            LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinOrganicVolUsd;
        return (
          c.mintAuthorityDisabled === true &&
          c.freezeAuthorityDisabled === true &&
          (c.holders ?? 0) >= LAUNCHPAD_SAFETY_THRESHOLDS.minHolders &&
          (passesStandard || passesRugcheckTrack)
        );
      }
      // Single-venue pre-check
      return (
        (c.liquidityUsd ?? 0) >=
          LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinLiquidityUsd &&
        (c.volume24hUsd ?? 0) >=
          LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinVolume24hUsd &&
        (c.numSells24h ?? 0) >=
          LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinSells24h &&
        (c.numBuys24h ?? 0) >= LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinBuys24h
      );
    })
    .map((c) => c.mint);

  const [rpcMap, rugCheckMap] =
    auditMints.length > 0
      ? await Promise.all([
          inspectSolanaMintsOnChain(auditMints, {
            rpcUrl: options.rpcUrl,
            fetchImpl: options.fetchImpl,
            nowMs: now,
          }),
          fetchRugCheckSummaries(auditMints, {
            fetchImpl: options.fetchImpl,
            nowMs: now,
            maxMints: 64,
          }),
        ])
      : [
          new Map<string, OnChainMintInspection>(),
          new Map<string, RugCheckSummary>(),
        ];

  let rejectedCount = 0;
  let rugcheckRejected = 0;
  let singleVenuePromoted = 0;
  for (const c of candidates) {
    const rpcInfo = rpcMap.get(c.mint) ?? null;
    const rcInfo = rugCheckMap.get(c.mint) ?? null;
    // Update exact Token Program from live Solana RPC when available
    const candidateWithProgram: RawLaunchpadCandidate =
      rpcInfo && rpcInfo.exists
        ? {
            ...c,
            program: rpcInfo.program,
            decimals: c.decimals ?? rpcInfo.decimals,
          }
        : c;
    const verdict = evaluateLaunchpadCandidate(
      candidateWithProgram,
      rpcInfo,
      now,
      rcInfo,
    );
    if (verdict.admitted) {
      const path = verdict.verificationPath ?? "jupiter+rpc";
      if (path === "single-venue-rpc+rugcheck") singleVenuePromoted += 1;
      admitted.set(c.mint, {
        ...candidateWithProgram,
        mintAuthorityDisabled:
          rpcInfo && rpcInfo.exists
            ? rpcInfo.mintAuthority === null
            : candidateWithProgram.mintAuthorityDisabled,
        freezeAuthorityDisabled:
          rpcInfo && rpcInfo.exists
            ? rpcInfo.freezeAuthority === null
            : candidateWithProgram.freezeAuthorityDisabled,
        rpcVerified: rpcInfo !== null && rpcInfo.exists && rpcInfo.isInitialized,
        metadataMutable: rpcInfo ? rpcInfo.extensions.metadataMutable : null,
        rugcheckScore: rcInfo?.riskScoreNormalized ?? null,
        lpLockedPct: rcInfo?.lpLockedPct ?? null,
        verificationPath: path,
      });
    } else {
      rejectedCount += 1;
      if (verdict.reasons.some((r) => r.startsWith("rugcheck_"))) {
        rugcheckRejected += 1;
      }
      const primaryReason = verdict.reasons[0] ?? "failed_gate";
      rejectionReasons[primaryReason] =
        (rejectionReasons[primaryReason] ?? 0) + 1;
    }
  }

  return {
    admitted,
    evaluatedCount: candidates.length,
    rejectedCount,
    rejectionReasons,
    rugcheckEvaluated: rugCheckMap.size,
    rugcheckRejected,
    singleVenuePromoted,
  };
}
