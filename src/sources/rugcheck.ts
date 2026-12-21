import { isValidSolanaMint } from "../types.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  fetchJsonWithTimeout,
  isRecord,
  nonNegativeNumberOrNull,
} from "./fetch-utils.js";

const RUGCHECK_SUMMARY_BASE_URL = "https://api.rugcheck.xyz/v1/tokens";
const RUGCHECK_CACHE_TTL_MS = 15 * 60 * 1000;
const RUGCHECK_CACHE_MAX_ENTRIES = 1_500;

/**
 * RugCheck normalized risk score ceiling for automated verification.
 * NOTE: Verified live against api.rugcheck.xyz/v1/tokens/:mint/report/summary:
 * RugCheck uses a 0..100 RISK scale where LOWER = SAFER (e.g., BONK = 7,
 * bundled PumpSwap sniper ring = 54).
 */
export const RUGCHECK_MAX_SAFE_RISK_SCORE = 45;

/**
 * Specific RugCheck warning/danger names that indicate insider bundling,
 * impersonation, or rug mechanics even when labeled "warn".
 */
const RUGCHECK_HARD_REJECT_PATTERNS = [
  /honeypot/i,
  /rugged/i,
  /copycat/i,
  /high holder correlation/i,
  /single holder ownership/i,
  /freeze authority still enabled/i,
  /mint authority still enabled/i,
  /permanent delegate/i,
  /non[- ]?transferable/i,
  /low liquidity/i,
  /crashing/i,
];

export interface RugCheckRiskItem {
  name: string;
  level: "info" | "warn" | "danger";
  value: string;
  description: string;
  score: number;
}

export interface RugCheckSummary {
  mint: string;
  tokenProgram: string | null;
  /** Raw RugCheck risk score (lower = safer). */
  rawScore: number | null;
  /** Normalized 0..100 risk score (0 = safest, 100 = highest risk). */
  riskScoreNormalized: number | null;
  /** Percentage of LP tokens locked or burned (0..100). */
  lpLockedPct: number | null;
  hasDangerRisk: boolean;
  dangerFlags: string[];
  warnFlags: string[];
  hardRejectReasons: string[];
}

interface CacheEntry {
  fetchedAt: number;
  summary: RugCheckSummary | null;
}

const rugCheckCache = new Map<string, CacheEntry>();

export function clearRugCheckCache(): void {
  rugCheckCache.clear();
}

function normalizeRiskLevel(raw: unknown): "info" | "warn" | "danger" {
  if (typeof raw !== "string") return "info";
  const lower = raw.trim().toLowerCase();
  if (lower === "danger" || lower === "error" || lower === "critical") {
    return "danger";
  }
  if (lower === "warn" || lower === "warning") {
    return "warn";
  }
  return "info";
}

export function parseRugCheckSummary(
  mint: string,
  payload: unknown,
): RugCheckSummary | null {
  if (!isRecord(payload)) return null;

  const tokenProgram =
    typeof payload.tokenProgram === "string" &&
    payload.tokenProgram.trim().length > 0
      ? payload.tokenProgram.trim()
      : null;

  const rawScore = nonNegativeNumberOrNull(payload.score);
  const scoreNormalizedRaw = nonNegativeNumberOrNull(payload.score_normalised);
  const riskScoreNormalized =
    scoreNormalizedRaw !== null
      ? Math.min(100, Math.max(0, scoreNormalizedRaw))
      : null;

  const lpLockedRaw = nonNegativeNumberOrNull(payload.lpLockedPct);
  const lpLockedPct =
    lpLockedRaw !== null ? Math.min(100, Math.max(0, lpLockedRaw)) : null;

  const dangerFlags: string[] = [];
  const warnFlags: string[] = [];
  const hardRejectReasons: string[] = [];

  const rawRisks = Array.isArray(payload.risks) ? payload.risks : [];
  for (const item of rawRisks) {
    if (!isRecord(item)) continue;
    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!name) continue;
    const level = normalizeRiskLevel(item.level);
    if (level === "danger") {
      dangerFlags.push(name);
      hardRejectReasons.push(`rugcheck_danger:${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`);
    } else if (level === "warn") {
      warnFlags.push(name);
      if (RUGCHECK_HARD_REJECT_PATTERNS.some((re) => re.test(name))) {
        hardRejectReasons.push(
          `rugcheck_warn:${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        );
      }
    }
  }

  return {
    mint,
    tokenProgram,
    rawScore,
    riskScoreNormalized,
    lpLockedPct,
    hasDangerRisk: dangerFlags.length > 0,
    dangerFlags,
    warnFlags,
    hardRejectReasons,
  };
}

/**
 * Pure deterministic verdict on whether a RugCheck summary passes our
 * automated zero-trust safety bar.
 */
export function evaluateRugCheckSafety(summary: RugCheckSummary): {
  safe: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (summary.hasDangerRisk) {
    reasons.push("rugcheck_danger_risk");
  }
  if (
    summary.riskScoreNormalized !== null &&
    summary.riskScoreNormalized > RUGCHECK_MAX_SAFE_RISK_SCORE
  ) {
    reasons.push("rugcheck_high_risk_score");
  }
  for (const hr of summary.hardRejectReasons) {
    if (!reasons.includes(hr)) reasons.push(hr);
  }
  return {
    safe: reasons.length === 0,
    reasons,
  };
}

/**
 * Fetches lightweight RugCheck `/report/summary` audits for a bounded list of
 * Solana mints with 15-minute in-memory caching and bounded concurrency.
 * Never throws; returns only successfully observed reports.
 */
export async function fetchRugCheckSummaries(
  mints: readonly string[],
  options: {
    fetchImpl?: typeof fetch;
    nowMs?: number;
    timeoutMs?: number;
    maxMints?: number;
    concurrency?: number;
    bypassCache?: boolean;
  } = {},
): Promise<Map<string, RugCheckSummary>> {
  const result = new Map<string, RugCheckSummary>();
  const now = options.nowMs ?? Date.now();
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const maxMints = options.maxMints ?? 36;
  const concurrency = Math.max(1, Math.min(8, options.concurrency ?? 6));
  const timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS, 4_500);

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of mints) {
    const mint = raw.trim();
    if (!mint || seen.has(mint) || !isValidSolanaMint(mint)) continue;
    seen.add(mint);
    if (useCache) {
      const cached = rugCheckCache.get(mint);
      if (cached && now - cached.fetchedAt < RUGCHECK_CACHE_TTL_MS) {
        if (cached.summary) result.set(mint, cached.summary);
        continue;
      }
    }
    unique.push(mint);
    if (unique.length >= maxMints) break;
  }

  if (unique.length === 0) return result;

  let cursor = 0;
  const worker = async () => {
    while (cursor < unique.length) {
      const idx = cursor;
      cursor += 1;
      const mint = unique[idx];
      if (!mint) break;

      const payload = await fetchJsonWithTimeout(
        `${RUGCHECK_SUMMARY_BASE_URL}/${encodeURIComponent(mint)}/report/summary`,
        {
          headers: {
            accept: "application/json",
            "user-agent": "PennysiaTokens/1.0 (+https://pennysia.com)",
          },
          timeoutMs,
          fetchImpl: options.fetchImpl,
        },
      );

      const summary = parseRugCheckSummary(mint, payload);
      if (summary) {
        result.set(mint, summary);
      }
      if (useCache) {
        if (rugCheckCache.size >= RUGCHECK_CACHE_MAX_ENTRIES) {
          const oldest = rugCheckCache.keys().next().value;
          if (oldest) rugCheckCache.delete(oldest);
        }
        rugCheckCache.set(mint, { fetchedAt: now, summary });
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, unique.length) }, () => worker()),
  );

  return result;
}
