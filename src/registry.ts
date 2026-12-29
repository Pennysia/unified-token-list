import rawBlockedData from "../data/blocked.json";
import rawCuratedData from "../data/curated.json";
import {
  classifyJupiterTags,
  inferSecondaryLists,
  sanitizeJupiterMarketMetrics,
} from "./classifier.js";
import {
  buildProtectedSymbolMap,
  classifyTokenOrigin,
  computePriceDivergencePct,
  computeTokenRiskFlags,
  computeTrustTier,
  createEmptyPipelineStats,
  isSymbolImpersonation,
  isWeekdayMarketHoursAsset,
} from "./filtration.js";
import {
  clearBackpackCache,
  fetchBackpackSolanaSource,
  type BackpackTokenRecord,
} from "./sources/backpack.js";
import {
  clearCoinGeckoCache,
  type CoinGeckoMarketRecord,
  type CoinGeckoSourceData,
  enrichCoinGeckoMarketsByIds,
  fetchCoinGeckoSource,
} from "./sources/coingecko.js";
import { clearSolanaPoolsCache } from "./sources/geckoterminal.js";
import { SPOT_HOSTED_LOGOS } from "./spot-hosted-logos.js";
import {
  clearJupiterSparklineCache,
  clearJupiterVerifiedCache,
  fetchJupiterSparklinesByMints,
  fetchJupiterTokensByMints,
  fetchJupiterVerifiedSource,
  type JupiterTokenRecord,
} from "./sources/jupiter.js";
import {
  fetchVerifiedLaunchpadSource,
  type LaunchpadSourceResult,
  type LaunchpadTokenRecord,
} from "./sources/launchpads.js";
import {
  fetchOrcaWhitelistedSource,
  type OrcaTokenRecord,
} from "./sources/orca.js";
import {
  fetchRaydiumMintListSource,
  type RaydiumSourceData,
} from "./sources/raydium.js";
import {
  fetchSanctumLstSource,
  type SanctumLstRecord,
} from "./sources/sanctum.js";
import {
  clearSolanaRpcCache,
} from "./sources/solana-rpc.js";
import {
  clearSunriseCache,
  fetchSunriseSolanaSource,
  type SunriseTokenRecord,
} from "./sources/sunrise.js";
import { clearRugCheckCache } from "./sources/rugcheck.js";
import { clearSellabilityCache } from "./sources/sellability.js";
import {
  clearMultiVenueDiscoveryCache,
  fetchMultiVenueDiscovery,
  type MultiVenueDiscoveryResult,
} from "./sources/venues.js";
import {
  deleteOverrideInD1,
  getOverridesVersionFromD1,
  listOverridesFromD1,
  loadAutoVerifiedFromD1,
  loadCoingeckoIdMapFromD1,
  loadOnChainSparklinesFromD1,
  loadRegistryEnrichmentFromD1,
  loadTokenAuditsFromD1,
  type PersistedTokenAudit,
  saveCoingeckoIdMapToD1,
  upsertOverrideInD1,
} from "./d1-store.js";
import {
  clearTokensXyzCache,
  fetchTokensXyzSource,
  type TokensXyzTokenRecord,
} from "./sources/tokens-xyz.js";
import {
  CURATED_LIST_IDS,
  CURATED_LIST_SPECS,
  type CuratedListId,
  type CuratedSeedToken,
  isSafeWebsiteUrl,
  isValidSolanaMint,
  type MarketProvenance,
  type MetricScope,
  normalizeOfficialDiscordUrl,
  normalizeOfficialGithubUrl,
  normalizeOfficialTelegramUrl,
  normalizeOfficialTwitterUrl,
  type PennysiaPrivateRegistryPayload,
  type PennysiaSsotRegistryPayload,
  type RegistryListInfo,
  type RegistryToken,
  SOL_NATIVE_MINT,
  type SsotRegistryToken,
  type TokenAdvisory,
  type TokenMarket,
  type TokenOverride,
  type TokenProgram,
  type TokenRisk,
  type TokenStatus,
  validateCuratedSeedToken,
  validateOverrideInput,
  type WorkerEnv,
} from "./types.js";

const OVERRIDE_KEY_PREFIX = "override:";

const LOGO_JSON_EXT_RE = /\.json(?:[?#]|$)/i;

const RELIABLE_LOGO_HOSTS = new Set([
  "static.datapi.jup.ag",
  "coin-images.coingecko.com",
  "assets.coingecko.com",
  "assets.geckoterminal.com",
  "assets.tokens.xyz",
  "xstocks-metadata.backed.fi",
  "cdn.ondo.finance",
  "tokens-data.shiftrwa.xyz",
  "imagedelivery.net",
  "raw.githubusercontent.com",
  "cdn.jsdelivr.net",
  "wsrv.nl",
  "images.weserv.nl",
]);

const FRAGILE_LOGO_EXACT_HOSTS = new Set([
  "arweave.net",
  "cache.modd.io",
  "ipfs.io",
  "gateway.pinata.cloud",
  "cloudflare-ipfs.com",
  "shdw-drive.genesysgo.net",
  "v2.shdwdrive.com",
  "mango.markets",
  "superfast.org",
  "srv.edgevana.com",
  "step-public.s3.eu-north-1.amazonaws.com",
]);

const FRAGILE_LOGO_SUFFIXES = [
  ".arweave.net",
  ".ipfs.w3s.link",
  ".mypinata.cloud",
];

function scoreLogoCandidate(rawUrl: string): number {
  const trimmed = rawUrl.trim();
  if (!trimmed || !trimmed.startsWith("https://")) return 0;
  if (LOGO_JSON_EXT_RE.test(trimmed)) return 0;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return 0;
  }
  if (parsed.protocol !== "https:") return 0;
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();

  if (host === "storage.googleapis.com") {
    if (path.startsWith("/tokens-xyz") || path.startsWith("/token-list")) {
      return 3;
    }
    if (path.startsWith("/static-marginfi")) {
      return 1;
    }
    return 2;
  }
  if (RELIABLE_LOGO_HOSTS.has(host)) return 3;
  if (
    FRAGILE_LOGO_EXACT_HOSTS.has(host) ||
    FRAGILE_LOGO_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    return 1;
  }
  return 2;
}

/**
 * Picks the highest-reliability HTTPS image URL from ordered candidates,
 * rejecting non-image `.json` metadata URLs and preferring reliable image CDNs
 * over fragile Arweave/IPFS/ShadowDrive hosts. Preserves candidate order on ties.
 * Never persists any URL to disk (Rule 13 compliant).
 */
export function pickBestLogoUrl(
  candidates: ReadonlyArray<string | null | undefined>,
): string | null {
  let bestUrl: string | null = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const score = scoreLogoCandidate(candidate);
    if (score > bestScore) {
      bestScore = score;
      bestUrl = candidate.trim();
      if (bestScore === 3) break;
    }
  }
  return bestUrl;
}

/**
 * In-memory fresh TTL (3 min) and stale-while-revalidate ceiling (15 min) for
 * the aggregated multi-source registry snapshot.
 * Never persisted to KV or disk (CoinGecko compliance).
 */
export const REGISTRY_CACHE_TTL_MS = 5 * 60 * 1000;
export const REGISTRY_STALE_TTL_MS = 15 * 60 * 1000;

/**
 * Returns the validated canonical seed tokens from data/curated.json.
 * Fails closed if the bundled seed data is ever malformed.
 */
export function loadCuratedSeed(): CuratedSeedToken[] {
  if (!Array.isArray(rawCuratedData)) {
    throw new Error("data/curated.json must be a JSON array");
  }

  const tokens: CuratedSeedToken[] = [];
  const seenMints = new Set<string>();

  for (let i = 0; i < rawCuratedData.length; i += 1) {
    const result = validateCuratedSeedToken(rawCuratedData[i], i);
    if (!result.ok) {
      throw new Error(`Invalid curated seed data: ${result.errors.join("; ")}`);
    }
    if (seenMints.has(result.value.mint)) {
      throw new Error(
        `Duplicate mint in curated seed data: ${result.value.mint}`,
      );
    }
    seenMints.add(result.value.mint);
    tokens.push(result.value);
  }

  return tokens;
}

const CURATED_SEED_CACHE: readonly CuratedSeedToken[] = Object.freeze(
  loadCuratedSeed(),
);

export interface StaticBlockedMint {
  mint: string;
  symbol: string;
  reason: string;
  blockedAt: number;
}

export function loadStaticBlockedMints(): StaticBlockedMint[] {
  if (!Array.isArray(rawBlockedData)) {
    throw new Error("data/blocked.json must be a JSON array");
  }
  const list: StaticBlockedMint[] = [];
  const seen = new Set<string>();
  for (const item of rawBlockedData) {
    if (
      typeof item !== "object" ||
      item === null ||
      !isValidSolanaMint((item as { mint?: unknown }).mint) ||
      typeof (item as { symbol?: unknown }).symbol !== "string" ||
      typeof (item as { reason?: unknown }).reason !== "string" ||
      typeof (item as { blockedAt?: unknown }).blockedAt !== "number"
    ) {
      throw new Error("Invalid entry in data/blocked.json");
    }
    const entry = item as StaticBlockedMint;
    if (seen.has(entry.mint)) {
      throw new Error(`Duplicate mint in data/blocked.json: ${entry.mint}`);
    }
    seen.add(entry.mint);
    list.push(entry);
  }
  return list;
}

const STATIC_BLOCKED_CACHE: readonly StaticBlockedMint[] = Object.freeze(
  loadStaticBlockedMints(),
);

export function getStaticBlockedMints(): readonly StaticBlockedMint[] {
  return STATIC_BLOCKED_CACHE;
}

export function getCuratedSeed(): readonly CuratedSeedToken[] {
  return CURATED_SEED_CACHE;
}

export function getCuratedSeedMap(): ReadonlyMap<string, CuratedSeedToken> {
  const map = new Map<string, CuratedSeedToken>();
  for (const token of CURATED_SEED_CACHE) {
    map.set(token.mint, token);
  }
  return map;
}

export function overrideStorageKey(mint: string): string {
  return `${OVERRIDE_KEY_PREFIX}${mint}`;
}

function parseStoredOverride(
  raw: string,
  seedMap: ReadonlyMap<string, CuratedSeedToken>,
): TokenOverride | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const updatedAt =
      typeof obj.updatedAt === "number" &&
      Number.isInteger(obj.updatedAt) &&
      obj.updatedAt > 0
        ? obj.updatedAt
        : null;
    if (updatedAt === null) return null;

    const { updatedAt: _ignored, ...rest } = obj;
    const mint = typeof rest.mint === "string" ? rest.mint : undefined;
    const existingSeed = mint ? seedMap.get(mint) : undefined;
    const validated = validateOverrideInput(rest, existingSeed);
    if (!validated.ok) return null;

    return {
      ...validated.value,
      updatedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Reads all live operator overrides from optional Cloudflare KV (`OVERRIDES_KV`).
 */
export async function listKvOverrides(
  kv: KVNamespace | undefined,
): Promise<TokenOverride[]> {
  if (!kv) return [];

  const keys: string[] = [];
  let cursor: string | undefined;

  while (true) {
    const page = await kv.list({
      prefix: OVERRIDE_KEY_PREFIX,
      ...(cursor ? { cursor } : {}),
    });
    for (const key of page.keys) {
      keys.push(key.name);
    }
    if (page.list_complete) break;
    cursor = page.cursor;
  }

  if (keys.length === 0) return [];

  const seedMap = getCuratedSeedMap();
  const rawValues = await Promise.all(keys.map((key) => kv.get(key, "text")));
  const overrides: TokenOverride[] = [];

  for (let i = 0; i < keys.length; i += 1) {
    const raw = rawValues[i];
    if (raw === null || raw === undefined) continue;
    const parsed = parseStoredOverride(raw, seedMap);
    if (parsed) {
      overrides.push(parsed);
    } else {
      console.error(
        JSON.stringify({
          message: "ignoring malformed KV override entry",
          key: keys[i],
        }),
      );
    }
  }

  overrides.sort((a, b) => a.mint.localeCompare(b.mint));
  return overrides;
}

/**
 * Validates and writes a live operator override to `OVERRIDES_KV`.
 */
export async function upsertKvOverride(
  kv: KVNamespace,
  input: unknown,
  nowMs: number = Date.now(),
): Promise<
  { ok: true; override: TokenOverride } | { ok: false; errors: string[] }
> {
  const seedMap = getCuratedSeedMap();
  const maybeMint =
    typeof input === "object" &&
    input !== null &&
    "mint" in input &&
    typeof (input as { mint: unknown }).mint === "string"
      ? (input as { mint: string }).mint
      : undefined;
  const existingSeed = maybeMint ? seedMap.get(maybeMint) : undefined;

  const validated = validateOverrideInput(input, existingSeed);
  if (!validated.ok) {
    return validated;
  }

  const override: TokenOverride = {
    ...validated.value,
    updatedAt: Math.trunc(nowMs),
  };

  await kv.put(overrideStorageKey(override.mint), JSON.stringify(override));
  invalidateRegistryCache(kv);
  return { ok: true, override };
}

/**
 * Deletes an operator override from `OVERRIDES_KV` by mint address.
 */
export async function deleteKvOverride(
  kv: KVNamespace,
  mint: string,
): Promise<boolean> {
  if (!isValidSolanaMint(mint)) {
    return false;
  }
  const key = overrideStorageKey(mint);
  const existing = await kv.get(key, "text");
  await kv.delete(key);
  invalidateRegistryCache(kv);
  return existing !== null;
}

/**
 * Lists all active operator overrides from `OVERRIDES_KV` and/or D1 `REGISTRY_DB`
 * (`token_overrides` table), merging by mint with newer `updatedAt` winning.
 */
export async function listEffectiveOverrides(
  env: WorkerEnv,
): Promise<TokenOverride[]> {
  const seedMap = getCuratedSeedMap();
  const [kvList, d1List] = await Promise.all([
    listKvOverrides(env.OVERRIDES_KV),
    listOverridesFromD1(env.REGISTRY_DB, seedMap),
  ]);
  if (kvList.length === 0) return d1List;
  if (d1List.length === 0) return kvList;
  const byMint = new Map<string, TokenOverride>();
  for (const ov of kvList) byMint.set(ov.mint, ov);
  for (const ov of d1List) {
    const prev = byMint.get(ov.mint);
    if (!prev || ov.updatedAt >= prev.updatedAt) {
      byMint.set(ov.mint, ov);
    }
  }
  return Array.from(byMint.values()).sort((a, b) => a.mint.localeCompare(b.mint));
}

/**
 * Validates and persists a live operator override to `OVERRIDES_KV` and/or D1 `REGISTRY_DB`.
 */
export async function upsertLiveOverride(
  env: WorkerEnv,
  input: unknown,
  nowMs: number = Date.now(),
): Promise<
  { ok: true; override: TokenOverride } | { ok: false; errors: string[] }
> {
  const seedMap = getCuratedSeedMap();
  const maybeMint =
    typeof input === "object" &&
    input !== null &&
    "mint" in input &&
    typeof (input as { mint: unknown }).mint === "string"
      ? (input as { mint: string }).mint
      : undefined;
  const existingSeed = maybeMint ? seedMap.get(maybeMint) : undefined;
  const validated = validateOverrideInput(input, existingSeed);
  if (!validated.ok) return validated;

  const override: TokenOverride = {
    ...validated.value,
    updatedAt: Math.trunc(nowMs),
  };

  const writes: Promise<unknown>[] = [];
  if (env.OVERRIDES_KV) {
    writes.push(env.OVERRIDES_KV.put(overrideStorageKey(override.mint), JSON.stringify(override)));
  }
  if (env.REGISTRY_DB) {
    writes.push(upsertOverrideInD1(env.REGISTRY_DB, override));
  }
  await Promise.all(writes);
  invalidateRegistryCache(env.OVERRIDES_KV);
  invalidateRegistryCache();
  return { ok: true, override };
}

/**
 * Deletes an operator override from `OVERRIDES_KV` and/or D1 `REGISTRY_DB`.
 */
export async function deleteLiveOverride(
  env: WorkerEnv,
  mint: string,
): Promise<boolean> {
  if (!isValidSolanaMint(mint)) return false;
  let deleted = false;
  if (env.OVERRIDES_KV) {
    if (await deleteKvOverride(env.OVERRIDES_KV, mint)) deleted = true;
  }
  if (env.REGISTRY_DB) {
    if (await deleteOverrideInD1(env.REGISTRY_DB, mint)) deleted = true;
  }
  invalidateRegistryCache(env.OVERRIDES_KV);
  invalidateRegistryCache();
  return deleted;
}

export interface BuildRegistryOptions {
  seed?: readonly CuratedSeedToken[];
  overrides?: readonly TokenOverride[];
  tokensXyz?: ReadonlyMap<string, TokensXyzTokenRecord>;
  jupiter?: ReadonlyMap<string, JupiterTokenRecord>;
  jupiterSparklines?: ReadonlyMap<string, readonly number[]>;
  sanctum?: ReadonlyMap<string, SanctumLstRecord>;
  raydium?: RaydiumSourceData;
  orca?: ReadonlyMap<string, OrcaTokenRecord>;
  backpack?: ReadonlyMap<string, BackpackTokenRecord>;
  sunrise?: ReadonlyMap<string, SunriseTokenRecord>;
  launchpads?: LaunchpadSourceResult;
  d1AutoVerified?: ReadonlyMap<string, LaunchpadTokenRecord>;
  d1TokenAudits?: ReadonlyMap<string, PersistedTokenAudit>;
  d1OnChainSparklines?: ReadonlyMap<string, readonly number[]>;
  venueDiscovery?: MultiVenueDiscoveryResult;
  coingecko?: CoinGeckoSourceData;
  nowMs?: number;
}

function mergeCuratedLists(
  ...listArrays: Array<readonly CuratedListId[] | undefined>
): CuratedListId[] {
  const present = new Set<CuratedListId>();
  for (const arr of listArrays) {
    if (!arr) continue;
    for (const id of arr) {
      present.add(id);
    }
  }
  // Keep deterministic canonical list ordering
  const ordered: CuratedListId[] = [];
  for (const id of CURATED_LIST_IDS) {
    if (present.has(id)) {
      ordered.push(id);
    }
  }
  return ordered;
}

function resolveCoingeckoMatch(
  mint: string,
  candidateId: string | null | undefined,
  coingecko: CoinGeckoSourceData | undefined,
): CoinGeckoMarketRecord | undefined {
  if (!coingecko) return undefined;
  const direct = coingecko.byMint.get(mint);
  if (direct) return direct;
  if (candidateId) {
    const byId = coingecko.byId.get(candidateId);
    if (byId && byId.mint === mint) {
      return byId;
    }
    if (byId && byId.mint === null) {
      const mappedMint = coingecko.idToMint?.get(candidateId);
      const mappedId = coingecko.mintToId?.get(mint);
      if (
        (!mappedMint || mappedMint === mint) &&
        (!mappedId || mappedId === candidateId)
      ) {
        return byId;
      }
    }
  }
  return undefined;
}

function sortTier(token: RegistryToken): number {
  const isPennysiaCore =
    token.sources.includes("pennysia") || token.sources.includes("kv-override");
  if (isPennysiaCore && token.status === "verified") return 0;
  if (token.status === "verified") return 1;
  return 2;
}

function compareDescNullable(a: number | null, b: number | null): number {
  if (a !== null && b !== null) {
    if (a !== b) return b - a;
    return 0;
  }
  if (a !== null) return -1;
  if (b !== null) return 1;
  return 0;
}

function compareAscNullable(a: number | null, b: number | null): number {
  if (a !== null && b !== null) {
    if (a !== b) return a - b;
    return 0;
  }
  if (a !== null) return -1;
  if (b !== null) return 1;
  return 0;
}

/**
 * Merges all registry layers with strict precedence:
 *   1. KV Override (status === "blocked") -> excluded from `tokens`, added to `blockedMints`
 *   2. KV Override (verified / listed) -> overrides metadata, status, lists, notes, website
 *   3. Pennysia data/curated.json seed -> "pennysia" source, verified status, curated lists
 *   4. tokens.xyz curated lists -> "tokens.xyz" source, verified unless advisory flagged, lists
 *   5. Jupiter Verified v2 -> "jupiter" source, decimals, program, audit risk, liquidity, holders
 *   6. CoinGecko Solana Ecosystem -> "coingecko" source, price/changes/mcap/fdv/rank/volume/supply
 */
export function buildRegistrySnapshot(
  options: BuildRegistryOptions = {},
): PennysiaPrivateRegistryPayload {
  const seed = options.seed ?? CURATED_SEED_CACHE;
  const overrides = options.overrides ?? [];
  const tokensXyz = options.tokensXyz;
  const jupiter = options.jupiter;
  const jupiterSparklines = options.jupiterSparklines;
  const sanctum = options.sanctum;
  const raydium = options.raydium;
  const orca = options.orca;
  const backpack = options.backpack;
  const sunrise = options.sunrise;
  const launchpads = options.launchpads;
  const d1AutoVerified = options.d1AutoVerified;
  const d1TokenAudits = options.d1TokenAudits;
  const d1OnChainSparklines = options.d1OnChainSparklines;
  const venueDiscovery = options.venueDiscovery;
  const coingecko = options.coingecko;

  // Merge live launchpad admissions with freshly verified D1 auto-verified records
  // (live admissions take precedence over persisted D1 rows).
  const mergedLaunchpads = new Map<string, LaunchpadTokenRecord>();
  if (d1AutoVerified) {
    for (const [mint, rec] of d1AutoVerified) {
      mergedLaunchpads.set(mint, rec);
    }
  }
  if (launchpads) {
    for (const [mint, rec] of launchpads.admitted) {
      mergedLaunchpads.set(mint, rec);
    }
  }

  let jupiterVerifiedCount = 0;
  if (jupiter) {
    for (const r of jupiter.values()) {
      if (!r.enrichmentOnly) jupiterVerifiedCount += 1;
    }
  }

  const pipeline = createEmptyPipelineStats();
  pipeline.sourceCounts = {
    pennysia: seed.length,
    "tokens.xyz": tokensXyz?.size ?? 0,
    jupiter: jupiterVerifiedCount,
    sanctum: sanctum?.size ?? 0,
    raydium: raydium?.mints.size ?? 0,
    orca: orca?.size ?? 0,
    backpack: backpack?.size ?? 0,
    sunrise: sunrise?.size ?? 0,
    launchpads: mergedLaunchpads.size,
    coingecko: coingecko ? Math.max(coingecko.byMint.size, coingecko.byId.size) : 0,
  };
  if (launchpads) {
    pipeline.launchpadEvaluated = launchpads.evaluatedCount;
    pipeline.launchpadRejected = launchpads.rejectedCount;
    pipeline.launchpadAdmitted = mergedLaunchpads.size;
    pipeline.launchpadRejectionReasons = { ...launchpads.rejectionReasons };
    pipeline.rugcheckEvaluated = launchpads.rugcheckEvaluated ?? 0;
    pipeline.rugcheckRejected = launchpads.rugcheckRejected ?? 0;
    pipeline.singleVenuePromoted = launchpads.singleVenuePromoted ?? 0;
  }
  pipeline.d1AutoVerified = d1AutoVerified?.size ?? 0;
  pipeline.d1AuditedTotal = d1TokenAudits?.size ?? 0;
  pipeline.venuesActive = venueDiscovery ? [...venueDiscovery.activeVenues] : [];

  const protectedSymbols = buildProtectedSymbolMap(seed);

  const seedByMint = new Map<string, CuratedSeedToken>();
  const seedOrder = new Map<string, number>();
  let maxUpdatedAt = 0;

  for (let i = 0; i < seed.length; i += 1) {
    const item = seed[i];
    if (!item) continue;
    seedByMint.set(item.mint, item);
    seedOrder.set(item.mint, i);
    if (item.updatedAt > maxUpdatedAt) {
      maxUpdatedAt = item.updatedAt;
    }
  }

  const overrideByMint = new Map<string, TokenOverride>();
  for (const override of overrides) {
    overrideByMint.set(override.mint, override);
    if (override.updatedAt > maxUpdatedAt) {
      maxUpdatedAt = override.updatedAt;
    }
  }

  // Collect candidate mints ONLY from curated/verified admission authorities &
  // 10-point RPC-verified graduated launchpad tokens:
  // Pennysia seed, KV overrides, tokens.xyz, Jupiter Verified, Sanctum LSTs,
  // Raydium Official Mint List, and verified Launchpads.
  // Orca Whitelisted & CoinGecko corroborate and enrich admitted mints without
  // injecting dormant or unverified mints.
  const allMints = new Set<string>();
  for (const mint of seedByMint.keys()) allMints.add(mint);
  for (const mint of overrideByMint.keys()) allMints.add(mint);
  if (tokensXyz) {
    for (const mint of tokensXyz.keys()) allMints.add(mint);
  }
  if (jupiter) {
    for (const mint of jupiter.keys()) allMints.add(mint);
  }
  if (sanctum) {
    for (const mint of sanctum.keys()) allMints.add(mint);
  }
  if (raydium) {
    for (const mint of raydium.mints.keys()) allMints.add(mint);
  }
  if (orca) {
    for (const mint of orca.keys()) allMints.add(mint);
  }
  if (backpack) {
    for (const mint of backpack.keys()) allMints.add(mint);
  }
  if (sunrise) {
    for (const mint of sunrise.keys()) allMints.add(mint);
  }
  for (const mint of mergedLaunchpads.keys()) {
    allMints.add(mint);
  }
  pipeline.rawCandidates = allMints.size;

  const blockedSet = new Set<string>();
  const staticBlockedMints = new Set<string>(
    STATIC_BLOCKED_CACHE.map((entry) => entry.mint),
  );
  for (const mint of staticBlockedMints) {
    const ov = overrideByMint.get(mint);
    if (!ov || ov.status === "blocked") {
      blockedSet.add(mint);
    }
  }

  const tokens: RegistryToken[] = [];

  for (const mint of allMints) {
    const override = overrideByMint.get(mint);
    const seedItem = seedByMint.get(mint);
    const isCoreCurated = Boolean(
      (override && override.status === "verified") || seedItem,
    );

    // Stage 1: Hard Blocklist & Kill-Switch (KV override > static data/blocked.json > Raydium blacklist)
    if (
      override?.status === "blocked" ||
      seedItem?.status === "blocked" ||
      (staticBlockedMints.has(mint) && !override) ||
      (!isCoreCurated && Boolean(raydium?.blacklist.has(mint)))
    ) {
      blockedSet.add(mint);
      pipeline.blocked += 1;
      continue;
    }

    const txyz = tokensXyz?.get(mint);
    const jup = jupiter?.get(mint);
    const sanc = sanctum?.get(mint);
    const ray = raydium?.mints.get(mint);
    const orc = orca?.get(mint);
    const bp = backpack?.get(mint);
    const sun = sunrise?.get(mint);
    const lp = mergedLaunchpads.get(mint);
    const d1Audit = d1TokenAudits?.get(mint);
    const liveVenues = venueDiscovery?.venuesByMint.get(mint);
    const cg = resolveCoingeckoMatch(
      mint,
      override?.coingeckoId ??
        seedItem?.coingeckoId ??
        txyz?.coingeckoId ??
        bp?.coingeckoId ??
        orc?.coingeckoId,
      coingecko,
    );

    // Resolve core identity fields with strict precedence (ignore empty strings from partial search records)
    const nonEmpty = (v: string | null | undefined): string | null =>
      typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
    const symbol =
      nonEmpty(override?.symbol) ??
      nonEmpty(seedItem?.symbol) ??
      nonEmpty(txyz?.symbol) ??
      nonEmpty(sanc?.symbol) ??
      nonEmpty(jup?.symbol) ??
      nonEmpty(ray?.symbol) ??
      nonEmpty(sun?.symbol) ??
      nonEmpty(bp?.symbol) ??
      nonEmpty(orc?.symbol) ??
      nonEmpty(lp?.symbol) ??
      nonEmpty(cg?.symbol) ??
      null;
    const name =
      nonEmpty(override?.name) ??
      nonEmpty(seedItem?.name) ??
      nonEmpty(txyz?.name) ??
      nonEmpty(sanc?.name) ??
      nonEmpty(jup?.name) ??
      nonEmpty(ray?.name) ??
      nonEmpty(bp?.name) ??
      nonEmpty(sun?.name) ??
      nonEmpty(orc?.name) ??
      nonEmpty(lp?.name) ??
      nonEmpty(cg?.name) ??
      null;

    if (!symbol || !name) {
      pipeline.dustOrUnpricedPruned += 1;
      continue;
    }

    const decimals: number | null =
      override?.decimals ??
      seedItem?.decimals ??
      jup?.decimals ??
      sanc?.decimals ??
      ray?.decimals ??
      txyz?.decimals ??
      bp?.decimals ??
      sun?.decimals ??
      orc?.decimals ??
      lp?.decimals ??
      d1Audit?.decimals ??
      null;

    const program: TokenProgram =
      override?.program ??
      seedItem?.program ??
      jup?.program ??
      sanc?.program ??
      ray?.program ??
      txyz?.program ??
      orc?.program ??
      lp?.program ??
      d1Audit?.program ??
      "spl-token";

    const advisory: TokenAdvisory =
      txyz?.advisory === "flagged" ? "flagged" : "none";

    const isJupVerified = Boolean(jup && !jup.enrichmentOnly);
    const isLaunchpadOnly = Boolean(
      lp && !isCoreCurated && !txyz && !isJupVerified && !sanc && !ray && !bp && !sun,
    );

    // Status precedence:
    //   KV Override > Pennysia seed > (advisory flagged -> listed) >
    //   tokens.xyz / Jupiter / Sanctum / Raydium / Backpack / Sunrise / 12-point RPC-verified Launchpads (verified) >
    //   Orca Whitelisted (verified only if passes strict safety + liquidity gates below, else listed)
    let status: TokenStatus;
    if (override) {
      status = override.status;
    } else if (seedItem) {
      status = seedItem.status;
    } else if (advisory === "flagged") {
      status = "listed";
    } else if (txyz || isJupVerified || sanc || ray || bp || sun || lp) {
      status = "verified";
    } else {
      status = "listed";
    }

    // Curated list memberships (deterministic Jupiter tag mapping + fail-closed exclusions)
    const jupClass = jup
      ? classifyJupiterTags(jup.tags, symbol, name)
      : { lists: [], excluded: false };

    if (!isCoreCurated && jupClass.excluded) {
      pipeline.deprecatedExcluded += 1;
      continue;
    }

    // Sources provenance
    const sources: string[] = [];
    if (override) sources.push("kv-override");
    if (seedItem) sources.push("pennysia");
    if (txyz) sources.push("tokens.xyz");
    if (isJupVerified) sources.push("jupiter");
    if (sanc) sources.push("sanctum");
    if (ray) sources.push("raydium");
    if (orc) sources.push("orca");
    if (bp) sources.push("backpack");
    if (sun) sources.push("sunrise");
    if (lp) sources.push("launchpads");
    if (cg) sources.push("coingecko");

    // Stage 3: Protected Blue-Chip Symbol Impersonation Guard
    const admissionSourceCount = [txyz, isJupVerified, sanc, ray, orc, bp, sun].filter(Boolean).length;
    if (
      isSymbolImpersonation({
        mint,
        symbol,
        isCoreCurated,
        hasTokensXyz: Boolean(txyz),
        isLaunchpadOnly,
        admissionSourceCount,
        protectedSymbols,
      })
    ) {
      pipeline.symbolImpersonationsBlocked += 1;
      continue;
    }

    const preliminaryLists: CuratedListId[] = override?.lists
      ? [...override.lists]
      : mergeCuratedLists(
          seedItem?.lists,
          txyz?.lists,
          sanc ? (["lsts"] as const) : undefined,
          bp?.isTokenizedEquity || sun?.isTokenizedEquity
            ? (["stocks", "rwas"] as const)
            : undefined,
          jupClass.lists.length > 0 ? jupClass.lists : undefined,
        );

    // Stage 5: Cross-Source Price Consensus & Stale CoinGecko Guard
    const onChainPriceUsd = jup?.priceUsd ?? lp?.priceUsd ?? null;
    const onChainLiquidityUsd = jup?.liquidityUsd ?? lp?.liquidityUsd ?? null;
    const onChainVolume24hUsd = jup?.volume24hUsd ?? lp?.volume24hUsd ?? null;
    const jupHasLiquidPrice =
      onChainPriceUsd !== null &&
      ((onChainLiquidityUsd ?? 0) >= 10_000 || (onChainVolume24hUsd ?? 0) >= 5_000);
    const cgPriceStale =
      cg?.priceUsd !== null &&
      cg?.priceUsd !== undefined &&
      cg.sparkline7d === null &&
      jupHasLiquidPrice &&
      Math.abs(cg.priceUsd - onChainPriceUsd!) / onChainPriceUsd! > 0.2;

    // 3+ source price consensus median guard (CoinGecko vs tokens.xyz vs Jupiter/on-chain):
    // When >= 3 independent sources report positive prices and liquid on-chain depth exists
    // (>= $10K), override CoinGecko if it deviates >20% from the 3-way median.
    const priceCandidates: Array<{ source: string; price: number }> = [];
    if (cg?.priceUsd !== null && cg?.priceUsd !== undefined && cg.priceUsd > 0) {
      priceCandidates.push({ source: "coingecko", price: cg.priceUsd });
    }
    if (txyz?.priceUsd !== null && txyz?.priceUsd !== undefined && txyz.priceUsd > 0) {
      priceCandidates.push({ source: "tokens.xyz", price: txyz.priceUsd });
    }
    if (jup?.priceUsd !== null && jup?.priceUsd !== undefined && jup.priceUsd > 0) {
      priceCandidates.push({ source: "jupiter", price: jup.priceUsd });
    } else if (lp?.priceUsd !== null && lp?.priceUsd !== undefined && lp.priceUsd > 0) {
      priceCandidates.push({ source: "launchpad", price: lp.priceUsd });
    }

    let consensusPriceUsd: number | null = null;
    if (
      !cgPriceStale &&
      priceCandidates.length >= 3 &&
      (onChainLiquidityUsd ?? 0) >= 10_000 &&
      cg?.priceUsd !== null &&
      cg?.priceUsd !== undefined
    ) {
      const sorted = priceCandidates.map((c) => c.price).sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median =
        sorted.length % 2 === 1
          ? sorted[mid]!
          : (sorted[mid - 1]! + sorted[mid]!) / 2;
      if (median > 0 && Math.abs(cg.priceUsd - median) / median > 0.2) {
        consensusPriceUsd = median;
      }
    }

    if (cgPriceStale || consensusPriceUsd !== null) {
      pipeline.stalePricesOverridden += 1;
    }

    const priceDivergencePct =
      !cgPriceStale && consensusPriceUsd === null && jupHasLiquidPrice
        ? computePriceDivergencePct(cg?.priceUsd ?? null, onChainPriceUsd, 15)
        : null;
    if (priceDivergencePct !== null) {
      pipeline.priceDivergenceWarnings += 1;
    }

    let observedPriceUsd: number | null = null;
    let priceProvenance: string | null = null;
    if (consensusPriceUsd !== null) {
      observedPriceUsd = consensusPriceUsd;
      priceProvenance = "consensus";
    } else if (cgPriceStale) {
      observedPriceUsd = onChainPriceUsd!;
      priceProvenance = jup?.priceUsd !== null && jup?.priceUsd !== undefined ? "jupiter" : "launchpad";
    } else if (cg?.priceUsd !== null && cg?.priceUsd !== undefined) {
      observedPriceUsd = cg.priceUsd;
      priceProvenance = "coingecko";
    } else if (txyz?.priceUsd !== null && txyz?.priceUsd !== undefined) {
      observedPriceUsd = txyz.priceUsd;
      priceProvenance = "tokens.xyz";
    } else if (jup?.priceUsd !== null && jup?.priceUsd !== undefined) {
      observedPriceUsd = jup.priceUsd;
      priceProvenance = "jupiter";
    } else if (lp?.priceUsd !== null && lp?.priceUsd !== undefined) {
      observedPriceUsd = lp.priceUsd;
      priceProvenance = "launchpad";
    }
    const lists: CuratedListId[] =
      preliminaryLists.length > 0 || override?.lists !== undefined
        ? preliminaryLists
        : mergeCuratedLists(
            inferSecondaryLists({
              mint,
              symbol,
              name,
              priceUsd: observedPriceUsd,
              jupTags: jup?.tags ?? lp?.tags,
            }),
          );

    // Metadata
    const logoUrl =
      override?.logoUrl !== undefined
        ? override.logoUrl
        : (SPOT_HOSTED_LOGOS.get(mint) ??
          pickBestLogoUrl([
            seedItem?.logoUrl,
            txyz?.logoUrl,
            jup?.logoUrl,
            cg?.logoUrl,
            sanc?.logoUrl,
            ray?.logoUrl,
            orc?.logoUrl,
            lp?.logoUrl,
          ]));

    const coingeckoId =
      override?.coingeckoId !== undefined
        ? override.coingeckoId
        : (seedItem?.coingeckoId ??
          cg?.coingeckoId ??
          txyz?.coingeckoId ??
          orc?.coingeckoId ??
          bp?.coingeckoId ??
          coingecko?.mintToId?.get(mint) ??
          null);

    const rawWebsite =
      override?.website !== undefined
        ? override.website
        : (seedItem?.website ?? txyz?.website ?? null);
    const website =
      rawWebsite && isSafeWebsiteUrl(rawWebsite) ? rawWebsite : null;

    const notes =
      override?.notes !== undefined
        ? override.notes
        : (seedItem?.notes ?? null);

    const mintAuthorityRevoked =
      d1Audit?.mintAuthorityRevoked ??
      jup?.mintAuthorityRevoked ??
      lp?.mintAuthorityDisabled ??
      null;
    const freezeAuthorityRevoked =
      d1Audit?.freezeAuthorityRevoked ??
      jup?.freezeAuthorityRevoked ??
      lp?.freezeAuthorityDisabled ??
      null;
    const organicScore = jup?.organicScore ?? lp?.organicScore ?? null;
    const topHoldersPct = jup?.topHoldersPct ?? lp?.topHoldersPct ?? null;
    const devBalancePct = lp?.devBalancePct ?? jup?.devBalancePct ?? null;
    const organicVolume24hUsd =
      lp?.organicVolume24hUsd ?? jup?.organicVolume24hUsd ?? null;
    const buyVolume24hUsd = jup?.buyVolume24hUsd ?? null;
    const sellVolume24hUsd =
      buyVolume24hUsd !== null
        ? (jup?.sellVolume24hUsd ?? null)
        : (jup?.sellVolume24hUsd ?? lp?.sellVolume24hUsd ?? null);
    const numSells24h = lp?.numSells24h ?? jup?.numSells24h ?? null;
    const rpcVerified =
      d1Audit?.rpcVerified === true
        ? true
        : (lp?.rpcVerified ?? (isCoreCurated ? true : null));
    const metadataMutable =
      d1Audit?.metadataMutable ?? lp?.metadataMutable ?? null;
    const graduatedPool = lp?.graduatedPool ?? jup?.graduatedPool ?? null;
    const createdAtMs =
      override?.genesisAt !== undefined
        ? override.genesisAt
        : (seedItem?.genesisAt ?? jup?.createdAtMs ?? lp?.createdAtMs ?? null);
    const rugcheckScore = d1Audit?.rugcheckScore ?? lp?.rugcheckScore ?? null;
    const lpLockedPct = d1Audit?.lpLockedPct ?? lp?.lpLockedPct ?? null;
    const roundtripSellable = d1Audit?.roundtripSellable ?? null;
    const roundtripLossBps = d1Audit?.roundtripLossBps ?? null;

    // Stage 4: Anti-Spoofing & Wash-Trading Metric Sanity Checks
    const isStockLike = lists.includes("stocks");
    const safeJup = sanitizeJupiterMarketMetrics({
      isStockLike,
      isCoreCurated,
      hasTokensXyz: Boolean(txyz),
      cgMarketCapUsd: cg?.marketCapUsd ?? null,
      jupMarketCapUsd: jup?.marketCapUsd ?? lp?.marketCapUsd ?? null,
      jupFdvUsd: jup?.fdvUsd ?? lp?.fdvUsd ?? null,
      jupVolume24hUsd: jup?.volume24hUsd ?? lp?.volume24hUsd ?? null,
      jupVolume1hUsd: jup?.volume1hUsd ?? lp?.volume1hUsd ?? null,
      jupLiquidityUsd: jup?.liquidityUsd ?? lp?.liquidityUsd ?? null,
    });

    const observedLiquidityUsd = safeJup.liquidityUsd ?? txyz?.liquidityUsd ?? null;
    const liquidityProvenance: string | null =
      safeJup.liquidityUsd !== null
        ? jup?.liquidityUsd !== null && jup?.liquidityUsd !== undefined
          ? "jupiter"
          : "launchpad"
        : txyz?.liquidityUsd !== null && txyz?.liquidityUsd !== undefined
          ? "tokens.xyz"
          : null;

    const observedVolume24hUsd =
      cg?.volume24hUsd ?? txyz?.volume24hUsd ?? safeJup.volume24hUsd ?? null;
    const volumeProvenance: string | null =
      cg?.volume24hUsd !== null && cg?.volume24hUsd !== undefined
        ? "coingecko"
        : txyz?.volume24hUsd !== null && txyz?.volume24hUsd !== undefined
          ? "tokens.xyz"
          : safeJup.volume24hUsd !== null
            ? jup?.volume24hUsd !== null && jup?.volume24hUsd !== undefined
              ? "jupiter"
              : "launchpad"
            : null;

    // For tokenized equities/ETFs, never trust uncorroborated tokens.xyz mcap/fdv
    // when on-chain DEX liquidity is negligible (< $10K) — prevents $584M CLSKx / $66M WBDx distortion.
    const safeTxyzMcap =
      isStockLike && (observedLiquidityUsd ?? 0) < 10_000
        ? null
        : (txyz?.marketCapUsd ?? null);
    const safeTxyzFdv =
      isStockLike && (observedLiquidityUsd ?? 0) < 10_000
        ? null
        : (txyz?.fdvUsd ?? null);

    // Derive exact observed 24h % change from real 7D sparkline trailing 24h observations
    // (CoinGecko or Jupiter Datapi on-chain candles) ONLY when upstream omitted change24hPct.
    let derivedChange24hPct: number | null = null;
    let change24hProvenance: string | null = null;
    if (cgPriceStale || consensusPriceUsd !== null) {
      if (jup?.change24hPct !== null && jup?.change24hPct !== undefined) {
        derivedChange24hPct = jup.change24hPct;
        change24hProvenance = "jupiter";
      } else if (lp?.change24hPct !== null && lp?.change24hPct !== undefined) {
        derivedChange24hPct = lp.change24hPct;
        change24hProvenance = "launchpad";
      }
    } else if (cg?.change24hPct !== null && cg?.change24hPct !== undefined) {
      derivedChange24hPct = cg.change24hPct;
      change24hProvenance = "coingecko";
    } else if (txyz?.change24hPct !== null && txyz?.change24hPct !== undefined) {
      derivedChange24hPct = txyz.change24hPct;
      change24hProvenance = "tokens.xyz";
    } else if (jup?.change24hPct !== null && jup?.change24hPct !== undefined) {
      derivedChange24hPct = jup.change24hPct;
      change24hProvenance = "jupiter";
    } else if (lp?.change24hPct !== null && lp?.change24hPct !== undefined) {
      derivedChange24hPct = lp.change24hPct;
      change24hProvenance = "launchpad";
    }

    const sparkSource =
      cg?.sparkline7d
        ? "coingecko"
        : jupiterSparklines?.get(mint)
          ? "jupiter"
          : d1OnChainSparklines?.get(mint)
            ? "d1"
            : null;
    const realSpark7d =
      cg?.sparkline7d ??
      jupiterSparklines?.get(mint) ??
      d1OnChainSparklines?.get(mint) ??
      null;
    // Reject impossible thin-pool 24h spikes (e.g. +1,475,314% on a $32 pool) before sparkline fallback
    if (
      derivedChange24hPct !== null &&
      (!Number.isFinite(derivedChange24hPct) ||
        derivedChange24hPct > 5_000 ||
        derivedChange24hPct < -99.99 ||
        ((change24hProvenance === "jupiter" || change24hProvenance === "launchpad") &&
          (observedLiquidityUsd ?? 0) < 10_000 &&
          Math.abs(derivedChange24hPct) > 500))
    ) {
      derivedChange24hPct = null;
      change24hProvenance = null;
    }
    if (derivedChange24hPct === null && realSpark7d && realSpark7d.length >= 12) {
      const sliceCount =
        realSpark7d.length >= 140
          ? 25
          : Math.max(2, Math.round((realSpark7d.length - 1) / 7) + 1);
      const start24 = realSpark7d[Math.max(0, realSpark7d.length - sliceCount)];
      const end24 = realSpark7d[realSpark7d.length - 1];
      if (
        typeof start24 === "number" &&
        typeof end24 === "number" &&
        start24 > 0 &&
        end24 > 0
      ) {
        derivedChange24hPct = ((end24 - start24) / start24) * 100;
        change24hProvenance = sparkSource === "d1" ? "jupiter" : sparkSource;
      }
    }

    const observedMarketCapUsd =
      cgPriceStale || consensusPriceUsd !== null
        ? (safeJup.marketCapUsd ?? safeTxyzMcap ?? cg?.marketCapUsd ?? null)
        : (cg?.marketCapUsd ?? safeTxyzMcap ?? safeJup.marketCapUsd);
    const marketCapProvenance: string | null =
      observedMarketCapUsd === null
        ? null
        : cgPriceStale || consensusPriceUsd !== null
          ? safeJup.marketCapUsd !== null
            ? jup?.marketCapUsd !== null && jup?.marketCapUsd !== undefined
              ? "jupiter"
              : "launchpad"
            : safeTxyzMcap !== null
              ? "tokens.xyz"
              : "coingecko"
          : cg?.marketCapUsd !== null && cg?.marketCapUsd !== undefined
            ? "coingecko"
            : safeTxyzMcap !== null
              ? "tokens.xyz"
              : jup?.marketCapUsd !== null && jup?.marketCapUsd !== undefined
                ? "jupiter"
                : "launchpad";

    let observedHolders: number | null = null;
    let holdersProvenance: string | null = null;
    if (jup?.holders !== null && jup?.holders !== undefined) {
      observedHolders = jup.holders;
      holdersProvenance = "jupiter";
    } else if (lp?.holders !== null && lp?.holders !== undefined) {
      observedHolders = lp.holders;
      holdersProvenance = "launchpad";
    } else if (txyz?.holders !== null && txyz?.holders !== undefined) {
      observedHolders = txyz.holders;
      holdersProvenance = "tokens.xyz";
    } else if (d1Audit?.holdersCount !== null && d1Audit?.holdersCount !== undefined) {
      observedHolders = d1Audit.holdersCount;
      holdersProvenance = "solana-rpc";
    }

    const provenance: MarketProvenance = {
      price: priceProvenance,
      change24h: change24hProvenance,
      marketCap: marketCapProvenance,
      volume24h: volumeProvenance,
      liquidity: liquidityProvenance,
      holders: holdersProvenance,
      sparkline7d: sparkSource,
    };

    const market: TokenMarket = {
      priceUsd: observedPriceUsd,
      change1hPct:
        cgPriceStale || consensusPriceUsd !== null
          ? (jup?.change1hPct ?? lp?.change1hPct ?? null)
          : (cg?.change1hPct ??
            txyz?.change1hPct ??
            jup?.change1hPct ??
            lp?.change1hPct ??
            null),
      change24hPct: derivedChange24hPct,
      change7dPct: cgPriceStale || consensusPriceUsd !== null ? null : (cg?.change7dPct ?? null),
      marketCapUsd: observedMarketCapUsd,
      fdvUsd:
        cgPriceStale || consensusPriceUsd !== null
          ? (safeJup.fdvUsd ?? safeTxyzFdv ?? cg?.fdvUsd ?? null)
          : (cg?.fdvUsd ?? safeTxyzFdv ?? safeJup.fdvUsd),
      marketCapRank: cg?.marketCapRank ?? null,
      volume24hUsd: observedVolume24hUsd,
      circulatingSupply:
        cg?.circulatingSupply ??
        jup?.circulatingSupply ??
        lp?.circulatingSupply ??
        txyz?.circulatingSupply ??
        null,
      totalSupply:
        cg?.totalSupply ??
        jup?.totalSupply ??
        lp?.totalSupply ??
        txyz?.totalSupply ??
        null,
      maxSupply: cg?.maxSupply ?? null,
      liquidityUsd: observedLiquidityUsd,
      holders: observedHolders,
      solanaVolume24hUsd: safeJup.volume24hUsd,
      buyVolume24hUsd,
      sellVolume24hUsd,
      // Suppress noisy 0%/100% buy-flow ratios on dust Solana volume (< $5,000/24h)
      buySharePct:
        buyVolume24hUsd !== null &&
        sellVolume24hUsd !== null &&
        buyVolume24hUsd + sellVolume24hUsd >= 5_000
          ? Math.round(
              (buyVolume24hUsd / (buyVolume24hUsd + sellVolume24hUsd)) * 1000,
            ) / 10
          : null,
      volume1hUsd: safeJup.volume1hUsd ?? txyz?.volume1hUsd ?? null,
      trades1h: jup?.trades1h ?? lp?.trades1h ?? txyz?.trades1h ?? null,
      traders1h: jup?.traders1h ?? lp?.traders1h ?? txyz?.traders1h ?? null,
      trades24h: jup?.trades24h ?? lp?.trades24h ?? txyz?.trades24h ?? null,
      traders24h: jup?.traders24h ?? lp?.traders24h ?? txyz?.traders24h ?? null,
      sparkline7d: realSpark7d,
      provenance,
    };

    const originInfo = classifyTokenOrigin({
      mint,
      symbol,
      name,
      lists,
      sources,
      launchpad: lp?.launchpad ?? jup?.launchpad ?? null,
      isBackpackEquity: Boolean(bp?.isTokenizedEquity),
      sunriseOriginChain: sun?.originChain ?? null,
      sunriseBridgeRoute: sun?.bridgeRoute ?? null,
    });

    const isMarketHours = isWeekdayMarketHoursAsset({
      symbol,
      name,
      lists,
      jupTags: jup?.tags,
      isBackpackEquity: Boolean(bp?.isTokenizedEquity),
      isSunriseEquity: Boolean(sun?.isTokenizedEquity),
    });

    // Weekend/off-hours market-hours helpers: verified Ondo *on RFQ equities and
    // verified tokenized equities, ETFs, PreStocks, leveraged stocks, and commodities.
    const isVerifiedOndoRfqEquity =
      Boolean(isJupVerified) &&
      symbol.endsWith("on") &&
      name.trim().length > 0 &&
      Boolean(jup?.tags.includes("ondo") || originInfo.issuer?.id === "ondo") &&
      (lists.includes("stocks") || lists.includes("rwas")) &&
      (market.holders === null || market.holders >= 1);

    const hasUncorroboratedDistortedStockPrice =
      isStockLike &&
      market.priceUsd !== null &&
      market.priceUsd > 10_000 &&
      (market.liquidityUsd ?? 0) < 1_000 &&
      !cg?.priceUsd &&
      !txyz?.priceUsd;

    const hasUncorroboratedExtremePrice =
      market.priceUsd !== null &&
      market.priceUsd > 250_000 &&
      (market.volume24hUsd ?? 0) < 10_000 &&
      (market.liquidityUsd ?? 0) < 10_000;

    const hasDustPoolOnly =
      market.liquidityUsd !== null &&
      market.liquidityUsd > 0 &&
      market.liquidityUsd < 10 &&
      (market.volume24hUsd ?? 0) < 500 &&
      !cg?.priceUsd &&
      !txyz?.priceUsd;

    const isVerifiedShiftEquity =
      Boolean(isJupVerified) &&
      (Boolean(jup?.tags.includes("shift")) || originInfo.issuer?.id === "shift") &&
      (market.holders ?? 0) >= 50 &&
      market.priceUsd !== null &&
      market.priceUsd <= 10_000 &&
      name.trim().length > 0;

    const isVerifiedWeekendMarketHoursAsset =
      isMarketHours &&
      name.trim().length > 0 &&
      !hasUncorroboratedDistortedStockPrice &&
      !hasDustPoolOnly &&
      (Boolean(isJupVerified) ||
        Boolean(bp?.isTokenizedEquity) ||
        Boolean(sun?.isTokenizedEquity)) &&
      ((market.holders !== null &&
        market.holders >= 10 &&
        (market.liquidityUsd === null ||
          market.liquidityUsd === 0 ||
          market.liquidityUsd >= 10)) ||
        (market.liquidityUsd !== null && market.liquidityUsd >= 500) ||
        (market.volume24hUsd !== null && market.volume24hUsd >= 500));

    // Stage 4b: Active Curated Quality Gate (production data hygiene)
    // Preserve advisory-flagged tokens (status="listed") so direct /token/:mint lookups
    // display the Caution Banner; they remain excluded from the verified directory.
    if (!isCoreCurated && advisory !== "flagged") {
      // Always exclude legacy insolvent Sollet wrapped shells (soETH, soBTC, etc.)
      if (/^so[A-Z]{2,5}$/.test(symbol) || /\(Sollet\)/i.test(name)) {
        pipeline.deprecatedExcluded += 1;
        continue;
      }
      // Exclude non-core tokens if universal D1 audit confirmed an explicit honeypot/sell-block
      // or RugCheck danger flag on a non-institutional token.
      if (d1Audit?.roundtripSellable === false) {
        pipeline.blocked += 1;
        continue;
      }
      if (market.priceUsd === null) {
        pipeline.dustOrUnpricedPruned += 1;
        continue;
      }
      if (hasUncorroboratedDistortedStockPrice || hasUncorroboratedExtremePrice) {
        pipeline.dustOrUnpricedPruned += 1;
        continue;
      }
      const liqUsd = market.liquidityUsd ?? 0;
      const volUsd = market.volume24hUsd ?? 0;
      const holdersCount = market.holders ?? 0;
      const isInstitutionalOrRfqAsset =
        lists.includes("stablecoins") ||
        lists.includes("rwas") ||
        lists.includes("stocks");

      // RFQ / mint-redeem / custom-pool institutional assets (e.g., AUSD, PAXG, EURCV, AUDD,
      // Ondo *on stocks, Backpack Securities .US stocks, Sunrise gateway assets, Perena USD*,
      // verified Shift leveraged equities, and verified xStocks RFQ/active assets) settle outside
      // standard AMM LP pools.
      const passesRfqInstitutionalTrack =
        isVerifiedOndoRfqEquity ||
        isVerifiedShiftEquity ||
        isVerifiedWeekendMarketHoursAsset ||
        (isInstitutionalOrRfqAsset &&
          (Boolean(txyz) || Boolean(jup) || Boolean(bp) || Boolean(sun)) &&
          volUsd >= 25_000) ||
        (holdersCount >= 500 && volUsd >= 50_000 && Boolean(jup));

      // Tokenized equities/ETFs without RFQ volume must have real AMM liquidity (>= $2,500)
      if (isStockLike && !passesRfqInstitutionalTrack && liqUsd < 2_500 && volUsd < 10_000) {
        pipeline.dustOrUnpricedPruned += 1;
        continue;
      }

      // Enforce real Solana on-chain liquidity + activity floor across non-core tokens
      const hasRealSolanaLiquidity =
        passesRfqInstitutionalTrack ||
        liqUsd >= 1_000 ||
        (market.liquidityUsd === null && volUsd >= 50_000);
      const hasHealthyActivity =
        passesRfqInstitutionalTrack ||
        liqUsd >= 25_000 ||
        (Boolean(isJupVerified) && liqUsd >= 5_000) ||
        (liqUsd >= 10_000 && volUsd >= 150) ||
        (liqUsd >= 2_500 && volUsd >= 250 && holdersCount >= 100) ||
        (liqUsd >= 1_000 && volUsd >= 500 && holdersCount >= 200) ||
        (market.liquidityUsd === null && volUsd >= 50_000);
      // Bucket 1: exempt verified LSTs, PreStocks, regulated fiat stablecoins, and RWAs
      // with real liquidity (>= $10K) from the 50-holder floor (e.g., orcaSOL, fmSOL, DATABRICKS, GBPA).
      const isLstOrPreStockOrRegulated =
        lists.includes("lsts") ||
        Boolean(sanc) ||
        isInstitutionalOrRfqAsset ||
        originInfo.origin.category === "regulated-issuer" ||
        originInfo.origin.category === "stake-pool-lst";
      const hasTinyHolderShell =
        market.holders !== null &&
        market.holders < 50 &&
        liqUsd < 250_000 &&
        !originInfo.isMintRedeemRwa &&
        !isVerifiedOndoRfqEquity &&
        !(isVerifiedWeekendMarketHoursAsset && (liqUsd >= 10_000 || holdersCount >= 10)) &&
        !(isLstOrPreStockOrRegulated && liqUsd >= 10_000) &&
        !(isInstitutionalOrRfqAsset && Boolean(txyz) && volUsd >= 1_000_000);
      if (
        logoUrl === null ||
        !hasRealSolanaLiquidity ||
        !hasHealthyActivity ||
        hasTinyHolderShell
      ) {
        pipeline.dustOrUnpricedPruned += 1;
        continue;
      }
      // Orca-only whitelisted tokens earn verified status once backed by real liquidity/volume
      // plus CoinGecko corroboration or revoked authorities & >=100 holders.
      if (status === "listed" && advisory === "none" && orc) {
        const hasDeepActivity = liqUsd >= 5_000 || volUsd >= 2_500;
        const safeAuthorities =
          mintAuthorityRevoked === true &&
          freezeAuthorityRevoked === true &&
          holdersCount >= 100;
        if (hasDeepActivity && (Boolean(cg) || safeAuthorities)) {
          status = "verified";
        }
      }
    }

    const riskFlags = computeTokenRiskFlags({
      advisory,
      mintAuthorityRevoked,
      freezeAuthorityRevoked,
      organicScore,
      topHoldersPct,
      devBalancePct,
      liquidityUsd: market.liquidityUsd,
      sellVolume24hUsd,
      numSells24h,
      priceDivergencePct,
      rpcVerified,
      metadataMutable,
      graduatedPool,
      rugcheckScore,
      lpLockedPct,
      roundtripSellable,
      expectedIssuerAuthority: originInfo.expectedIssuerAuthority,
      admissionSourceCount,
      isCoreCurated,
    });

    const trustTier = computeTrustTier({
      advisory,
      isCoreCurated,
      isLaunchpadOnly,
      sources,
    });
    const verificationTier: "canonical" | "auto-verified" | "flagged" =
      advisory === "flagged"
        ? "flagged"
        : trustTier === "core-curated" || trustTier === "multi-source"
          ? "canonical"
          : "auto-verified";

    const isNativeSol = mint === SOL_NATIVE_MINT;
    if (isNativeSol) {
      for (let i = sources.length - 1; i >= 0; i -= 1) {
        if (sources[i] === "dex-native") sources.splice(i, 1);
      }
    }

    const risk: TokenRisk = {
      mintAuthorityRevoked,
      freezeAuthorityRevoked,
      organicScore,
      topHoldersPct,
      devBalancePct,
      organicVolume24hUsd,
      sellVolume24hUsd,
      numSells24h,
      rpcVerified,
      metadataMutable,
      graduatedPool,
      createdAtMs,
      rugcheckScore: isNativeSol ? null : rugcheckScore,
      lpLockedPct: isNativeSol ? null : lpLockedPct,
      verificationTier,
      roundtripSellable: isNativeSol ? null : roundtripSellable,
      roundtripLossBps: isNativeSol ? null : roundtripLossBps,
      authorityContext: originInfo.authorityContext,
      flags: riskFlags,
    };

    const twitter = normalizeOfficialTwitterUrl(
      override?.twitter !== undefined ? override.twitter : seedItem?.twitter,
    );
    const telegram = normalizeOfficialTelegramUrl(
      override?.telegram !== undefined ? override.telegram : seedItem?.telegram,
    );
    const discord = normalizeOfficialDiscordUrl(
      override?.discord !== undefined ? override.discord : seedItem?.discord,
    );
    const github = normalizeOfficialGithubUrl(
      override?.github !== undefined ? override.github : seedItem?.github,
    );
    const socials =
      twitter || telegram || discord || github
        ? { twitter, telegram, discord, github }
        : null;

    // Unified cross-platform presence (registries + live Solana DEX venues + launchpad)
    const listedOnSet = new Set<string>();
    for (const s of sources) {
      if (s !== "kv-override" && s !== "launchpads") {
        listedOnSet.add(s);
      }
    }
    if (lp?.launchpad) listedOnSet.add(lp.launchpad);
    else if (jup?.launchpad) listedOnSet.add(jup.launchpad);
    if (lp?.listedVenues) {
      for (const v of lp.listedVenues) listedOnSet.add(v);
    }
    if (liveVenues) {
      for (const v of liveVenues) listedOnSet.add(v);
    }
    if (isNativeSol) {
      listedOnSet.delete("dex-native");
    }
    const listedOn = Array.from(listedOnSet);

    // Stage 6: Deterministic Trust Tier
    pipeline.tierCounts[trustTier] += 1;

    tokens.push({
      mint,
      symbol,
      name,
      decimals,
      program,
      status,
      lists,
      sources,
      logoUrl,
      coingeckoId,
      website,
      notes,
      advisory,
      risk,
      market,
      socials,
      trustTier,
      launchpad: isNativeSol ? null : (lp?.launchpad ?? jup?.launchpad ?? null),
      priceDivergencePct,
      listedOn,
      origin: originInfo.origin,
      issuer: originInfo.issuer,
      ...((originInfo.isMintRedeemRwa &&
        (market.liquidityUsd === null || market.liquidityUsd === 0)) ||
      (isMarketHours &&
        (market.liquidityUsd === null || market.liquidityUsd === 0)) ||
      (isVerifiedOndoRfqEquity &&
        (market.liquidityUsd === null || market.liquidityUsd < 1_000))
        ? { settlementMode: "mint-redeem" as const }
        : {}),
      ...(isMarketHours ? { tradingHours: "weekdays" as const } : {}),
    });
  }

  // Stage 4c: Duplicate-Symbol Dead-Clone Pruner
  // When multiple non-core-curated tokens share an identical uppercase ticker (e.g. migrated
  // v1 tokens or abandoned clones alongside a liquid leader), prune dormant duplicates.
  const byUpperSym = new Map<string, RegistryToken[]>();
  for (const t of tokens) {
    const k = t.symbol.trim().toUpperCase();
    let arr = byUpperSym.get(k);
    if (!arr) {
      arr = [];
      byUpperSym.set(k, arr);
    }
    arr.push(t);
  }
  const deadCloneMints = new Set<string>();
  for (const group of byUpperSym.values()) {
    if (group.length < 2) continue;
    let leaderLiq = 0;
    let leaderVol = 0;
    for (const item of group) {
      if ((item.market.liquidityUsd ?? 0) > leaderLiq) {
        leaderLiq = item.market.liquidityUsd ?? 0;
      }
      if ((item.market.volume24hUsd ?? 0) > leaderVol) {
        leaderVol = item.market.volume24hUsd ?? 0;
      }
    }
    if (leaderLiq < 25_000 && leaderVol < 10_000) continue;
    for (const item of group) {
      const isCore =
        item.sources.includes("pennysia") || item.sources.includes("kv-override");
      if (isCore) continue;
      const itemLiq = item.market.liquidityUsd ?? 0;
      const itemVol = item.market.volume24hUsd ?? 0;
      if (
        itemVol < 500 &&
        itemVol < leaderVol * 0.02 &&
        itemLiq < leaderLiq * 0.15
      ) {
        deadCloneMints.add(item.mint);
      }
    }
  }
  if (deadCloneMints.size > 0) {
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      const item = tokens[i];
      if (!item || !deadCloneMints.has(item.mint)) continue;
      if (item.trustTier) {
        pipeline.tierCounts[item.trustTier] = Math.max(
          0,
          pipeline.tierCounts[item.trustTier] - 1,
        );
      }
      pipeline.dustOrUnpricedPruned += 1;
      tokens.splice(i, 1);
    }
  }

  // Sort cleanly: SOL (featured native asset) always #1, then Pennysia-verified,
  // marketCapUsd desc, marketCapRank asc, volume24hUsd desc, curated seed order, symbol asc, mint asc.
  tokens.sort((a, b) => {
    if (a.mint === SOL_NATIVE_MINT && b.mint !== SOL_NATIVE_MINT) return -1;
    if (b.mint === SOL_NATIVE_MINT && a.mint !== SOL_NATIVE_MINT) return 1;

    const tierDiff = sortTier(a) - sortTier(b);
    if (tierDiff !== 0) return tierDiff;

    const mcapDiff = compareDescNullable(
      a.market.marketCapUsd,
      b.market.marketCapUsd,
    );
    if (mcapDiff !== 0) return mcapDiff;

    const rankDiff = compareAscNullable(
      a.market.marketCapRank,
      b.market.marketCapRank,
    );
    if (rankDiff !== 0) return rankDiff;

    const volDiff = compareDescNullable(
      a.market.volume24hUsd,
      b.market.volume24hUsd,
    );
    if (volDiff !== 0) return volDiff;

    const aKvOnly =
      a.sources.includes("kv-override") && !a.sources.includes("pennysia");
    const bKvOnly =
      b.sources.includes("kv-override") && !b.sources.includes("pennysia");
    if (aKvOnly !== bKvOnly) return aKvOnly ? -1 : 1;

    const aSeedIdx = seedOrder.get(a.mint);
    const bSeedIdx = seedOrder.get(b.mint);
    if (aSeedIdx !== undefined && bSeedIdx !== undefined) {
      return aSeedIdx - bSeedIdx;
    }

    const symDiff = a.symbol.localeCompare(b.symbol, "en", {
      sensitivity: "base",
    });
    if (symDiff !== 0) return symDiff;

    return a.mint.localeCompare(b.mint);
  });

  // Compute live list counts and verifiedMints
  const listCounts = new Map<CuratedListId, number>();
  for (const id of CURATED_LIST_IDS) {
    listCounts.set(id, 0);
  }

  const verifiedMints: string[] = [];
  for (const token of tokens) {
    if (token.status === "verified") {
      verifiedMints.push(token.mint);
    }
    for (const listId of token.lists) {
      listCounts.set(listId, (listCounts.get(listId) ?? 0) + 1);
    }
  }

  const lists: RegistryListInfo[] = CURATED_LIST_SPECS.map((spec) => ({
    id: spec.id,
    label: spec.label,
    description: spec.description,
    count: listCounts.get(spec.id) ?? 0,
  }));

  const sourcesActive: string[] = ["pennysia"];
  if (overrides.length > 0) sourcesActive.push("kv-override");
  if (tokensXyz && tokensXyz.size > 0) sourcesActive.push("tokens.xyz");
  if (jupiter && jupiter.size > 0) sourcesActive.push("jupiter");
  if (sanctum && sanctum.size > 0) sourcesActive.push("sanctum");
  if (raydium && raydium.mints.size > 0) sourcesActive.push("raydium");
  if (orca && orca.size > 0) sourcesActive.push("orca");
  if (backpack && backpack.size > 0) sourcesActive.push("backpack");
  if (sunrise && sunrise.size > 0) sourcesActive.push("sunrise");
  if (mergedLaunchpads.size > 0) sourcesActive.push("launchpads");
  if (venueDiscovery && venueDiscovery.activeVenues.length > 0) {
    for (const v of venueDiscovery.activeVenues) {
      if (!sourcesActive.includes(v)) sourcesActive.push(v);
    }
  }
  if (coingecko && (coingecko.byMint.size > 0 || coingecko.byId.size > 0)) {
    sourcesActive.push("coingecko");
  }

  const hasLiveUpstreams =
    (tokensXyz?.size ?? 0) > 0 ||
    (jupiter?.size ?? 0) > 0 ||
    (sanctum?.size ?? 0) > 0 ||
    (raydium?.mints.size ?? 0) > 0 ||
    (orca?.size ?? 0) > 0 ||
    (backpack?.size ?? 0) > 0 ||
    (sunrise?.size ?? 0) > 0 ||
    mergedLaunchpads.size > 0 ||
    (coingecko?.byMint.size ?? 0) > 0 ||
    (coingecko?.byId.size ?? 0) > 0;

  const updatedAt =
    hasLiveUpstreams && options.nowMs !== undefined
      ? Math.max(maxUpdatedAt, Math.trunc(options.nowMs))
      : maxUpdatedAt;

  const blockedMints = Array.from(blockedSet).sort();
  pipeline.publishedTotal = tokens.length;

  return {
    updatedAt,
    totalCount: tokens.length,
    verifiedCount: verifiedMints.length,
    sourcesActive,
    lists,
    tokens,
    verifiedMints,
    blockedMints,
    pipeline,
  };
}

/**
 * Produces the showcase list of strictly verified tokens safe for public directory display
 * (excludes blocked, unverified, and advisory-flagged/listed tokens so 100% of showcase
 * tokens are verified).
 */
export function selectShowcaseTokens(
  snapshot: PennysiaPrivateRegistryPayload,
): RegistryToken[] {
  const blocked = new Set(snapshot.blockedMints);
  return snapshot.tokens.filter(
    (token) =>
      token.status === "verified" &&
      token.advisory !== "flagged" &&
      !blocked.has(token.mint),
  );
}

/**
 * Strips UI-only detail fields from `token`, `token.risk`, and `token.market`
 * for `/private/v1/tokens` and Worker RPC callers so UPB's wire payload stays
 * lean and 100% backward-compatible.
 */
export function toPrivateApiSnapshot(
  snapshot: PennysiaPrivateRegistryPayload,
): PennysiaPrivateRegistryPayload {
  const { pipeline: _pipe, ...compactSnapshot } = snapshot;
  return {
    ...compactSnapshot,
    tokens: snapshot.tokens.map((token) => {
      const {
        solanaVolume24hUsd: _sv24,
        buyVolume24hUsd: _bv24,
        sellVolume24hUsd: _selv24,
        buySharePct: _bsp,
        sparkline7d: _s,
        volume1hUsd: _v1,
        trades1h: _t1,
        traders1h: _u1,
        trades24h: _t24,
        traders24h: _u24,
        provenance: _prov,
        ...compactMarket
      } = token.market;
      const {
        topHoldersPct: _th,
        devBalancePct: _db,
        organicVolume24hUsd: _ov,
        sellVolume24hUsd: _sv,
        numSells24h: _ns,
        rpcVerified: _rv,
        metadataMutable: _mm,
        graduatedPool: _gp,
        createdAtMs: _ca,
        rugcheckScore: _rc,
        lpLockedPct: _lpLock,
        verificationTier: _vt,
        roundtripSellable: _rs,
        roundtripLossBps: _rl,
        authorityContext: _ac,
        flags: _fl,
        ...compactRisk
      } = token.risk;
      const {
        socials: _soc,
        trustTier: _tt,
        launchpad: _lp,
        priceDivergencePct: _pd,
        listedOn: _lo,
        origin: _orig,
        issuer: _iss,
        settlementMode: _sm,
        tradingHours: _trh,
        ...compactToken
      } = token;
      return {
        ...compactToken,
        risk: compactRisk,
        market: compactMarket,
      };
    }),
  };
}

function roundSig(value: number, sigDigits = 5): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  return Number(value.toPrecision(sigDigits));
}

function roundFixed(
  value: number | null | undefined,
  decimals = 2,
): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function downsampleSparkline(
  points: readonly number[] | null | undefined,
  maxPoints = 36,
): readonly number[] | null {
  if (!points || points.length < 2) return null;
  if (points.length <= maxPoints) {
    const out: number[] = [];
    for (const v of points) {
      if (typeof v === "number" && Number.isFinite(v)) {
        out.push(roundSig(v));
      }
    }
    return out.length >= 2 ? out : null;
  }
  const out: number[] = [];
  const lastIdx = points.length - 1;
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.round((i * lastIdx) / (maxPoints - 1));
    const v = points[idx];
    if (typeof v === "number" && Number.isFinite(v)) {
      out.push(roundSig(v));
    }
  }
  return out.length >= 2 ? out : null;
}

function computeSsotEtag(
  tokens: readonly SsotRegistryToken[],
  blockedMints: readonly string[],
): string {
  // Dual 32-bit FNV-1a content hashes over all SSOT token fields + sorted blocked mints
  // (never hashes wall-clock updatedAt, so unchanged refreshes keep 304 and any metadata/sparkline edit busts ETag).
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const feed = (str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ ((c + i) & 0xff), 0x01000193) >>> 0;
    }
  };
  feed(`v2|${tokens.length}|${blockedMints.length}`);
  for (const bm of blockedMints) feed(`|b:${bm}`);
  for (const t of tokens) {
    const sp = t.market.sparkline7d;
    const spTag = sp && sp.length >= 2 ? `${sp.length}:${sp[0]}:${sp[sp.length - 1]}` : "";
    const soc = t.socials
      ? `${t.socials.twitter ?? ""},${t.socials.telegram ?? ""},${t.socials.discord ?? ""},${t.socials.github ?? ""}`
      : "";
    feed(
      `|${t.mint}:${t.status}:${t.symbol}:${t.name}:${t.decimals ?? ""}:${t.program}:${t.advisory}:${t.logoUrl ?? ""}:${t.coingeckoId ?? ""}:${t.website ?? ""}:${soc}:${t.lists.join(",")}:${t.listedOn.join(",")}:${t.origin}:${t.issuer?.id ?? ""}:${t.settlementMode}:${t.tradingHours}:${t.createdAtMs ?? ""}:${t.market.priceUsd ?? ""}:${t.market.change24hPct ?? ""}:${t.market.marketCapUsd ?? ""}:${t.market.volume24hUsd ?? ""}:${t.market.liquidityUsd ?? ""}:${t.market.holders ?? ""}:${t.market.buySharePct ?? ""}:${spTag}`,
    );
  }
  const hex =
    h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
  return `W/"v2-${hex}"`;
}

function resolveMetricScope(
  value: number | null,
  provenance: string | null | undefined,
): MetricScope {
  if (value === null) return null;
  if (provenance === "coingecko") return "global";
  return "solana";
}

/**
 * Produces the canonical SSOT v2 payload for downstream Pennysia apps (UPB, APIs,
 * Workers) via `/private/v2/tokens` and `getSsotRegistry()` RPC.
 * Preserves origin, issuer, venue listings, trust tier, genesis/createdAtMs,
 * scope-separated global vs. Solana metrics, buy/sell flow, and compact 7D sparklines.
 */
export function toSsotApiSnapshot(
  snapshot: PennysiaPrivateRegistryPayload,
): PennysiaSsotRegistryPayload {
  const tokens: SsotRegistryToken[] = snapshot.tokens.map((token) => ({
    mint: token.mint,
    symbol: token.symbol,
    name: token.name,
    decimals: token.decimals,
    program: token.program,
    status: token.status,
    lists: token.lists,
    sources: token.sources,
    listedOn: token.listedOn ?? [],
    logoUrl: token.logoUrl,
    coingeckoId: token.coingeckoId,
    website: token.website,
    socials: token.socials ?? null,
    advisory: token.advisory,
    trustTier: token.trustTier ?? "active-verified",
    origin: token.origin?.category ?? "solana-protocol",
    originLabel: token.origin?.label ?? "Solana protocol",
    issuer: token.issuer ?? null,
    settlementMode: token.settlementMode ?? "amm",
    tradingHours: token.tradingHours ?? "24/7",
    createdAtMs: token.risk.createdAtMs ?? null,
    risk: {
      mintAuthorityRevoked: token.risk.mintAuthorityRevoked,
      freezeAuthorityRevoked: token.risk.freezeAuthorityRevoked,
      organicScore: roundFixed(token.risk.organicScore, 1),
    },
    market: {
      priceUsd: token.market.priceUsd,
      change1hPct: roundFixed(token.market.change1hPct, 4),
      change24hPct: roundFixed(token.market.change24hPct, 4),
      change7dPct: roundFixed(token.market.change7dPct, 4),
      marketCapUsd: roundFixed(token.market.marketCapUsd, 2),
      fdvUsd: roundFixed(token.market.fdvUsd, 2),
      marketCapRank: token.market.marketCapRank,
      marketCapScope: resolveMetricScope(
        token.market.marketCapUsd,
        token.market.provenance?.marketCap,
      ),
      volume24hUsd: roundFixed(token.market.volume24hUsd, 2),
      volumeScope: resolveMetricScope(
        token.market.volume24hUsd,
        token.market.provenance?.volume24h,
      ),
      solanaVolume24hUsd: roundFixed(token.market.solanaVolume24hUsd, 2),
      liquidityUsd: roundFixed(token.market.liquidityUsd, 2),
      holders: token.market.holders,
      circulatingSupply: roundFixed(token.market.circulatingSupply, 2),
      totalSupply: roundFixed(token.market.totalSupply, 2),
      maxSupply: roundFixed(token.market.maxSupply, 2),
      buyVolume24hUsd: roundFixed(token.market.buyVolume24hUsd, 2),
      sellVolume24hUsd: roundFixed(token.market.sellVolume24hUsd, 2),
      buySharePct: roundFixed(token.market.buySharePct, 2),
      sparkline7d: downsampleSparkline(token.market.sparkline7d, 36),
    },
  }));
  const etag = computeSsotEtag(tokens, snapshot.blockedMints);

  return {
    schemaVersion: 2,
    etag,
    updatedAt: snapshot.updatedAt,
    totalCount: snapshot.totalCount,
    verifiedCount: snapshot.verifiedCount,
    sourcesActive: snapshot.sourcesActive,
    lists: snapshot.lists,
    tokens,
    verifiedMints: snapshot.verifiedMints,
    blockedMints: snapshot.blockedMints,
  };
}

// --- In-memory snapshot cache + single-flight promise deduplication ---

interface SnapshotCacheBucket {
  fingerprint: string;
  fetchedAt: number;
  snapshot: PennysiaPrivateRegistryPayload;
}

interface InFlightBucket {
  fingerprint: string;
  promise: Promise<PennysiaPrivateRegistryPayload>;
}

const kvSnapshotCache = new WeakMap<KVNamespace, SnapshotCacheBucket>();
const kvInFlight = new WeakMap<KVNamespace, InFlightBucket>();
let noKvSnapshotCache: SnapshotCacheBucket | null = null;
let noKvInFlight: InFlightBucket | null = null;
let snapshotCacheEpoch = 0;

function envCacheFingerprint(env: WorkerEnv, overrideVersion = ""): string {
  // Never include raw secret values in cache keys
  const hasTxyz = Boolean(env.TOKENS_XYZ_API_KEY?.trim());
  const hasJup = Boolean(env.JUPITER_API_KEY?.trim());
  const hasCg = Boolean(env.COINGECKO_API_KEY?.trim());
  const hasSunrise = Boolean(env.SUNRISE_API_KEY?.trim());
  const hasRpc = Boolean(env.SOLANA_RPC_URL?.trim());
  const cgPlan = env.COINGECKO_PLAN?.trim().toLowerCase() ?? "";
  return `txyz:${hasTxyz}|jup:${hasJup}|cg:${hasCg}:${cgPlan}|sun:${hasSunrise}|rpc:${hasRpc}|ov:${overrideVersion}`;
}

export function invalidateRegistryCache(kv?: KVNamespace): void {
  snapshotCacheEpoch += 1;
  if (kv) {
    kvSnapshotCache.delete(kv);
    kvInFlight.delete(kv);
  } else {
    noKvSnapshotCache = null;
    noKvInFlight = null;
  }
}

export function clearAllRegistryCaches(): void {
  snapshotCacheEpoch += 1;
  noKvSnapshotCache = null;
  noKvInFlight = null;
  clearCoinGeckoCache();
  clearTokensXyzCache();
  clearJupiterSparklineCache();
  clearJupiterVerifiedCache();
  clearSolanaPoolsCache();
  clearSolanaRpcCache();
  clearRugCheckCache();
  clearSellabilityCache();
  clearMultiVenueDiscoveryCache();
  clearBackpackCache();
  clearSunriseCache();
}

export interface GetPrivateRegistryOptions {
  fetchImpl?: typeof fetch;
  nowMs?: number;
  bypassCache?: boolean;
  /** Optional Worker ExecutionContext.waitUntil for non-blocking SWR background refresh. */
  waitUntil?: (promise: Promise<unknown>) => void;
}

export function getRegistryCacheTelemetry(
  env: WorkerEnv,
  nowMs: number = Date.now(),
): { cacheState: "fresh" | "stale" | "cold"; cacheAgeMs: number | null } {
  const kv = env.OVERRIDES_KV;
  const cached = kv ? kvSnapshotCache.get(kv) : noKvSnapshotCache;
  if (!cached || !cached.fingerprint.startsWith(envCacheFingerprint(env))) {
    return { cacheState: "cold", cacheAgeMs: null };
  }
  const ageMs = Math.max(0, nowMs - cached.fetchedAt);
  if (ageMs < REGISTRY_CACHE_TTL_MS) {
    return { cacheState: "fresh", cacheAgeMs: ageMs };
  }
  if (ageMs < REGISTRY_STALE_TTL_MS) {
    return { cacheState: "stale", cacheAgeMs: ageMs };
  }
  return { cacheState: "cold", cacheAgeMs: ageMs };
}

async function buildLiveRegistrySnapshot(
  env: WorkerEnv,
  options: GetPrivateRegistryOptions,
  onBackgroundSnapshot?: (snapshot: PennysiaPrivateRegistryPayload) => void,
): Promise<PennysiaPrivateRegistryPayload> {
  const nowMs = options.nowMs ?? Date.now();
  // When D1 (REGISTRY_DB) is bound (production & local D1), multi-venue discovery
  // and RugCheck/RPC launchpad sweeps run asynchronously inside the */10 * * * *
  // cron trigger so HTTP cold starts stay fast and free of RugCheck 429 storms.
  const hasD1Store = Boolean(env.REGISTRY_DB);
  const venueDiscoveryPromise = hasD1Store
    ? Promise.resolve(undefined)
    : fetchMultiVenueDiscovery({
        fetchImpl: options.fetchImpl,
        nowMs,
        bypassCache: options.bypassCache,
      });

  // Start CoinGecko immediately after the fast (~15ms) D1 reference-ID read so cold
  // isolates never download the 3.8 MB /coins/list?include_platform=true payload.
  const d1CgIdMapPromise = loadCoingeckoIdMapFromD1(env.REGISTRY_DB, nowMs);
  const coingeckoPromise = d1CgIdMapPromise.then(async (idMap) => {
    const cg = await fetchCoinGeckoSource({
      apiKey: env.COINGECKO_API_KEY,
      plan: env.COINGECKO_PLAN,
      fetchImpl: options.fetchImpl,
      nowMs,
      bypassCache: options.bypassCache,
      ...(idMap.mintToId.size > 0 ? { preloadedIdMap: idMap } : {}),
    });
    if (
      env.REGISTRY_DB &&
      idMap.mintToId.size === 0 &&
      cg.mintToId &&
      cg.mintToId.size > 0 &&
      options.waitUntil
    ) {
      options.waitUntil(
        saveCoingeckoIdMapToD1(env.REGISTRY_DB, cg.mintToId, nowMs).catch(() => {}),
      );
    }
    return cg;
  });

  const [
    overrides,
    d1AutoVerified,
    d1TokenAudits,
    d1RegistryEnrichment,
    d1OnChainSparklines,
    tokensXyz,
    jupiter,
    sanctum,
    raydium,
    orca,
    backpack,
    sunrise,
    venueDiscovery,
    coingecko,
  ] = await Promise.all([
    listEffectiveOverrides(env),
    loadAutoVerifiedFromD1(env.REGISTRY_DB, nowMs),
    loadTokenAuditsFromD1(env.REGISTRY_DB, nowMs),
    loadRegistryEnrichmentFromD1(env.REGISTRY_DB, nowMs),
    loadOnChainSparklinesFromD1(env.REGISTRY_DB, nowMs),
    fetchTokensXyzSource({
      apiKey: env.TOKENS_XYZ_API_KEY,
      fetchImpl: options.fetchImpl,
    }),
    fetchJupiterVerifiedSource({
      apiKey: env.JUPITER_API_KEY,
      fetchImpl: options.fetchImpl,
      nowMs,
      bypassCache: options.bypassCache,
    }),
    fetchSanctumLstSource({
      fetchImpl: options.fetchImpl,
    }),
    fetchRaydiumMintListSource({
      fetchImpl: options.fetchImpl,
    }),
    fetchOrcaWhitelistedSource({
      fetchImpl: options.fetchImpl,
    }),
    fetchBackpackSolanaSource({
      fetchImpl: options.fetchImpl,
      nowMs,
    }),
    fetchSunriseSolanaSource({
      apiKey: env.SUNRISE_API_KEY,
      fetchImpl: options.fetchImpl,
      nowMs,
    }),
    venueDiscoveryPromise,
    coingeckoPromise,
  ]);

  // Overlay D1-cached Jupiter/DEX enrichment for Orca, Raydium Official, and Sanctum LST mints
  // (zero extra upstream HTTP latency on GET /).
  for (const [m, rec] of d1RegistryEnrichment) {
    if (!jupiter.has(m)) {
      jupiter.set(m, rec);
    }
  }

  const launchpads = hasD1Store
    ? undefined
    : await fetchVerifiedLaunchpadSource({
        apiKey: env.JUPITER_API_KEY,
        rpcUrl: env.SOLANA_RPC_URL,
        fetchImpl: options.fetchImpl,
        nowMs,
        venueDiscovery,
      });

  // Stage-2 Enrichment (in parallel):
  // A) Jupiter batch search for curated seed & KV override mints absent from `query=verified`
  //    (fills live liquidity, holders, 24h stats, and mint/freeze authority audits).
  // B) CoinGecko ID batch enrichment for curated/tokens.xyz/active Jupiter tokens outside
  //    `category=solana-ecosystem` (fills live market stats & 84-pt 7D sparklines).
  const missingCuratedForJup: string[] = [];
  const queuedJupSet = new Set<string>();
  const pushJupEnrich = (mint: string) => {
    if (!jupiter.has(mint) && !queuedJupSet.has(mint)) {
      queuedJupSet.add(mint);
      missingCuratedForJup.push(mint);
    }
  };
  if (jupiter.size > 0) {
    for (const s of CURATED_SEED_CACHE) pushJupEnrich(s.mint);
    for (const ov of overrides) {
      if (ov.status !== "blocked") pushJupEnrich(ov.mint);
    }
    // When D1 enrichment is already populated by the cron trigger, skip re-querying
    // hundreds of non-core venue mints synchronously on cold HTTP requests.
    if (!(hasD1Store && d1RegistryEnrichment.size > 0)) {
      for (const m of sunrise.keys()) {
        if (missingCuratedForJup.length >= 200) break;
        pushJupEnrich(m);
      }
      for (const [m, bpRec] of backpack) {
        if (missingCuratedForJup.length >= 230) break;
        if (!bpRec.isTokenizedEquity) pushJupEnrich(m);
      }
      for (const m of sanctum.keys()) {
        if (missingCuratedForJup.length >= 260) break;
        pushJupEnrich(m);
      }
      for (const m of raydium.mints.keys()) {
        if (missingCuratedForJup.length >= 310) break;
        pushJupEnrich(m);
      }
      for (const [m, orcRec] of orca) {
        if (missingCuratedForJup.length >= 350) break;
        if (orcRec.coingeckoId || coingecko.byMint.has(m)) {
          pushJupEnrich(m);
        }
      }
    }
  }

  const stage2Tasks: Promise<unknown>[] = [];

  if (missingCuratedForJup.length > 0) {
    stage2Tasks.push(
      fetchJupiterTokensByMints(missingCuratedForJup, {
        apiKey: env.JUPITER_API_KEY,
        fetchImpl: options.fetchImpl,
      }).then((extra) => {
        for (const [m, rec] of extra) {
          if (!jupiter.has(m)) jupiter.set(m, rec);
        }
      }),
    );
  }

  if (coingecko.byId.size > 0 || (coingecko.mintToId?.size ?? 0) > 0) {
    const prioritizedIds: string[] = [];
    const seenIds = new Set<string>();
    const pushId = (id: string | null | undefined) => {
      if (!id || seenIds.has(id) || coingecko.byId.has(id)) return;
      seenIds.add(id);
      prioritizedIds.push(id);
    };

    // Priority 1: Pennysia Curated seed & KV overrides
    for (const ov of overrides) pushId(ov.coingeckoId);
    for (const s of CURATED_SEED_CACHE) {
      pushId(s.coingeckoId ?? coingecko.mintToId?.get(s.mint));
    }
    // Priority 2: Solana Foundation tokens.xyz curated tokens
    for (const t of tokensXyz.values()) {
      pushId(t.coingeckoId ?? coingecko.mintToId?.get(t.mint));
    }
    // Priority 3: Top active Jupiter Verified tokens sorted by liquidity/volume desc
    const activeJup = Array.from(jupiter.values())
      .filter((j) => j.priceUsd !== null)
      .sort(
        (a, b) =>
          (b.liquidityUsd ?? 0) +
          (b.volume24hUsd ?? 0) -
          ((a.liquidityUsd ?? 0) + (a.volume24hUsd ?? 0)),
      );
    for (const j of activeJup) {
      pushId(coingecko.mintToId?.get(j.mint));
    }

    if (prioritizedIds.length > 0) {
      stage2Tasks.push(
        enrichCoinGeckoMarketsByIds(coingecko, prioritizedIds, {
          apiKey: env.COINGECKO_API_KEY,
          plan: env.COINGECKO_PLAN,
          fetchImpl: options.fetchImpl,
          nowMs,
        }),
      );
    }
  }

  if (stage2Tasks.length > 0) {
    await Promise.all(stage2Tasks);
  }

  // Stage-3 On-Chain Sparkline Backfill (Jupiter Datapi 1H candles, 15-min in-memory cache):
  // For top active tokens (all curated core + top liquid Solana assets) where CoinGecko
  // returned an empty sparkline, fetch real on-chain DEX hourly candles from Jupiter Datapi.
  const preliminary = buildRegistrySnapshot({
    overrides,
    tokensXyz,
    jupiter,
    sanctum,
    raydium,
    orca,
    backpack,
    sunrise,
    launchpads,
    d1AutoVerified,
    d1TokenAudits,
    d1OnChainSparklines,
    venueDiscovery,
    coingecko,
    nowMs,
  });
  const launchpadMissingSpark = preliminary.tokens
    .filter(
      (t) =>
        t.trustTier === "launchpad-graduated" &&
        (!t.market.sparkline7d || t.market.sparkline7d.length < 2) &&
        t.market.priceUsd !== null,
    )
    .map((t) => t.mint);
  const lpSparkSet = new Set(launchpadMissingSpark);
  const generalMissingSpark = preliminary.tokens
    .filter(
      (t) =>
        !lpSparkSet.has(t.mint) &&
        (!t.market.sparkline7d || t.market.sparkline7d.length < 2) &&
        t.market.priceUsd !== null,
    )
    .sort(
      (a, b) =>
        (b.market.volume24hUsd ?? -1) - (a.market.volume24hUsd ?? -1) ||
        (b.market.holders ?? -1) - (a.market.holders ?? -1) ||
        (b.market.marketCapUsd ?? -1) - (a.market.marketCapUsd ?? -1),
    )
    .map((t) => t.mint);
  const missingSparkMints = [
    ...launchpadMissingSpark,
    ...generalMissingSpark,
  ].slice(0, 80);

  if (missingSparkMints.length === 0) {
    return preliminary;
  }

  const runStage3Backfill = async (
    targetMints: readonly string[],
    baseMap?: Map<string, readonly number[]>,
  ): Promise<PennysiaPrivateRegistryPayload | null> => {
    const fetched = await fetchJupiterSparklinesByMints(targetMints, {
      fetchImpl: options.fetchImpl,
      nowMs,
      maxMints: targetMints.length,
      concurrency: 6,
      bypassCache: options.bypassCache,
    });
    if (fetched.size === 0) return null;
    const merged = new Map<string, readonly number[]>(baseMap ?? []);
    for (const [m, pts] of fetched) merged.set(m, pts);
    return buildRegistrySnapshot({
      overrides,
      tokensXyz,
      jupiter,
      jupiterSparklines: merged,
      sanctum,
      raydium,
      orca,
      backpack,
      sunrise,
      launchpads,
      d1AutoVerified,
      d1TokenAudits,
      d1OnChainSparklines,
      venueDiscovery,
      coingecko,
      nowMs,
    });
  };

  // In production HTTP requests (waitUntil provided), never block TTFB on 14 sequential
  // waves of Jupiter Datapi calls: serve preliminary immediately and backfill in background.
  if (options.waitUntil) {
    if (d1OnChainSparklines.size > 0) {
      options.waitUntil(
        runStage3Backfill(missingSparkMints)
          .then((enriched) => {
            if (enriched && onBackgroundSnapshot) onBackgroundSnapshot(enriched);
          })
          .catch(() => {}),
      );
      return preliminary;
    }
    const syncTop = missingSparkMints.slice(0, 12);
    const asyncRest = missingSparkMints.slice(12);
    const topSparklines = await fetchJupiterSparklinesByMints(syncTop, {
      fetchImpl: options.fetchImpl,
      nowMs,
      maxMints: 12,
      concurrency: 6,
      bypassCache: options.bypassCache,
    });
    if (asyncRest.length > 0) {
      options.waitUntil(
        runStage3Backfill(asyncRest, topSparklines)
          .then((enriched) => {
            if (enriched && onBackgroundSnapshot) onBackgroundSnapshot(enriched);
          })
          .catch(() => {}),
      );
    }
    if (topSparklines.size === 0) {
      return preliminary;
    }
    return buildRegistrySnapshot({
      overrides,
      tokensXyz,
      jupiter,
      jupiterSparklines: topSparklines,
      sanctum,
      raydium,
      orca,
      backpack,
      sunrise,
      launchpads,
      d1AutoVerified,
      d1TokenAudits,
      d1OnChainSparklines,
      venueDiscovery,
      coingecko,
      nowMs,
    });
  }

  return (await runStage3Backfill(missingSparkMints)) ?? preliminary;
}

/**
 * Loads the complete unified multi-source private registry snapshot with:
 * - 3-minute in-memory fresh TTL
 * - 15-minute Stale-While-Revalidate (SWR) window via `waitUntil` for sub-5ms edge latency
 * - Single-flight promise deduplication across concurrent callers
 *
 * Strictly never persists upstream CoinGecko data to KV or disk.
 */
export async function getPrivateRegistry(
  env: WorkerEnv,
  options: GetPrivateRegistryOptions = {},
): Promise<PennysiaPrivateRegistryPayload> {
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const now = options.nowMs ?? Date.now();
  const kv = env.OVERRIDES_KV;
  // Cross-isolate D1 override coherence (~1ms query): any isolate sees admin edits/kill-switches immediately
  const d1OverrideVersion =
    useCache && env.REGISTRY_DB
      ? await getOverridesVersionFromD1(env.REGISTRY_DB)
      : "";
  const fingerprint = envCacheFingerprint(env, d1OverrideVersion);

  const awaitExistingInFlight = async (
    bucket: InFlightBucket,
  ): Promise<PennysiaPrivateRegistryPayload | null> => {
    try {
      return await bucket.promise;
    } catch {
      if (kv) {
        if (kvInFlight.get(kv)?.promise === bucket.promise) {
          kvInFlight.delete(kv);
        }
      } else if (noKvInFlight?.promise === bucket.promise) {
        noKvInFlight = null;
      }
      return null;
    }
  };

  const startRefresh = async (
    attachWaitUntil = true,
  ): Promise<PennysiaPrivateRegistryPayload> => {
    const existingInFlight = kv ? kvInFlight.get(kv) : noKvInFlight;
    if (useCache && existingInFlight && existingInFlight.fingerprint === fingerprint) {
      const recovered = await awaitExistingInFlight(existingInFlight);
      if (recovered) return recovered;
    }

    const startEpoch = snapshotCacheEpoch;
    const storeSnapshot = (snap: PennysiaPrivateRegistryPayload) => {
      // Never let a pre-invalidation in-flight refresh or Stage-3 backfill overwrite a newer cache
      if (!useCache || snapshotCacheEpoch !== startEpoch) return;
      const entry: SnapshotCacheBucket = {
        fingerprint,
        fetchedAt: options.nowMs ?? Date.now(),
        snapshot: snap,
      };
      if (kv) {
        kvSnapshotCache.set(kv, entry);
      } else {
        noKvSnapshotCache = entry;
      }
    };

    const promise = buildLiveRegistrySnapshot(env, options, storeSnapshot)
      .then((snapshot) => {
        storeSnapshot(snapshot);
        return snapshot;
      })
      .finally(() => {
        if (!useCache) return;
        if (kv) {
          if (kvInFlight.get(kv)?.promise === promise) {
            kvInFlight.delete(kv);
          }
        } else if (noKvInFlight?.promise === promise) {
          noKvInFlight = null;
        }
      });

    if (useCache) {
      const bucket: InFlightBucket = { fingerprint, promise };
      if (kv) {
        kvInFlight.set(kv, bucket);
      } else {
        noKvInFlight = bucket;
      }
    }

    if (attachWaitUntil && options.waitUntil) {
      options.waitUntil(promise.catch(() => {}));
    }

    return promise;
  };

  if (useCache) {
    const cached = kv ? kvSnapshotCache.get(kv) : noKvSnapshotCache;
    if (cached && cached.fingerprint === fingerprint) {
      const ageMs = now - cached.fetchedAt;
      if (ageMs >= 0 && ageMs < REGISTRY_CACHE_TTL_MS) {
        return cached.snapshot;
      }
      // Stale-While-Revalidate: serve cached snapshot immediately while refreshing in background
      if (ageMs >= REGISTRY_CACHE_TTL_MS && ageMs < REGISTRY_STALE_TTL_MS && options.waitUntil) {
        options.waitUntil(startRefresh(false).catch(() => {}));
        return cached.snapshot;
      }
    }

    const inFlight = kv ? kvInFlight.get(kv) : noKvInFlight;
    if (inFlight && inFlight.fingerprint === fingerprint) {
      const recovered = await awaitExistingInFlight(inFlight);
      if (recovered) return recovered;
    }
  }

  return startRefresh();
}
