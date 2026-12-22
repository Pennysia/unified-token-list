import {
  isSafeHttpsUrl,
  isValidSolanaMint,
  TOKEN_2022_PROGRAM_ID,
  type TokenProgram,
} from "../types.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  fetchJsonWithTimeout,
  isRecord,
  trimmedStringOrNull,
} from "./fetch-utils.js";

export const SANCTUM_LSTS_URL = "https://extra-api.sanctum.so/v1/lsts";

export interface SanctumLstRecord {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  program: TokenProgram;
  logoUrl: string | null;
  poolProgram: string | null;
  poolAddress: string | null;
}

export interface FetchSanctumOptions {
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
 * Fetches Sanctum's canonical verified Solana LST registry (`extra-api.sanctum.so/v1/lsts`).
 * Keyless, read-only, fails closed silently to an empty map on any upstream error.
 */
export async function fetchSanctumLstSource(
  options: FetchSanctumOptions = {},
): Promise<Map<string, SanctumLstRecord>> {
  const result = new Map<string, SanctumLstRecord>();
  const payload = await fetchJsonWithTimeout(SANCTUM_LSTS_URL, {
    timeoutMs: options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS,
    fetchImpl: options.fetchImpl,
    edgeCacheTtlSeconds: 600,
  });

  if (!isRecord(payload) || !Array.isArray(payload.lsts)) {
    return result;
  }

  for (const item of payload.lsts) {
    if (!isRecord(item)) continue;
    const mint = typeof item.mint === "string" ? item.mint.trim() : "";
    if (!isValidSolanaMint(mint)) continue;

    const symbol = trimmedStringOrNull(item.symbol, 32);
    const name = trimmedStringOrNull(item.name, 96);
    if (!symbol || !name) continue;

    const program: TokenProgram =
      item.token_program === TOKEN_2022_PROGRAM_ID ? "token-2022" : "spl-token";
    const logoRaw =
      typeof item.logo_uri === "string" ? item.logo_uri.trim() : "";
    const logoUrl = isSafeHttpsUrl(logoRaw) ? logoRaw : null;

    const pool = isRecord(item.pool) ? item.pool : null;
    const poolProgram = pool ? trimmedStringOrNull(pool.program, 64) : null;
    const poolAddress =
      pool && typeof pool.pool === "string" && isValidSolanaMint(pool.pool)
        ? pool.pool
        : null;

    result.set(mint, {
      mint,
      symbol,
      name,
      decimals: parseDecimals(item.decimals),
      program,
      logoUrl,
      poolProgram,
      poolAddress,
    });
  }

  return result;
}
