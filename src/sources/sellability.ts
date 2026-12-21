import { isValidSolanaMint, SOL_NATIVE_MINT } from "../types.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  fetchJsonWithTimeout,
  isRecord,
} from "./fetch-utils.js";

const JUPITER_LITE_QUOTE_URL = "https://lite-api.jup.ag/swap/v1/quote";
const JUPITER_PRO_QUOTE_URL = "https://api.jup.ag/swap/v1/quote";
/** 0.05 SOL probe amount (50,000,000 lamports) — realistic retail order size. */
const PROBE_IN_LAMPORTS = "50000000";
const SELLABILITY_CACHE_TTL_MS = 30 * 60 * 1000;
const SELLABILITY_CACHE_MAX = 1_000;
/** Max acceptable round-trip spread/tax (35% = 3,500 bps) before flagging as sell-trap/illiquid. */
export const MAX_ROUNDTRIP_LOSS_BPS = 3_500;

export interface RoundTripSellabilityResult {
  mint: string;
  /** true = both buy & sell quotes succeeded within loss ceiling; false = explicit sell-block or >35% tax; null = upstream unreachable. */
  sellable: boolean | null;
  roundtripLossBps: number | null;
  reason: string | null;
}

interface CacheEntry {
  fetchedAt: number;
  result: RoundTripSellabilityResult;
}

const sellabilityCache = new Map<string, CacheEntry>();

export function clearSellabilityCache(): void {
  sellabilityCache.clear();
}

function parseQuoteOutAmount(payload: unknown): bigint | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.outAmount !== "string") return null;
  const trimmed = payload.outAmount.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  try {
    const val = BigInt(trimmed);
    return val > 0n ? val : null;
  } catch {
    return null;
  }
}

function isExplicitNoRouteError(payload: unknown): boolean {
  if (!isRecord(payload)) return false;
  const code = typeof payload.errorCode === "string" ? payload.errorCode : "";
  const msg = typeof payload.error === "string" ? payload.error : "";
  return /NO_ROUTES_FOUND|TOKEN_NOT_TRADABLE|COULD_NOT_FIND_ANY_ROUTE|ROUTE_PLAN_DOES_NOT_CONSUME/i.test(
    `${code} ${msg}`,
  );
}

/**
 * Probes live two-way routability via Jupiter swap quote API:
 *   1. Buy quote: 0.05 SOL -> Token
 *   2. Sell quote: exact bought Token outAmount -> SOL
 *
 * Catches custom-pool honeypots, hidden transfer taxes, and frozen/unroutable pools.
 * Never executes or signs a transaction.
 */
export async function checkRoundTripSellability(
  mint: string,
  options: {
    apiKey?: string;
    fetchImpl?: typeof fetch;
    nowMs?: number;
    timeoutMs?: number;
    bypassCache?: boolean;
  } = {},
): Promise<RoundTripSellabilityResult> {
  if (!isValidSolanaMint(mint)) {
    return { mint, sellable: false, roundtripLossBps: null, reason: "invalid_mint" };
  }
  if (mint === SOL_NATIVE_MINT) {
    return { mint, sellable: true, roundtripLossBps: 0, reason: null };
  }

  const now = options.nowMs ?? Date.now();
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  if (useCache) {
    const cached = sellabilityCache.get(mint);
    if (cached && now - cached.fetchedAt < SELLABILITY_CACHE_TTL_MS) {
      return cached.result;
    }
  }

  const apiKey = options.apiKey?.trim();
  const baseUrl = apiKey ? JUPITER_PRO_QUOTE_URL : JUPITER_LITE_QUOTE_URL;
  const headers: Record<string, string> = { accept: "application/json" };
  if (apiKey) headers["x-api-key"] = apiKey;
  const timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS, 4_000);

  const fetchQuote = async (inputMint: string, outputMint: string, amount: string) => {
    const url = `${baseUrl}?inputMint=${encodeURIComponent(inputMint)}&outputMint=${encodeURIComponent(outputMint)}&amount=${encodeURIComponent(amount)}&slippageBps=500`;
    try {
      const f = options.fetchImpl ?? fetch;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await f(url, { headers, signal: controller.signal });
        let data: unknown = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }
        return { status: res.status, data };
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Fallback to fetchJsonWithTimeout semantics: unreachable
      return { status: 0, data: null };
    }
  };

  let result: RoundTripSellabilityResult;

  const buyRes = await fetchQuote(SOL_NATIVE_MINT, mint, PROBE_IN_LAMPORTS);
  if (buyRes.status === 0 || buyRes.status === 429 || buyRes.status >= 500) {
    result = { mint, sellable: null, roundtripLossBps: null, reason: "quote_api_unavailable" };
  } else {
    const boughtTokens = parseQuoteOutAmount(buyRes.data);
    if (!boughtTokens) {
      result = isExplicitNoRouteError(buyRes.data)
        ? { mint, sellable: false, roundtripLossBps: null, reason: "buy_route_missing" }
        : { mint, sellable: null, roundtripLossBps: null, reason: "buy_quote_unparseable" };
    } else {
      const sellRes = await fetchQuote(mint, SOL_NATIVE_MINT, boughtTokens.toString());
      if (sellRes.status === 0 || sellRes.status === 429 || sellRes.status >= 500) {
        result = { mint, sellable: null, roundtripLossBps: null, reason: "sell_api_unavailable" };
      } else {
        const returnedLamports = parseQuoteOutAmount(sellRes.data);
        if (!returnedLamports) {
          result = isExplicitNoRouteError(sellRes.data)
            ? { mint, sellable: false, roundtripLossBps: 10_000, reason: "honeypot_sell_route_blocked" }
            : { mint, sellable: null, roundtripLossBps: null, reason: "sell_quote_unparseable" };
        } else {
          const inBig = BigInt(PROBE_IN_LAMPORTS);
          const lossBps =
            returnedLamports >= inBig
              ? 0
              : Number(((inBig - returnedLamports) * 10_000n) / inBig);
          if (lossBps > MAX_ROUNDTRIP_LOSS_BPS) {
            result = {
              mint,
              sellable: false,
              roundtripLossBps: lossBps,
              reason: "excessive_roundtrip_tax_or_impact",
            };
          } else {
            result = {
              mint,
              sellable: true,
              roundtripLossBps: lossBps,
              reason: null,
            };
          }
        }
      }
    }
  }

  if (useCache) {
    if (sellabilityCache.size >= SELLABILITY_CACHE_MAX) {
      const oldest = sellabilityCache.keys().next().value;
      if (oldest) sellabilityCache.delete(oldest);
    }
    sellabilityCache.set(mint, { fetchedAt: now, result });
  }

  return result;
}

/**
 * Runs bounded-concurrency round-trip sellability probes across a batch of mints.
 */
export async function checkRoundTripSellabilityBatch(
  mints: readonly string[],
  options: {
    apiKey?: string;
    fetchImpl?: typeof fetch;
    nowMs?: number;
    maxMints?: number;
    concurrency?: number;
    bypassCache?: boolean;
  } = {},
): Promise<Map<string, RoundTripSellabilityResult>> {
  const out = new Map<string, RoundTripSellabilityResult>();
  const maxMints = options.maxMints ?? 8;
  const concurrency = Math.max(1, Math.min(3, options.concurrency ?? 1));
  const unique = Array.from(new Set(mints.filter((m) => isValidSolanaMint(m)))).slice(
    0,
    maxMints,
  );
  if (unique.length === 0) return out;

  // Pace live public Jupiter quote calls gently so we never trigger 429 burst limits;
  // never sleep when fetchImpl is injected (unit tests).
  const paceMs =
    options.fetchImpl === undefined && !options.apiKey?.trim() ? 250 : 0;

  let cursor = 0;
  const worker = async () => {
    while (cursor < unique.length) {
      const idx = cursor;
      cursor += 1;
      const mint = unique[idx];
      if (!mint) break;
      const res = await checkRoundTripSellability(mint, options);
      out.set(mint, res);
      if (paceMs > 0 && cursor < unique.length) {
        await new Promise((r) => setTimeout(r, paceMs));
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, unique.length) }, () => worker()),
  );
  return out;
}

// Keep unused import guard clean
void fetchJsonWithTimeout;
