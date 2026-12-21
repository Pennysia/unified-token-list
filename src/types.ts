export const TOKEN_PROGRAMS = ["spl-token", "token-2022"] as const;
export type TokenProgram = (typeof TOKEN_PROGRAMS)[number];

export const TOKEN_STATUSES = [
  "verified",
  "listed",
  "unverified",
  "blocked",
] as const;
export type TokenStatus = (typeof TOKEN_STATUSES)[number];

export const TOKEN_ADVISORIES = ["none", "flagged"] as const;
export type TokenAdvisory = (typeof TOKEN_ADVISORIES)[number];

export const TOKEN_TRUST_TIERS = [
  "core-curated",
  "multi-source",
  "active-verified",
  "launchpad-graduated",
  "flagged",
] as const;
export type TokenTrustTier = (typeof TOKEN_TRUST_TIERS)[number];

export const TOKEN_ORIGIN_CATEGORIES = [
  "native",
  "regulated-issuer",
  "stake-pool-lst",
  "bridged-asset",
  "launchpad-graduated",
  "solana-protocol",
] as const;
export type TokenOriginCategory = (typeof TOKEN_ORIGIN_CATEGORIES)[number];

export interface TokenOrigin {
  category: TokenOriginCategory;
  label: string;
  detail: string;
}

export type TokenIssuerKind =
  | "issuer"
  | "bridge"
  | "launchpad"
  | "lst-pool"
  | "protocol";

export interface TokenIssuer {
  id: string;
  name: string;
  kind: TokenIssuerKind;
}

export interface MarketProvenance {
  price?: string | null;
  change24h?: string | null;
  marketCap?: string | null;
  volume24h?: string | null;
  liquidity?: string | null;
  holders?: string | null;
  sparkline7d?: string | null;
}

export interface PipelineStats {
  rawCandidates: number;
  blocked: number;
  deprecatedExcluded: number;
  symbolImpersonationsBlocked: number;
  dustOrUnpricedPruned: number;
  launchpadEvaluated: number;
  launchpadRejected: number;
  launchpadAdmitted: number;
  launchpadRejectionReasons: Record<string, number>;
  stalePricesOverridden: number;
  priceDivergenceWarnings: number;
  publishedTotal: number;
  tierCounts: Record<TokenTrustTier, number>;
  sourceCounts: Record<string, number>;
  /** Unified multi-venue & RugCheck + D1 telemetry. */
  rugcheckEvaluated?: number;
  rugcheckRejected?: number;
  singleVenuePromoted?: number;
  d1AutoVerified?: number;
  d1AuditedTotal?: number;
  venuesActive?: string[];
}

export const CURATED_LIST_SPECS = [
  {
    id: "majors",
    label: "Majors",
    description: "Core blue-chip and canonical wrapped assets on Solana",
  },
  {
    id: "stablecoins",
    label: "Stablecoins",
    description: "Fiat-referenced settlement tokens",
  },
  {
    id: "lsts",
    label: "LSTs",
    description: "Liquid staked SOL tokens",
  },
  {
    id: "defi",
    label: "DeFi",
    description: "Solana DEX, lending, oracle, and infrastructure protocols",
  },
  {
    id: "rwas",
    label: "RWAs",
    description: "Tokenized real-world assets and commodities",
  },
  {
    id: "stocks",
    label: "Stocks",
    description: "Tokenized public equities, ETFs, and pre-IPO assets on Solana",
  },
  {
    id: "memes",
    label: "Memes",
    description: "High-liquidity Solana community tokens",
  },
  {
    id: "ai",
    label: "AI",
    description: "AI infrastructure and agent ecosystem tokens",
  },
  {
    id: "depin",
    label: "DePIN",
    description: "Decentralized physical infrastructure networks",
  },
  {
    id: "perps",
    label: "Perps",
    description: "Perpetual futures ecosystem assets and LP tokens",
  },
] as const;

export type CuratedListSpec = (typeof CURATED_LIST_SPECS)[number];
export type CuratedListId = CuratedListSpec["id"];

export const CURATED_LIST_IDS: readonly CuratedListId[] = CURATED_LIST_SPECS.map(
  (spec) => spec.id,
);

const CURATED_LIST_SET = new Set<string>(CURATED_LIST_IDS);
const TOKEN_PROGRAM_SET = new Set<string>(TOKEN_PROGRAMS);
const TOKEN_STATUS_SET = new Set<string>(TOKEN_STATUSES);

export interface CuratedSeedToken {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  program: TokenProgram;
  status: TokenStatus;
  lists: CuratedListId[];
  logoUrl: string | null;
  coingeckoId: string | null;
  website: string | null;
  notes: string | null;
  updatedAt: number;
}

export interface TokenRiskFlag {
  code: string;
  label: string;
  severity: "pass" | "warn" | "critical";
}

export interface TokenRisk {
  mintAuthorityRevoked: boolean | null;
  freezeAuthorityRevoked: boolean | null;
  organicScore: number | null;
  /** UI-only risk & verification telemetry (all stripped from /private/v1/tokens). */
  topHoldersPct?: number | null;
  devBalancePct?: number | null;
  organicVolume24hUsd?: number | null;
  sellVolume24hUsd?: number | null;
  numSells24h?: number | null;
  rpcVerified?: boolean | null;
  metadataMutable?: boolean | null;
  graduatedPool?: string | null;
  createdAtMs?: number | null;
  /** RugCheck normalized 0..100 risk score (lower = safer; UI-only). */
  rugcheckScore?: number | null;
  /** LP locked/burned percentage 0..100 from RugCheck (UI-only). */
  lpLockedPct?: number | null;
  /** Simplified 3-tier verification classification (UI-only). */
  verificationTier?: "canonical" | "auto-verified" | "flagged";
  /** Live two-way Jupiter swap quote round-trip sellability probe result (UI-only). */
  roundtripSellable?: boolean | null;
  /** Round-trip buy->sell loss in bps (UI-only). */
  roundtripLossBps?: number | null;
  /** Institutional vs EOA authority classification label (UI-only). */
  authorityContext?: string | null;
  flags?: readonly TokenRiskFlag[];
}

export interface TokenSocials {
  twitter: string | null;
  telegram: string | null;
  discord?: string | null;
}

export interface SolanaPoolMarket {
  poolAddress: string;
  pairName: string;
  dexId: string;
  dexLabel: string;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  trades24h: number | null;
  priceChange24hPct: number | null;
  baseMint?: string | null;
  quoteMint?: string | null;
  baseSymbol?: string | null;
  quoteSymbol?: string | null;
  baseLogoUrl?: string | null;
  quoteLogoUrl?: string | null;
}

export interface TokenProfileDetails {
  description: string | null;
  website: string | null;
  twitter: string | null;
  telegram: string | null;
}

export interface TokenMarket {
  priceUsd: number | null;
  change1hPct: number | null;
  change24hPct: number | null;
  change7dPct: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  marketCapRank: number | null;
  volume24hUsd: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  maxSupply: number | null;
  liquidityUsd: number | null;
  holders: number | null;
  /** UI-only fields stripped from /private/v1/tokens to keep UPB wire contract lean & exact. */
  volume1hUsd?: number | null;
  trades1h?: number | null;
  traders1h?: number | null;
  trades24h?: number | null;
  traders24h?: number | null;
  sparkline7d?: readonly number[] | null;
  /** Per-metric data source attribution (UI-only; stripped from /private/v1/tokens). */
  provenance?: MarketProvenance;
}

export interface RegistryToken {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  program: TokenProgram;
  status: TokenStatus;
  lists: CuratedListId[];
  sources: string[];
  logoUrl: string | null;
  coingeckoId: string | null;
  website: string | null;
  notes: string | null;
  advisory: TokenAdvisory;
  risk: TokenRisk;
  market: TokenMarket;
  /** UI-only social links stripped from /private/v1/tokens. */
  socials?: TokenSocials | null;
  /** UI-only trust tier from the 6-stage filtration engine (stripped from /private/v1/tokens). */
  trustTier?: TokenTrustTier;
  /** UI-only audited Solana launchpad origin if graduated via launchpad pipeline (stripped from /private/v1/tokens). */
  launchpad?: string | null;
  /** UI-only cross-source price divergence % warning when live feeds differ >15% (stripped from /private/v1/tokens). */
  priceDivergencePct?: number | null;
  /** UI-only unified list of every platform/venue where this mint is verified or actively trading (stripped from /private/v1/tokens). */
  listedOn?: string[];
  /** UI-only true on-chain token origin & provenance classification (stripped from /private/v1/tokens). */
  origin?: TokenOrigin;
  /** UI-only structured asset issuer / bridge / launchpad / LST operator (stripped from /private/v1/tokens). */
  issuer?: TokenIssuer | null;
  /** UI-only settlement mechanism for permissioned RWAs without AMM pools (stripped from /private/v1/tokens). */
  settlementMode?: "amm" | "mint-redeem";
  /** UI-only market trading schedule for tokenized equities/commodities (stripped from /private/v1/tokens). */
  tradingHours?: "weekdays";
}

export interface RegistryListInfo {
  id: CuratedListId;
  label: string;
  description: string;
  count: number;
}

export interface PennysiaPrivateRegistryPayload {
  updatedAt: number;
  totalCount: number;
  verifiedCount: number;
  sourcesActive: string[];
  lists: RegistryListInfo[];
  tokens: RegistryToken[];
  verifiedMints: string[];
  blockedMints: string[];
  /** UI-only live filtration pipeline funnel telemetry (stripped from /private/v1/tokens). */
  pipeline?: PipelineStats;
}

export type PrivateRegistryResponse = PennysiaPrivateRegistryPayload;

export interface TokenOverride {
  mint: string;
  symbol?: string;
  name?: string;
  decimals?: number;
  program?: TokenProgram;
  status: TokenStatus;
  lists?: CuratedListId[];
  logoUrl?: string | null;
  coingeckoId?: string | null;
  website?: string | null;
  notes?: string | null;
  updatedAt: number;
}

export interface WorkerEnv {
  PENNYSIA_TOKENS_API_KEY?: string;
  ADMIN_TOKEN?: string;
  UPB_APP_URL?: string;
  TOKENS_XYZ_API_KEY?: string;
  JUPITER_API_KEY?: string;
  SUNRISE_API_KEY?: string;
  COINGECKO_API_KEY?: string;
  COINGECKO_PLAN?: string;
  SOLANA_RPC_URL?: string;
  OVERRIDES_KV?: KVNamespace;
  REGISTRY_DB?: D1Database;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: string[] };

export const DEFAULT_UPB_APP_URL = "https://upb.pennysia.com";
export const SOL_NATIVE_MINT = "So11111111111111111111111111111111111111112";
export const TOKEN_2022_PROGRAM_ID =
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const COINGECKO_ID_REGEX = /^[a-z0-9][a-z0-9-]{0,127}$/;

const CURATED_SEED_ALLOWED_KEYS = new Set<string>([
  "mint",
  "symbol",
  "name",
  "decimals",
  "program",
  "status",
  "lists",
  "logoUrl",
  "coingeckoId",
  "website",
  "notes",
  "updatedAt",
]);

const OVERRIDE_ALLOWED_KEYS = new Set<string>([
  "mint",
  "symbol",
  "name",
  "decimals",
  "program",
  "status",
  "lists",
  "logoUrl",
  "coingeckoId",
  "website",
  "notes",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Decodes a Base58 string to bytes. Returns null if any character is outside
 * the Bitcoin/Solana Base58 alphabet.
 */
export function decodeBase58(input: string): Uint8Array | null {
  if (input.length === 0) return null;

  const bytes: number[] = [0];
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === undefined) return null;
    const value = BASE58_ALPHABET.indexOf(ch);
    if (value < 0) return null;

    let carry = value;
    for (let j = 0; j < bytes.length; j += 1) {
      carry += (bytes[j] ?? 0) * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  for (let i = 0; i < input.length && input[i] === "1"; i += 1) {
    bytes.push(0);
  }

  bytes.reverse();
  return Uint8Array.from(bytes);
}

/**
 * Validates that a value is a canonical 32-byte Base58-encoded Solana public key / mint address.
 */
export function isValidSolanaMint(value: unknown): value is string {
  if (typeof value !== "string" || !BASE58_REGEX.test(value)) {
    return false;
  }
  const decoded = decodeBase58(value);
  return decoded !== null && decoded.length === 32;
}

export function isValidTokenProgram(value: unknown): value is TokenProgram {
  return typeof value === "string" && TOKEN_PROGRAM_SET.has(value);
}

export function isValidTokenStatus(value: unknown): value is TokenStatus {
  return typeof value === "string" && TOKEN_STATUS_SET.has(value);
}

export function isValidCuratedListId(value: unknown): value is CuratedListId {
  return typeof value === "string" && CURATED_LIST_SET.has(value);
}

export function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) {
    return false;
  }
  if (/[\u0000-\u001f\u007f\s]/.test(value)) {
    return false;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname.length === 0) return false;
    if (parsed.username !== "" || parsed.password !== "") return false;
    return true;
  } catch {
    return false;
  }
}

export function isValidCoingeckoId(value: unknown): value is string {
  return typeof value === "string" && COINGECKO_ID_REGEX.test(value);
}

export function resolveUpbAppUrl(raw?: string): string {
  if (typeof raw === "string" && isSafeHttpsUrl(raw.trim())) {
    return raw.trim().replace(/\/+$/, "");
  }
  return DEFAULT_UPB_APP_URL;
}

export function emptyTokenRisk(): TokenRisk {
  return {
    mintAuthorityRevoked: null,
    freezeAuthorityRevoked: null,
    organicScore: null,
  };
}

export function emptyTokenMarket(): TokenMarket {
  return {
    priceUsd: null,
    change1hPct: null,
    change24hPct: null,
    change7dPct: null,
    marketCapUsd: null,
    fdvUsd: null,
    marketCapRank: null,
    volume24hUsd: null,
    circulatingSupply: null,
    totalSupply: null,
    maxSupply: null,
    liquidityUsd: null,
    holders: null,
    sparkline7d: null,
  };
}

function validateLists(
  raw: unknown,
  prefix: string,
  errors: string[],
): CuratedListId[] | null {
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.push(`${prefix}lists must be a non-empty array of valid list IDs`);
    return null;
  }
  const seen = new Set<CuratedListId>();
  const valid: CuratedListId[] = [];
  for (const item of raw) {
    if (!isValidCuratedListId(item)) {
      errors.push(`${prefix}lists contains invalid list ID "${String(item)}"`);
      continue;
    }
    if (seen.has(item)) {
      errors.push(`${prefix}lists contains duplicate list ID "${item}"`);
      continue;
    }
    seen.add(item);
    valid.push(item);
  }
  return valid.length === raw.length ? valid : null;
}

function validateNullableHttpsUrl(
  raw: unknown,
  field: string,
  prefix: string,
  errors: string[],
): string | null {
  if (raw === null) return null;
  if (!isSafeHttpsUrl(raw)) {
    errors.push(`${prefix}${field} must be null or a safe https:// URL`);
    return null;
  }
  return raw;
}

function validateNullableString(
  raw: unknown,
  field: string,
  maxLen: number,
  prefix: string,
  errors: string[],
): string | null {
  if (raw === null) return null;
  if (
    typeof raw !== "string" ||
    raw.trim().length === 0 ||
    raw.length > maxLen
  ) {
    errors.push(
      `${prefix}${field} must be null or a non-empty string (max ${maxLen} chars)`,
    );
    return null;
  }
  return raw.trim();
}

export function validateCuratedSeedToken(
  raw: unknown,
  index?: number,
): ValidationResult<CuratedSeedToken> {
  const prefix = index === undefined ? "" : `token[${index}].`;
  if (!isRecord(raw)) {
    return { ok: false, errors: [`${prefix}entry must be a JSON object`] };
  }

  const errors: string[] = [];

  for (const key of Object.keys(raw)) {
    if (!CURATED_SEED_ALLOWED_KEYS.has(key)) {
      errors.push(`${prefix}unexpected property "${key}"`);
    }
  }

  if (!isValidSolanaMint(raw.mint)) {
    errors.push(`${prefix}mint must be a valid 32-byte Base58 Solana address`);
  }

  if (
    typeof raw.symbol !== "string" ||
    raw.symbol.trim().length === 0 ||
    raw.symbol.trim() !== raw.symbol ||
    raw.symbol.length > 32
  ) {
    errors.push(
      `${prefix}symbol must be a trimmed non-empty string (1..32 chars)`,
    );
  }

  if (
    typeof raw.name !== "string" ||
    raw.name.trim().length === 0 ||
    raw.name.trim() !== raw.name ||
    raw.name.length > 120
  ) {
    errors.push(
      `${prefix}name must be a trimmed non-empty string (1..120 chars)`,
    );
  }

  if (
    typeof raw.decimals !== "number" ||
    !Number.isInteger(raw.decimals) ||
    raw.decimals < 0 ||
    raw.decimals > 18
  ) {
    errors.push(`${prefix}decimals must be an integer between 0 and 18`);
  }

  if (!isValidTokenProgram(raw.program)) {
    errors.push(`${prefix}program must be one of: ${TOKEN_PROGRAMS.join(", ")}`);
  }

  if (!isValidTokenStatus(raw.status)) {
    errors.push(`${prefix}status must be one of: ${TOKEN_STATUSES.join(", ")}`);
  }

  const lists = validateLists(raw.lists, prefix, errors);
  const logoUrl = validateNullableHttpsUrl(
    raw.logoUrl,
    "logoUrl",
    prefix,
    errors,
  );
  const website = validateNullableHttpsUrl(
    raw.website,
    "website",
    prefix,
    errors,
  );

  let coingeckoId: string | null = null;
  if (raw.coingeckoId !== null) {
    if (!isValidCoingeckoId(raw.coingeckoId)) {
      errors.push(`${prefix}coingeckoId must be null or a lowercase slug`);
    } else {
      coingeckoId = raw.coingeckoId;
    }
  }

  const notes = validateNullableString(raw.notes, "notes", 500, prefix, errors);

  if (
    typeof raw.updatedAt !== "number" ||
    !Number.isFinite(raw.updatedAt) ||
    !Number.isInteger(raw.updatedAt) ||
    raw.updatedAt <= 0
  ) {
    errors.push(
      `${prefix}updatedAt must be a positive integer epoch ms timestamp`,
    );
  }

  if (errors.length > 0 || lists === null) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      mint: raw.mint as string,
      symbol: raw.symbol as string,
      name: raw.name as string,
      decimals: raw.decimals as number,
      program: raw.program as TokenProgram,
      status: raw.status as TokenStatus,
      lists,
      logoUrl,
      coingeckoId,
      website,
      notes,
      updatedAt: raw.updatedAt as number,
    },
  };
}

export function validateOverrideInput(
  raw: unknown,
  existingSeed?: CuratedSeedToken,
): ValidationResult<Omit<TokenOverride, "updatedAt">> {
  if (!isRecord(raw)) {
    return { ok: false, errors: ["override payload must be a JSON object"] };
  }

  const errors: string[] = [];

  for (const key of Object.keys(raw)) {
    if (!OVERRIDE_ALLOWED_KEYS.has(key)) {
      errors.push(`unexpected property "${key}"`);
    }
  }

  if (!isValidSolanaMint(raw.mint)) {
    errors.push("mint must be a valid 32-byte Base58 Solana address");
  }

  if (!isValidTokenStatus(raw.status)) {
    errors.push(`status must be one of: ${TOKEN_STATUSES.join(", ")}`);
  }

  const isBrandNewNonBlocked =
    existingSeed === undefined && raw.status !== "blocked";

  let symbol: string | undefined;
  if (raw.symbol !== undefined) {
    if (
      typeof raw.symbol !== "string" ||
      raw.symbol.trim().length === 0 ||
      raw.symbol.trim().length > 32
    ) {
      errors.push("symbol must be a non-empty string (1..32 chars)");
    } else {
      symbol = raw.symbol.trim();
    }
  } else if (isBrandNewNonBlocked) {
    errors.push("symbol is required when adding a new non-blocked mint");
  }

  let name: string | undefined;
  if (raw.name !== undefined) {
    if (
      typeof raw.name !== "string" ||
      raw.name.trim().length === 0 ||
      raw.name.trim().length > 120
    ) {
      errors.push("name must be a non-empty string (1..120 chars)");
    } else {
      name = raw.name.trim();
    }
  } else if (isBrandNewNonBlocked) {
    errors.push("name is required when adding a new non-blocked mint");
  }

  let decimals: number | undefined;
  if (raw.decimals !== undefined) {
    if (
      typeof raw.decimals !== "number" ||
      !Number.isInteger(raw.decimals) ||
      raw.decimals < 0 ||
      raw.decimals > 18
    ) {
      errors.push("decimals must be an integer between 0 and 18");
    } else {
      decimals = raw.decimals;
    }
  } else if (isBrandNewNonBlocked) {
    errors.push("decimals is required when adding a new non-blocked mint");
  }

  let program: TokenProgram | undefined;
  if (raw.program !== undefined) {
    if (!isValidTokenProgram(raw.program)) {
      errors.push(`program must be one of: ${TOKEN_PROGRAMS.join(", ")}`);
    } else {
      program = raw.program;
    }
  } else if (isBrandNewNonBlocked) {
    errors.push("program is required when adding a new non-blocked mint");
  }

  let lists: CuratedListId[] | undefined;
  if (raw.lists !== undefined) {
    const validatedLists = validateLists(raw.lists, "", errors);
    if (validatedLists !== null) {
      lists = validatedLists;
    }
  } else if (isBrandNewNonBlocked) {
    errors.push("lists is required when adding a new non-blocked mint");
  }

  let logoUrl: string | null | undefined;
  if (raw.logoUrl !== undefined) {
    logoUrl = validateNullableHttpsUrl(raw.logoUrl, "logoUrl", "", errors);
  }

  let website: string | null | undefined;
  if (raw.website !== undefined) {
    website = validateNullableHttpsUrl(raw.website, "website", "", errors);
  }

  let coingeckoId: string | null | undefined;
  if (raw.coingeckoId !== undefined) {
    if (raw.coingeckoId === null) {
      coingeckoId = null;
    } else if (!isValidCoingeckoId(raw.coingeckoId)) {
      errors.push("coingeckoId must be null or a lowercase slug");
    } else {
      coingeckoId = raw.coingeckoId;
    }
  }

  let notes: string | null | undefined;
  if (raw.notes !== undefined) {
    notes = validateNullableString(raw.notes, "notes", 500, "", errors);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const result: Omit<TokenOverride, "updatedAt"> = {
    mint: raw.mint as string,
    status: raw.status as TokenStatus,
  };
  if (symbol !== undefined) result.symbol = symbol;
  if (name !== undefined) result.name = name;
  if (decimals !== undefined) result.decimals = decimals;
  if (program !== undefined) result.program = program;
  if (lists !== undefined) result.lists = lists;
  if (logoUrl !== undefined) result.logoUrl = logoUrl;
  if (coingeckoId !== undefined) result.coingeckoId = coingeckoId;
  if (website !== undefined) result.website = website;
  if (notes !== undefined) result.notes = notes;

  return { ok: true, value: result };
}
