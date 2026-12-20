import rawCuratedData from "../data/curated.json";
import {
  type CuratedSeedToken,
  isValidSolanaMint,
  type PrivateRegistryResponse,
  type RegistryToken,
  type TokenOverride,
  validateCuratedSeedToken,
  validateOverrideInput,
} from "./types.js";

const OVERRIDE_KEY_PREFIX = "override:";
const JUPITER_VERIFIED_V2_URL =
  "https://lite-api.jup.ag/tokens/v2/tag?query=verified";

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
      throw new Error(`Duplicate mint in curated seed data: ${result.value.mint}`);
    }
    seenMints.add(result.value.mint);
    tokens.push(result.value);
  }

  return tokens;
}

const CURATED_SEED_CACHE: readonly CuratedSeedToken[] = Object.freeze(
  loadCuratedSeed(),
);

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
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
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
  | { ok: true; override: TokenOverride }
  | { ok: false; errors: string[] }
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
  return existing !== null;
}

export interface BuildRegistryOptions {
  seed?: readonly CuratedSeedToken[];
  overrides?: readonly TokenOverride[];
  jupiterVerifiedMints?: ReadonlySet<string>;
}

function appendUniqueSource(sources: string[], source: string): string[] {
  return sources.includes(source) ? sources : [...sources, source];
}

function hasCompleteTokenMetadata(
  override: TokenOverride,
): override is TokenOverride &
  Required<
    Pick<TokenOverride, "symbol" | "name" | "decimals" | "program" | "lists">
  > {
  return (
    override.symbol !== undefined &&
    override.name !== undefined &&
    override.decimals !== undefined &&
    override.program !== undefined &&
    override.lists !== undefined
  );
}

/**
 * Merges curated.json seed entries, live KV overrides, and optional upstream
 * Jupiter Verified enrichment with strict precedence:
 *
 *   blocked > override > curated.json
 *
 * Upstream enrichment only annotates `sources` on non-blocked tokens and can
 * never promote, add, or unblock a mint.
 */
export function buildRegistrySnapshot(
  options: BuildRegistryOptions = {},
): PrivateRegistryResponse {
  const seed = options.seed ?? CURATED_SEED_CACHE;
  const overrides = options.overrides ?? [];
  const jupiterVerified = options.jupiterVerifiedMints;

  const overrideByMint = new Map<string, TokenOverride>();
  for (const override of overrides) {
    overrideByMint.set(override.mint, override);
  }

  const tokensByMint = new Map<string, RegistryToken>();
  const blockedSet = new Set<string>();
  let maxUpdatedAt = 0;

  // 1. Load curated.json seed entries and apply matching KV overrides
  for (const item of seed) {
    if (item.updatedAt > maxUpdatedAt) {
      maxUpdatedAt = item.updatedAt;
    }

    const override = overrideByMint.get(item.mint);
    if (override && override.updatedAt > maxUpdatedAt) {
      maxUpdatedAt = override.updatedAt;
    }

    // Precedence: blocked > override > curated.json
    const effectiveStatus =
      item.status === "blocked" || override?.status === "blocked"
        ? "blocked"
        : (override?.status ?? item.status);

    let sources = ["pennysia"];
    if (override) {
      sources = appendUniqueSource(sources, "kv-override");
    }

    const merged: RegistryToken = {
      mint: item.mint,
      symbol: override?.symbol ?? item.symbol,
      name: override?.name ?? item.name,
      decimals: override?.decimals ?? item.decimals,
      program: override?.program ?? item.program,
      status: effectiveStatus,
      lists: override?.lists ? [...override.lists] : [...item.lists],
      sources,
      logoUrl: override?.logoUrl !== undefined ? override.logoUrl : item.logoUrl,
      coingeckoId:
        override?.coingeckoId !== undefined
          ? override.coingeckoId
          : item.coingeckoId,
      website: override?.website !== undefined ? override.website : item.website,
      notes: override?.notes !== undefined ? override.notes : item.notes,
    };

    if (effectiveStatus === "blocked") {
      blockedSet.add(item.mint);
    }

    tokensByMint.set(item.mint, merged);
  }

  // 2. Apply live KV overrides for mints not present in curated.json
  for (const override of overrides) {
    if (tokensByMint.has(override.mint)) continue;

    if (override.updatedAt > maxUpdatedAt) {
      maxUpdatedAt = override.updatedAt;
    }

    if (override.status === "blocked") {
      blockedSet.add(override.mint);
      if (hasCompleteTokenMetadata(override)) {
        tokensByMint.set(override.mint, {
          mint: override.mint,
          symbol: override.symbol,
          name: override.name,
          decimals: override.decimals,
          program: override.program,
          status: "blocked",
          lists: [...override.lists],
          sources: ["kv-override"],
          logoUrl: override.logoUrl ?? null,
          coingeckoId: override.coingeckoId ?? null,
          website: override.website ?? null,
          notes: override.notes ?? null,
        });
      }
      continue;
    }

    if (!hasCompleteTokenMetadata(override)) {
      continue;
    }

    tokensByMint.set(override.mint, {
      mint: override.mint,
      symbol: override.symbol,
      name: override.name,
      decimals: override.decimals,
      program: override.program,
      status: override.status,
      lists: [...override.lists],
      sources: ["kv-override"],
      logoUrl: override.logoUrl ?? null,
      coingeckoId: override.coingeckoId ?? null,
      website: override.website ?? null,
      notes: override.notes ?? null,
    });
  }

  // 3. Optional upstream Jupiter Verified v2 provenance enrichment (never unblocks)
  const tokens: RegistryToken[] = [];
  const verifiedMints: string[] = [];

  for (const token of tokensByMint.values()) {
    const isBlocked = blockedSet.has(token.mint) || token.status === "blocked";
    const sources =
      !isBlocked && jupiterVerified?.has(token.mint)
        ? appendUniqueSource(token.sources, "jupiter-verified")
        : token.sources;

    const finalToken: RegistryToken = {
      ...token,
      status: isBlocked ? "blocked" : token.status,
      sources,
    };

    tokens.push(finalToken);
    if (!isBlocked && finalToken.status === "verified") {
      verifiedMints.push(finalToken.mint);
    }
  }

  const blockedMints = Array.from(blockedSet).sort();

  return {
    updatedAt: maxUpdatedAt,
    tokens,
    verifiedMints,
    blockedMints,
  };
}

/**
 * Produces the showcase list of tokens safe for public display (excludes blocked mints).
 */
export function selectShowcaseTokens(
  snapshot: PrivateRegistryResponse,
): RegistryToken[] {
  const blocked = new Set(snapshot.blockedMints);
  return snapshot.tokens.filter(
    (token) => token.status !== "blocked" && !blocked.has(token.mint),
  );
}

/**
 * Optional upstream helper for enriching token provenance with Jupiter Verified v2.
 * Fails closed with an explicit error result rather than synthesizing empty data.
 */
export async function fetchJupiterVerifiedMints(
  fetchImpl: typeof fetch = fetch,
  endpoint: string = JUPITER_VERIFIED_V2_URL,
): Promise<{ ok: true; mints: Set<string> } | { ok: false; error: string }> {
  try {
    const response = await fetchImpl(endpoint, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    if (!response.ok) {
      return {
        ok: false,
        error: `Jupiter Verified API responded with HTTP ${response.status}`,
      };
    }

    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) {
      return {
        ok: false,
        error: "Jupiter Verified API returned a non-array payload",
      };
    }

    const mints = new Set<string>();
    for (const item of payload) {
      if (typeof item !== "object" || item === null) continue;
      const candidate =
        "id" in item && typeof item.id === "string"
          ? item.id
          : "address" in item && typeof item.address === "string"
            ? item.address
            : null;
      if (candidate && isValidSolanaMint(candidate)) {
        mints.add(candidate);
      }
    }

    return { ok: true, mints };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Loads the complete private registry snapshot (curated.json + optional KV overrides).
 */
export async function getPrivateRegistry(
  kv: KVNamespace | undefined,
): Promise<PrivateRegistryResponse> {
  const overrides = await listKvOverrides(kv);
  return buildRegistrySnapshot({ overrides });
}
