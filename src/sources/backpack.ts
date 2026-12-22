import { isValidCoingeckoId, isValidSolanaMint } from "../types.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  fetchJsonWithTimeout,
  isRecord,
  trimmedStringOrNull,
} from "./fetch-utils.js";

/**
 * Backpack Exchange public Solana assets endpoint (keyless, verified 200 OK on 2026-12-21).
 * Lists canonical Solana spot tokens + Backpack Securities tokenized US equities (.US).
 */
export const BACKPACK_ASSETS_URL = "https://api.backpack.exchange/api/v1/assets";

const BACKPACK_FRESH_TTL_MS = 10 * 60 * 1000;
const BACKPACK_STALE_TTL_MS = 30 * 60 * 1000;

export interface BackpackTokenRecord {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  coingeckoId: string | null;
  isTokenizedEquity: boolean;
  depositEnabled: boolean;
  withdrawEnabled: boolean;
}

interface BackpackCacheEntry {
  fetchedAt: number;
  records: Map<string, BackpackTokenRecord>;
}

let backpackCache: BackpackCacheEntry | null = null;

export function clearBackpackCache(): void {
  backpackCache = null;
}

export async function fetchBackpackSolanaSource(options: {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  nowMs?: number;
  bypassCache?: boolean;
} = {}): Promise<Map<string, BackpackTokenRecord>> {
  const now = options.nowMs ?? Date.now();
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  if (
    useCache &&
    backpackCache &&
    now - backpackCache.fetchedAt >= 0 &&
    now - backpackCache.fetchedAt < BACKPACK_FRESH_TTL_MS
  ) {
    return new Map(backpackCache.records);
  }

  const payload = await fetchJsonWithTimeout(BACKPACK_ASSETS_URL, {
    headers: {
      accept: "application/json",
      "user-agent": "PennysiaTokens/1.0 (+https://pennysia.com)",
    },
    timeoutMs: options.timeoutMs ?? Math.max(DEFAULT_UPSTREAM_TIMEOUT_MS, 6_000),
    fetchImpl: options.fetchImpl,
    edgeCacheTtlSeconds: 300,
  });

  const result = new Map<string, BackpackTokenRecord>();
  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (!isRecord(item) || !Array.isArray(item.tokens)) continue;
      const rawSym = trimmedStringOrNull(item.symbol, 32);
      const rawName = trimmedStringOrNull(item.displayName, 120) ?? rawSym;
      if (!rawSym || !rawName) continue;
      const cgRaw =
        typeof item.coingeckoId === "string" ? item.coingeckoId.trim() : "";
      const coingeckoId = isValidCoingeckoId(cgRaw) ? cgRaw : null;
      const isTokenizedEquity = rawSym.toUpperCase().endsWith(".US");

      for (const tok of item.tokens) {
        if (!isRecord(tok) || tok.blockchain !== "Solana") continue;
        const mint =
          typeof tok.contractAddress === "string"
            ? tok.contractAddress.trim()
            : "";
        if (!isValidSolanaMint(mint) || result.has(mint)) continue;

        const dec =
          typeof tok.nativeDecimals === "number" &&
          Number.isInteger(tok.nativeDecimals) &&
          tok.nativeDecimals >= 0 &&
          tok.nativeDecimals <= 18
            ? tok.nativeDecimals
            : null;

        result.set(mint, {
          mint,
          symbol: rawSym,
          name: rawName,
          decimals: dec,
          coingeckoId,
          isTokenizedEquity,
          depositEnabled: tok.depositEnabled === true,
          withdrawEnabled: tok.withdrawEnabled === true,
        });
      }
    }
  }

  if (options.fetchImpl === undefined) {
    if (result.size > 0) {
      backpackCache = { fetchedAt: now, records: new Map(result) };
    } else if (
      backpackCache &&
      now - backpackCache.fetchedAt < BACKPACK_STALE_TTL_MS
    ) {
      return new Map(backpackCache.records);
    }
  }

  return result;
}
