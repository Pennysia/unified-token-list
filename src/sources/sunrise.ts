import { isValidSolanaMint } from "../types.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  fetchJsonWithTimeout,
  isRecord,
  trimmedStringOrNull,
} from "./fetch-utils.js";

/**
 * Sunrise (Wormhole Labs) Solana day-one asset gateway sources:
 *  - Public keyless official docs table: https://docs.sunrise.xyz/resources/listed-assets.md (verified 200 OK on 2026-12-21)
 *  - Optional private-alpha authenticated REST API: https://api.sunrise.xyz/v1/tokens (when SUNRISE_API_KEY is set)
 */
export const SUNRISE_LISTED_ASSETS_MD_URL =
  "https://docs.sunrise.xyz/resources/listed-assets.md";
export const SUNRISE_API_TOKENS_URL = "https://api.sunrise.xyz/v1/tokens";

const SUNRISE_FRESH_TTL_MS = 15 * 60 * 1000;
const SUNRISE_STALE_TTL_MS = 60 * 60 * 1000;

export interface SunriseTokenRecord {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  originChain: string | null;
  bridgeRoute: string | null;
  listedDate: string | null;
  isTokenizedEquity: boolean;
}

interface SunriseCacheEntry {
  keyed: boolean;
  fetchedAt: number;
  records: Map<string, SunriseTokenRecord>;
}

let sunriseCache: SunriseCacheEntry | null = null;

export function clearSunriseCache(): void {
  sunriseCache = null;
}

/**
 * Parses the canonical Markdown table from docs.sunrise.xyz/resources/listed-assets.md:
 * `| Token | Origin chain | Bridge route | CA | Mint authority | Update authority | Listing date (UTC) |`
 */
export function parseSunriseListedAssetsMarkdown(
  markdown: string,
): Map<string, SunriseTokenRecord> {
  const result = new Map<string, SunriseTokenRecord>();
  const rowRe =
    /^\|\s*([A-Za-z0-9._-]{1,24})\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*`([1-9A-HJ-NP-Za-km-z]{32,44})`\s*\|[^|]*\|[^|]*\|\s*([0-9-]{4,16})?\s*\|/gm;

  let match: RegExpExecArray | null;
  while ((match = rowRe.exec(markdown)) !== null) {
    const symbol = match[1]?.trim() ?? "";
    const originChainRaw = match[2]?.trim() ?? "";
    const bridgeRouteRaw = match[3]?.trim() ?? "";
    const mint = match[4]?.trim() ?? "";
    const listedDate = match[5]?.trim() || null;

    if (!symbol || !isValidSolanaMint(mint) || result.has(mint)) continue;

    const cleanChain =
      originChainRaw && originChainRaw !== "—" && originChainRaw !== "-"
        ? originChainRaw
        : null;
    const cleanBridge =
      bridgeRouteRaw && bridgeRouteRaw !== "—" && bridgeRouteRaw !== "-"
        ? bridgeRouteRaw
        : null;

    result.set(mint, {
      mint,
      symbol,
      name: symbol,
      decimals: null,
      originChain: cleanChain,
      bridgeRoute: cleanBridge,
      listedDate,
      isTokenizedEquity: symbol === "SPCX",
    });
  }
  return result;
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs: number,
  fetchImpl?: typeof fetch,
): Promise<string | null> {
  const f = fetchImpl ?? globalThis.fetch;
  if (typeof f !== "function") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await f(url, {
      method: "GET",
      headers: {
        accept: "text/markdown, text/plain, */*",
        "user-agent": "PennysiaTokens/1.0 (+https://pennysia.com)",
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSunriseSolanaSource(options: {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  nowMs?: number;
  bypassCache?: boolean;
} = {}): Promise<Map<string, SunriseTokenRecord>> {
  const now = options.nowMs ?? Date.now();
  const apiKey = options.apiKey?.trim() ?? "";
  const keyed = apiKey.length > 0;
  const useCache = !options.bypassCache && options.fetchImpl === undefined;

  if (
    useCache &&
    sunriseCache &&
    sunriseCache.keyed === keyed &&
    now - sunriseCache.fetchedAt >= 0 &&
    now - sunriseCache.fetchedAt < SUNRISE_FRESH_TTL_MS
  ) {
    return new Map(sunriseCache.records);
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const mdText = await fetchTextWithTimeout(
    SUNRISE_LISTED_ASSETS_MD_URL,
    timeoutMs,
    options.fetchImpl,
  );
  const result = mdText
    ? parseSunriseListedAssetsMarkdown(mdText)
    : new Map<string, SunriseTokenRecord>();

  // Optional authenticated Sunrise API (private alpha): pulls full crypto + Backpack Securities stocks
  if (keyed) {
    const headers = {
      authorization: `Bearer ${apiKey}`,
      accept: "application/json",
    };
    for (const query of ["", "?issuer=backpack_securities"]) {
      let cursor: string | null = null;
      for (let page = 0; page < 5; page += 1) {
        const sep = query ? "&" : "?";
        const url = cursor
          ? `${SUNRISE_API_TOKENS_URL}${query}${sep}cursor=${encodeURIComponent(cursor)}`
          : `${SUNRISE_API_TOKENS_URL}${query}`;
        const payload = await fetchJsonWithTimeout(url, {
          headers,
          timeoutMs,
          fetchImpl: options.fetchImpl,
          edgeCacheTtlSeconds: 300,
        });
        if (!isRecord(payload)) break;
        const list = Array.isArray(payload.data)
          ? payload.data
          : Array.isArray(payload.tokens)
            ? payload.tokens
            : [];
        for (const item of list) {
          if (!isRecord(item)) continue;
          const mint =
            typeof item.mint === "string"
              ? item.mint.trim()
              : typeof item.address === "string"
                ? item.address.trim()
                : "";
          if (!isValidSolanaMint(mint)) continue;
          const symbol = trimmedStringOrNull(item.symbol, 32);
          const name = trimmedStringOrNull(item.name, 120) ?? symbol;
          if (!symbol || !name) continue;
          const dec =
            typeof item.decimals === "number" &&
            Number.isInteger(item.decimals) &&
            item.decimals >= 0 &&
            item.decimals <= 18
              ? item.decimals
              : null;
          const existing = result.get(mint);
          result.set(mint, {
            mint,
            symbol,
            name,
            decimals: dec ?? existing?.decimals ?? null,
            originChain: existing?.originChain ?? null,
            bridgeRoute: existing?.bridgeRoute ?? null,
            listedDate: existing?.listedDate ?? null,
            isTokenizedEquity:
              query.includes("backpack_securities") ||
              existing?.isTokenizedEquity === true,
          });
        }
        const nextCursor =
          typeof payload.nextCursor === "string"
            ? payload.nextCursor
            : typeof payload.cursor === "string"
              ? payload.cursor
              : null;
        if (!nextCursor) break;
        cursor = nextCursor;
      }
    }
  }

  if (options.fetchImpl === undefined) {
    if (result.size > 0) {
      sunriseCache = { keyed, fetchedAt: now, records: new Map(result) };
    } else if (
      sunriseCache &&
      sunriseCache.keyed === keyed &&
      now - sunriseCache.fetchedAt < SUNRISE_STALE_TTL_MS
    ) {
      return new Map(sunriseCache.records);
    }
  }

  return result;
}
