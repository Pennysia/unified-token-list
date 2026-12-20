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

export const JUPITER_LITE_VERIFIED_URL =
  "https://lite-api.jup.ag/tokens/v2/tag?query=verified";
export const JUPITER_PRO_VERIFIED_URL =
  "https://api.jup.ag/tokens/v2/tag?query=verified";
export const JUPITER_LITE_SEARCH_URL =
  "https://lite-api.jup.ag/tokens/v2/search";
export const JUPITER_PRO_SEARCH_URL =
  "https://api.jup.ag/tokens/v2/search";

export interface JupiterTokenRecord {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  program: TokenProgram;
  logoUrl: string | null;
  website: string | null;
  twitter?: string | null;
  telegram?: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  liquidityUsd: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  holders: number | null;
  organicScore: number | null;
  topHoldersPct?: number | null;
  change1hPct?: number | null;
  change24hPct: number | null;
  volume1hUsd?: number | null;
  volume24hUsd: number | null;
  trades1h?: number | null;
  traders1h?: number | null;
  trades24h?: number | null;
  traders24h?: number | null;
  mintAuthorityRevoked: boolean | null;
  freezeAuthorityRevoked: boolean | null;
  tags: string[];
}

export interface FetchJupiterOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  endpoint?: string;
}

function parseJupiterRecord(
  item: unknown,
  allowPartialIdentity = false,
): JupiterTokenRecord | null {
  if (!isRecord(item)) return null;

  const mint =
    typeof item.id === "string"
      ? item.id.trim()
      : typeof item.address === "string"
        ? item.address.trim()
        : null;
  if (!mint || !isValidSolanaMint(mint)) return null;

  const symbol = trimmedStringOrNull(item.symbol, 32) ?? (allowPartialIdentity ? "" : null);
  const name = trimmedStringOrNull(item.name, 120) ?? (allowPartialIdentity ? "" : null);
  const decimals =
    typeof item.decimals === "number" &&
    Number.isInteger(item.decimals) &&
    item.decimals >= 0 &&
    item.decimals <= 18
      ? item.decimals
      : null;

  if (symbol === null || name === null || decimals === null) return null;

  const program: TokenProgram =
    item.tokenProgram === TOKEN_2022_PROGRAM_ID ? "token-2022" : "spl-token";

  const logoUrl = isSafeHttpsUrl(item.icon) ? item.icon : null;
  const website = isSafeHttpsUrl(item.website) ? item.website : null;
  const twitter = isSafeHttpsUrl(item.twitter) ? item.twitter : null;
  const telegram = isSafeHttpsUrl(item.telegram) ? item.telegram : null;

  const stats1h = isRecord(item.stats1h) ? item.stats1h : null;
  const buyVol1h = nonNegativeNumberOrNull(stats1h?.buyVolume);
  const sellVol1h = nonNegativeNumberOrNull(stats1h?.sellVolume);
  const volume1hUsd =
    buyVol1h !== null || sellVol1h !== null
      ? (buyVol1h ?? 0) + (sellVol1h ?? 0)
      : null;
  const buys1h = nonNegativeIntOrNull(stats1h?.numBuys);
  const sells1h = nonNegativeIntOrNull(stats1h?.numSells);
  const trades1h =
    buys1h !== null || sells1h !== null ? (buys1h ?? 0) + (sells1h ?? 0) : null;
  const traders1h = nonNegativeIntOrNull(stats1h?.numTraders);

  const stats24h = isRecord(item.stats24h) ? item.stats24h : null;
  const buyVol = nonNegativeNumberOrNull(stats24h?.buyVolume);
  const sellVol = nonNegativeNumberOrNull(stats24h?.sellVolume);
  const volume24hUsd =
    buyVol !== null || sellVol !== null ? (buyVol ?? 0) + (sellVol ?? 0) : null;
  const buys24h = nonNegativeIntOrNull(stats24h?.numBuys);
  const sells24h = nonNegativeIntOrNull(stats24h?.numSells);
  const trades24h =
    buys24h !== null || sells24h !== null
      ? (buys24h ?? 0) + (sells24h ?? 0)
      : null;
  const traders24h = nonNegativeIntOrNull(stats24h?.numTraders);

  const priceUsd = positiveNumberOrNull(item.usdPrice);
  const rawChange1h = finiteNumberOrNull(stats1h?.priceChange);
  const rawChange24h = finiteNumberOrNull(stats24h?.priceChange);
  // Fail-closed guard: Jupiter emits -100% when usdPrice is missing/unpriced
  const change1hPct =
    rawChange1h !== null && (priceUsd !== null || rawChange1h > -99.9)
      ? rawChange1h
      : null;
  const change24hPct =
    rawChange24h !== null && (priceUsd !== null || rawChange24h > -99.9)
      ? rawChange24h
      : null;

  // Jupiter v2 puts `audit.mintAuthorityDisabled: true` when revoked, and
  // omits that boolean while setting top-level `mintAuthority: "<pubkey>"` when active.
  const audit = isRecord(item.audit) ? item.audit : null;
  const mintAuthorityRevoked =
    typeof audit?.mintAuthorityDisabled === "boolean"
      ? audit.mintAuthorityDisabled
      : typeof item.mintAuthority === "string" &&
          item.mintAuthority.trim().length > 0
        ? false
        : null;
  const freezeAuthorityRevoked =
    typeof audit?.freezeAuthorityDisabled === "boolean"
      ? audit.freezeAuthorityDisabled
      : typeof item.freezeAuthority === "string" &&
          item.freezeAuthority.trim().length > 0
        ? false
        : null;
  const topHoldersPct = nonNegativeNumberOrNull(audit?.topHoldersPercentage);

  const tags = Array.isArray(item.tags)
    ? item.tags.filter((t): t is string => typeof t === "string")
    : [];

  return {
    mint,
    symbol,
    name,
    decimals,
    program,
    logoUrl,
    website,
    twitter,
    telegram,
    priceUsd,
    marketCapUsd: positiveNumberOrNull(item.mcap),
    fdvUsd: positiveNumberOrNull(item.fdv),
    liquidityUsd: nonNegativeNumberOrNull(item.liquidity),
    circulatingSupply: positiveNumberOrNull(item.circSupply),
    totalSupply: positiveNumberOrNull(item.totalSupply),
    holders: nonNegativeIntOrNull(item.holderCount),
    organicScore: finiteNumberOrNull(item.organicScore),
    topHoldersPct:
      topHoldersPct !== null && topHoldersPct <= 100 ? topHoldersPct : null,
    change1hPct,
    change24hPct,
    volume1hUsd: volume1hUsd !== null && volume1hUsd > 0 ? volume1hUsd : null,
    volume24hUsd: volume24hUsd !== null && volume24hUsd > 0 ? volume24hUsd : null,
    trades1h,
    traders1h,
    trades24h,
    traders24h,
    mintAuthorityRevoked,
    freezeAuthorityRevoked,
    tags,
  };
}

/**
 * Fetches Jupiter Verified v2 tokens.
 * Uses https://api.jup.ag/tokens/v2/tag?query=verified with x-api-key when
 * JUPITER_API_KEY is configured, otherwise https://lite-api.jup.ag/tokens/v2/tag?query=verified.
 * Fails closed silently to an empty map on error.
 */
export async function fetchJupiterVerifiedSource(
  options: FetchJupiterOptions = {},
): Promise<Map<string, JupiterTokenRecord>> {
  const result = new Map<string, JupiterTokenRecord>();
  const apiKey = options.apiKey?.trim();
  const endpoint =
    options.endpoint ??
    (apiKey ? JUPITER_PRO_VERIFIED_URL : JUPITER_LITE_VERIFIED_URL);

  const headers: Record<string, string> = {};
  if (apiKey) {
    headers["x-api-key"] = apiKey;
  }

  const payload = await fetchJsonWithTimeout(endpoint, {
    headers,
    timeoutMs: options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS,
    fetchImpl: options.fetchImpl,
  });

  if (!Array.isArray(payload)) {
    return result;
  }

  for (const item of payload) {
    const rec = parseJupiterRecord(item, false);
    if (rec) result.set(rec.mint, rec);
  }

  return result;
}

/**
 * Batch-enriches specific curated Solana mints (e.g. institutional RWAs and
 * curated tokens absent from Jupiter's `verified` tag list) via `/tokens/v2/search?query=mint1,mint2,...`.
 * Fails closed silently on error.
 */
export async function fetchJupiterTokensByMints(
  mints: readonly string[],
  options: FetchJupiterOptions = {},
): Promise<Map<string, JupiterTokenRecord>> {
  const result = new Map<string, JupiterTokenRecord>();
  const validMints = mints.filter((m) => isValidSolanaMint(m));
  if (validMints.length === 0) return result;

  const apiKey = options.apiKey?.trim();
  const baseUrl = apiKey ? JUPITER_PRO_SEARCH_URL : JUPITER_LITE_SEARCH_URL;
  const headers: Record<string, string> = {};
  if (apiKey) headers["x-api-key"] = apiKey;

  const BATCH = 100;
  for (let i = 0; i < validMints.length; i += BATCH) {
    const chunk = validMints.slice(i, i + BATCH);
    const url = `${baseUrl}?query=${encodeURIComponent(chunk.join(","))}`;
    const payload = await fetchJsonWithTimeout(url, {
      headers,
      timeoutMs: options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS,
      fetchImpl: options.fetchImpl,
    });
    if (!Array.isArray(payload)) continue;
    for (const item of payload) {
      const rec = parseJupiterRecord(item, true);
      if (rec) result.set(rec.mint, rec);
    }
  }

  return result;
}
