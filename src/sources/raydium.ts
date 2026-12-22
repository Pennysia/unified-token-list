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

export const RAYDIUM_MINT_LIST_URL = "https://api-v3.raydium.io/mint/list";

export interface RaydiumTokenRecord {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  program: TokenProgram;
  logoUrl: string | null;
  hasFreezeTag: boolean;
  hasTransferFeeTag: boolean;
}

export interface RaydiumSourceData {
  mints: Map<string, RaydiumTokenRecord>;
  blacklist: Set<string>;
}

export interface FetchRaydiumOptions {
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
 * Fetches Raydium's official curated Solana mint list & blacklist (`api-v3.raydium.io/mint/list`).
 * Keyless, read-only, fails closed silently to empty maps on upstream errors.
 */
export async function fetchRaydiumMintListSource(
  options: FetchRaydiumOptions = {},
): Promise<RaydiumSourceData> {
  const mints = new Map<string, RaydiumTokenRecord>();
  const blacklist = new Set<string>();

  const payload = await fetchJsonWithTimeout(RAYDIUM_MINT_LIST_URL, {
    timeoutMs: options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS,
    fetchImpl: options.fetchImpl,
    edgeCacheTtlSeconds: 600,
  });

  if (!isRecord(payload) || !isRecord(payload.data)) {
    return { mints, blacklist };
  }

  if (Array.isArray(payload.data.blacklist)) {
    for (const entry of payload.data.blacklist) {
      if (typeof entry === "string" && isValidSolanaMint(entry.trim())) {
        blacklist.add(entry.trim());
      } else if (
        isRecord(entry) &&
        typeof entry.address === "string" &&
        isValidSolanaMint(entry.address.trim())
      ) {
        blacklist.add(entry.address.trim());
      }
    }
  }

  if (Array.isArray(payload.data.mintList)) {
    for (const item of payload.data.mintList) {
      if (!isRecord(item)) continue;
      const mint = typeof item.address === "string" ? item.address.trim() : "";
      if (!isValidSolanaMint(mint) || blacklist.has(mint)) continue;

      const symbol = trimmedStringOrNull(item.symbol, 32);
      const name = trimmedStringOrNull(item.name, 96);
      if (!symbol || !name) continue;

      const program: TokenProgram =
        item.programId === TOKEN_2022_PROGRAM_ID ? "token-2022" : "spl-token";
      const logoRaw =
        typeof item.logoURI === "string" ? item.logoURI.trim() : "";
      const logoUrl = isSafeHttpsUrl(logoRaw) ? logoRaw : null;

      const tags = Array.isArray(item.tags)
        ? item.tags.filter((t): t is string => typeof t === "string")
        : [];
      const lowerTags = new Set(tags.map((t) => t.toLowerCase()));

      mints.set(mint, {
        mint,
        symbol,
        name,
        decimals: parseDecimals(item.decimals),
        program,
        logoUrl,
        hasFreezeTag: lowerTags.has("hasfreeze"),
        hasTransferFeeTag: lowerTags.has("hastransferfee"),
      });
    }
  }

  return { mints, blacklist };
}
