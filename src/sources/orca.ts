import {
  isSafeHttpsUrl,
  isValidSolanaMint,
  type TokenProgram,
} from "../types.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  fetchJsonWithTimeout,
  isRecord,
  trimmedStringOrNull,
} from "./fetch-utils.js";

export const ORCA_TOKEN_LIST_URL = "https://api.mainnet.orca.so/v1/token/list";

export interface OrcaTokenRecord {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  program: TokenProgram;
  logoUrl: string | null;
  coingeckoId: string | null;
}

export interface FetchOrcaOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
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

/**
 * Fetches Orca's official Solana whitelisted token registry (`api.mainnet.orca.so/v1/token/list`).
 * Strictly accepts `whitelisted === true` and excludes LP pool tokens (`poolToken === true`).
 * Used as an independent corroboration & metadata source; fails closed silently on errors.
 */
export async function fetchOrcaWhitelistedSource(
  options: FetchOrcaOptions = {},
): Promise<Map<string, OrcaTokenRecord>> {
  const result = new Map<string, OrcaTokenRecord>();
  const payload = await fetchJsonWithTimeout(ORCA_TOKEN_LIST_URL, {
    timeoutMs: options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS,
    fetchImpl: options.fetchImpl,
    edgeCacheTtlSeconds: 600,
  });

  if (!isRecord(payload) || !Array.isArray(payload.tokens)) {
    return result;
  }

  for (const item of payload.tokens) {
    if (!isRecord(item)) continue;
    if (item.whitelisted !== true || item.poolToken === true) continue;

    const mint = typeof item.mint === "string" ? item.mint.trim() : "";
    if (!isValidSolanaMint(mint)) continue;

    const symbol = trimmedStringOrNull(item.symbol, 32);
    const name = trimmedStringOrNull(item.name, 96);
    if (!symbol || !name) continue;

    const program: TokenProgram =
      item.token2022 === true ? "token-2022" : "spl-token";
    const logoRaw =
      typeof item.logoURI === "string" ? item.logoURI.trim() : "";
    const logoUrl = isSafeHttpsUrl(logoRaw) ? logoRaw : null;
    const cgRaw = trimmedStringOrNull(item.coingeckoId, 128);
    const coingeckoId =
      cgRaw && /^[a-z0-9][a-z0-9-]{0,127}$/.test(cgRaw.toLowerCase())
        ? cgRaw.toLowerCase()
        : null;

    result.set(mint, {
      mint,
      symbol,
      name,
      decimals: parseDecimals(item.decimals),
      program,
      logoUrl,
      coingeckoId,
    });
  }

  return result;
}
