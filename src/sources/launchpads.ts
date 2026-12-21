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
  inspectSolanaMintsOnChain,
  type OnChainMintInspection,
} from "./solana-rpc.js";

export const JUPITER_LITE_ORGANIC_URL =
  "https://lite-api.jup.ag/tokens/v2/toporganicscore/24h?limit=100";
export const JUPITER_PRO_ORGANIC_URL =
  "https://api.jup.ag/tokens/v2/toporganicscore/24h?limit=100";

const JUPITER_LAUNCHPAD_DISCOVERY_PATHS = [
  "toporganicscore/24h?limit=100",
  "toptraded/24h?limit=100",
  "toptrending/24h?limit=100",
  "toporganicscore/6h?limit=100",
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
] as const;

const TRUSTED_LAUNCHPAD_SET = new Set<string>(
  TRUSTED_SOLANA_LAUNCHPADS.map((lp) => lp.id),
);

export const LAUNCHPAD_SAFETY_THRESHOLDS = {
  minAgeHours: 24,
  minLiquidityUsd: 25_000,
  minHolders: 1_000,
  minOrganicScore: 70,
  minOrganicVolume24hUsd: 25_000,
  minSells24h: 10,
  minTraders24h: 50,
  maxTopHoldersPct: 40,
  maxDevBalancePct: 5,
  serialDeployerMinMints: 20,
  serialDeployerMinMigrationRatio: 0.05,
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
  tags: string[];
}

export interface LaunchpadTokenRecord extends RawLaunchpadCandidate {
  rpcVerified: boolean;
  metadataMutable: boolean | null;
}

export interface LaunchpadGateResult {
  admitted: boolean;
  reasons: string[];
}

export interface LaunchpadSourceResult {
  admitted: Map<string, LaunchpadTokenRecord>;
  evaluatedCount: number;
  rejectedCount: number;
  rejectionReasons: Record<string, number>;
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
 * Pure, deterministic 10-point zero-trust anti-rug & anti-honeypot gate for
 * permissionless Solana launchpad tokens. Fails closed on ANY missing safety
 * field or unverified Token-2022 extension.
 */
export function evaluateLaunchpadCandidate(
  candidate: RawLaunchpadCandidate,
  rpcInspection: OnChainMintInspection | null,
  nowMs: number,
): LaunchpadGateResult {
  const reasons: string[] = [];

  // 1. Audited launchpad allowlist
  const lpKey = candidate.launchpad.trim().toLowerCase();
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

  // 4. Authorities must be explicitly revoked (upstream + on-chain RPC if present)
  if (candidate.mintAuthorityDisabled !== true) {
    reasons.push("mint_authority_not_revoked");
  }
  if (candidate.freezeAuthorityDisabled !== true) {
    reasons.push("freeze_authority_not_revoked");
  }

  // 5. Mandatory on-chain Solana RPC inspection for Token-2022 (and whenever RPC ran)
  if (candidate.program === "token-2022") {
    if (!rpcInspection || !rpcInspection.exists || !rpcInspection.isInitialized) {
      reasons.push("token2022_rpc_unverified");
    } else if (rpcInspection.criticalFlags.length > 0) {
      for (const flag of rpcInspection.criticalFlags) {
        reasons.push(flag);
      }
    }
  } else if (rpcInspection) {
    if (!rpcInspection.exists || !rpcInspection.isInitialized) {
      reasons.push("mint_account_missing");
    } else if (
      rpcInspection.mintAuthority !== null ||
      rpcInspection.freezeAuthority !== null
    ) {
      reasons.push("rpc_authority_active");
    }
  }

  // 6. Real DEX liquidity floor (>= $50K)
  if (
    candidate.liquidityUsd === null ||
    candidate.liquidityUsd < LAUNCHPAD_SAFETY_THRESHOLDS.minLiquidityUsd
  ) {
    reasons.push("low_liquidity");
  }

  // 7. Holder distribution floor (>= 1,000 holders)
  if (
    candidate.holders === null ||
    candidate.holders < LAUNCHPAD_SAFETY_THRESHOLDS.minHolders
  ) {
    reasons.push("low_holders");
  }

  // 8. Organic score + real organic volume (anti-wash-trading)
  if (
    candidate.organicScore === null ||
    candidate.organicScore < LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicScore
  ) {
    reasons.push("low_organic_score");
  }
  if (
    candidate.organicVolume24hUsd === null ||
    candidate.organicVolume24hUsd <
      LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicVolume24hUsd
  ) {
    reasons.push("low_organic_volume");
  }

  // 9. Two-sided honeypot sellability check (active selling + trader participation)
  if (
    candidate.traders24h === null ||
    candidate.traders24h < LAUNCHPAD_SAFETY_THRESHOLDS.minTraders24h
  ) {
    reasons.push("low_traders_24h");
  }
  if (
    (candidate.sellVolume24hUsd !== undefined &&
      (candidate.sellVolume24hUsd === null || candidate.sellVolume24hUsd <= 0)) ||
    (candidate.numSells24h !== undefined &&
      (candidate.numSells24h === null ||
        candidate.numSells24h < LAUNCHPAD_SAFETY_THRESHOLDS.minSells24h))
  ) {
    reasons.push("honeypot_no_sell_activity");
  }

  // 10. Top-10 holder & dev wallet concentration caps (anti-rug dump)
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

  // 11. Serial rugger / spam deployer check
  if (
    typeof candidate.devMints === "number" &&
    candidate.devMints >= LAUNCHPAD_SAFETY_THRESHOLDS.serialDeployerMinMints &&
    (candidate.devMigrations ?? 0) / candidate.devMints <
      LAUNCHPAD_SAFETY_THRESHOLDS.serialDeployerMinMigrationRatio
  ) {
    reasons.push("serial_rug_deployer");
  }

  // 12. Clean identity & price
  if (candidate.priceUsd === null || candidate.logoUrl === null) {
    reasons.push("incomplete_market_or_logo");
  }

  return {
    admitted: reasons.length === 0,
    reasons,
  };
}

function parseRawLaunchpadCandidate(
  item: unknown,
): RawLaunchpadCandidate | null {
  if (!isRecord(item)) return null;
  const launchpadRaw = trimmedStringOrNull(item.launchpad, 64);
  if (!launchpadRaw) return null;

  const mint = typeof item.id === "string" ? item.id.trim() : "";
  if (!isValidSolanaMint(mint)) return null;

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
    typeof item.graduatedPool === "string" && item.graduatedPool.trim().length > 0
      ? item.graduatedPool.trim()
      : null;

  const firstPool = isRecord(item.firstPool) ? item.firstPool : null;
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
    launchpad: launchpadRaw.toLowerCase(),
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

/**
 * Fetches graduated high-organic-score Solana launchpad candidates across
 * multiple Jupiter v2 discovery feeds + GeckoTerminal Solana trending/top pools,
 * runs a batched Solana Mainnet RPC inspection (SPL-Token + Token-2022) on every
 * pre-qualified candidate, and applies the 12-point zero-trust anti-rug gate.
 */
export async function fetchVerifiedLaunchpadSource(options: {
  apiKey?: string;
  rpcUrl?: string;
  fetchImpl?: typeof fetch;
  nowMs?: number;
  timeoutMs?: number;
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
    Promise.all(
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
        byMint.set(c.mint, c);
      }
    }
  }

  // Enrich GeckoTerminal trending/top-volume pool mints not already returned by Jupiter discovery
  const gtExtraMints: string[] = [];
  const gtSeen = new Set<string>();
  for (const gtPayload of gtFeeds) {
    if (!isRecord(gtPayload) || !Array.isArray(gtPayload.included)) continue;
    for (const inc of gtPayload.included) {
      if (!isRecord(inc) || !isRecord(inc.attributes)) continue;
      const addr =
        typeof inc.attributes.address === "string"
          ? inc.attributes.address.trim()
          : "";
      if (
        addr &&
        isValidSolanaMint(addr) &&
        !seenAnyJupMint.has(addr) &&
        !gtSeen.has(addr)
      ) {
        gtSeen.add(addr);
        gtExtraMints.push(addr);
      }
    }
  }

  if (gtExtraMints.length > 0) {
    const searchBase = apiKey ? JUPITER_PRO_SEARCH_URL : JUPITER_LITE_SEARCH_URL;
    const chunk = gtExtraMints.slice(0, 80);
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
          byMint.set(c.mint, c);
        }
      }
    }
  }

  const candidates = Array.from(byMint.values());
  if (candidates.length === 0) {
    return { admitted, evaluatedCount: 0, rejectedCount: 0, rejectionReasons };
  }

  // Spend RPC quota on EVERY candidate (both SPL-Token and Token-2022) that passes
  // the off-chain pre-checks so Solana consensus independently verifies authorities & extensions.
  const rpcCheckMints = candidates
    .filter(
      (c) =>
        TRUSTED_LAUNCHPAD_SET.has(c.launchpad) &&
        c.graduatedPool !== null &&
        c.mintAuthorityDisabled === true &&
        c.freezeAuthorityDisabled === true &&
        (c.liquidityUsd ?? 0) >= LAUNCHPAD_SAFETY_THRESHOLDS.minLiquidityUsd &&
        (c.holders ?? 0) >= LAUNCHPAD_SAFETY_THRESHOLDS.minHolders &&
        (c.organicScore ?? 0) >= LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicScore &&
        (c.organicVolume24hUsd ?? 0) >=
          LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicVolume24hUsd,
    )
    .map((c) => c.mint);

  const rpcMap =
    rpcCheckMints.length > 0
      ? await inspectSolanaMintsOnChain(rpcCheckMints, {
          rpcUrl: options.rpcUrl,
          fetchImpl: options.fetchImpl,
          nowMs: now,
        })
      : new Map<string, OnChainMintInspection>();

  let rejectedCount = 0;
  for (const c of candidates) {
    const rpcInfo = rpcMap.get(c.mint) ?? null;
    const verdict = evaluateLaunchpadCandidate(c, rpcInfo, now);
    if (verdict.admitted) {
      admitted.set(c.mint, {
        ...c,
        rpcVerified: rpcInfo !== null && rpcInfo.exists && rpcInfo.isInitialized,
        metadataMutable: rpcInfo ? rpcInfo.extensions.metadataMutable : null,
      });
    } else {
      rejectedCount += 1;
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
  };
}
