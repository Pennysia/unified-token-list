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

export interface JupiterTokenRecord {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  program: TokenProgram;
  logoUrl: string | null;
  website: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  liquidityUsd: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  holders: number | null;
  organicScore: number | null;
  change24hPct: number | null;
  volume24hUsd: number | null;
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
    if (!isRecord(item)) continue;

    const mint =
      typeof item.id === "string"
        ? item.id.trim()
        : typeof item.address === "string"
          ? item.address.trim()
          : null;
    if (!mint || !isValidSolanaMint(mint)) continue;

    const symbol = trimmedStringOrNull(item.symbol, 32);
    const name = trimmedStringOrNull(item.name, 120);
    const decimals =
      typeof item.decimals === "number" &&
      Number.isInteger(item.decimals) &&
      item.decimals >= 0 &&
      item.decimals <= 18
        ? item.decimals
        : null;

    if (!symbol || !name || decimals === null) continue;

    const program: TokenProgram =
      item.tokenProgram === TOKEN_2022_PROGRAM_ID
        ? "token-2022"
        : "spl-token";

    const logoUrl = isSafeHttpsUrl(item.icon) ? item.icon : null;
    const website = isSafeHttpsUrl(item.website) ? item.website : null;

    const stats24h = isRecord(item.stats24h) ? item.stats24h : null;
    const buyVol = nonNegativeNumberOrNull(stats24h?.buyVolume);
    const sellVol = nonNegativeNumberOrNull(stats24h?.sellVolume);
    const volume24hUsd =
      buyVol !== null || sellVol !== null
        ? (buyVol ?? 0) + (sellVol ?? 0)
        : null;

    const audit = isRecord(item.audit) ? item.audit : null;
    const mintAuthorityRevoked =
      typeof audit?.mintAuthorityDisabled === "boolean"
        ? audit.mintAuthorityDisabled
        : null;
    const freezeAuthorityRevoked =
      typeof audit?.freezeAuthorityDisabled === "boolean"
        ? audit.freezeAuthorityDisabled
        : null;

    const tags = Array.isArray(item.tags)
      ? item.tags.filter((t): t is string => typeof t === "string")
      : [];

    result.set(mint, {
      mint,
      symbol,
      name,
      decimals,
      program,
      logoUrl,
      website,
      priceUsd: positiveNumberOrNull(item.usdPrice),
      marketCapUsd: positiveNumberOrNull(item.mcap),
      fdvUsd: positiveNumberOrNull(item.fdv),
      liquidityUsd: nonNegativeNumberOrNull(item.liquidity),
      circulatingSupply: positiveNumberOrNull(item.circSupply),
      totalSupply: positiveNumberOrNull(item.totalSupply),
      holders: nonNegativeIntOrNull(item.holderCount),
      organicScore: finiteNumberOrNull(item.organicScore),
      change24hPct: finiteNumberOrNull(stats24h?.priceChange),
      volume24hUsd: volume24hUsd !== null && volume24hUsd > 0 ? volume24hUsd : null,
      mintAuthorityRevoked,
      freezeAuthorityRevoked,
      tags,
    });
  }

  return result;
}
