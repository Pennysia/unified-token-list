export const DEFAULT_UPSTREAM_TIMEOUT_MS = 5_000;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function finiteNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  return null;
}

export function positiveNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  return null;
}

export function nonNegativeNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return null;
}

export function nonNegativeIntOrNull(value: unknown): number | null {
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0
  ) {
    return Math.trunc(value);
  }
  return null;
}

export function positiveIntOrNull(value: unknown): number | null {
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0
  ) {
    return Math.trunc(value);
  }
  return null;
}

export function trimmedStringOrNull(
  value: unknown,
  maxLen: number,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return null;
  return trimmed;
}

export interface FetchJsonOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Optional Cloudflare PoP edge cache TTL in seconds (NEVER set on CoinGecko endpoints). */
  edgeCacheTtlSeconds?: number;
}

function getWorkersEdgeCache(): Cache | null {
  const storage = globalThis as unknown as { caches?: { default?: Cache } };
  return storage.caches?.default ?? null;
}

/**
 * Fetches JSON with a strict AbortController timeout.
 * Fails closed to null on HTTP errors (including 429), network errors, timeouts, or invalid JSON.
 */
export async function fetchJsonWithTimeout(
  url: string,
  options: FetchJsonOptions = {},
): Promise<unknown | null> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return null;
  }

  const edgeTtl =
    options.fetchImpl === undefined &&
    typeof options.edgeCacheTtlSeconds === "number" &&
    options.edgeCacheTtlSeconds > 0
      ? Math.trunc(options.edgeCacheTtlSeconds)
      : 0;
  const edgeCache = edgeTtl > 0 ? getWorkersEdgeCache() : null;
  const cacheKey =
    edgeCache !== null
      ? new Request(
          `https://edge-cache.pennysia-tokens.internal/v1?u=${encodeURIComponent(url)}`,
        )
      : null;

  if (edgeCache !== null && cacheKey !== null) {
    try {
      const hit = await edgeCache.match(cacheKey);
      if (hit && hit.ok) {
        return await hit.json();
      }
    } catch {
      // Ignore edge cache read failures and fetch upstream directly.
    }
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        ...options.headers,
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      return null;
    }
    const text = await response.text();
    const parsed: unknown = JSON.parse(text);
    if (edgeCache !== null && cacheKey !== null) {
      try {
        await edgeCache.put(
          cacheKey,
          new Response(text, {
            status: 200,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "cache-control": `public, max-age=${edgeTtl}`,
            },
          }),
        );
      } catch {
        // Ignore edge cache write failures.
      }
    }
    return parsed;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs async tasks with bounded concurrency.
 */
export async function runWithConcurrency<T>(
  items: readonly T[],
  maxConcurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  const concurrency = Math.max(1, Math.min(maxConcurrency, items.length));
  let cursor = 0;

  async function next(): Promise<void> {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) return;
      const item = items[idx];
      if (item !== undefined) {
        await worker(item);
      }
    }
  }

  const runners: Promise<void>[] = [];
  for (let i = 0; i < concurrency; i += 1) {
    runners.push(next());
  }
  await Promise.all(runners);
}
