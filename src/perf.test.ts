import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createLiveTickToken } from "./auth.js";
import { createEmptyPipelineStats } from "./filtration.js";
import { renderMethodologyHtml } from "./methodology.js";
import { renderShowcaseHtml } from "./showcase.js";
import { clearCoinGeckoCache, fetchCoinGeckoSource } from "./sources/coingecko.js";
import { clearJupiterVerifiedCache, fetchJupiterTokensByMints } from "./sources/jupiter.js";
import { renderTokenDetailHtml } from "./token-detail.js";
import type { PennysiaPrivateRegistryPayload, RegistryToken, WorkerEnv } from "./types.js";
import { handleRequest } from "./worker.js";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function makeMint(i: number): string {
  const bytes = new Uint8Array(32);
  bytes[0] = 1 + (i % 200);
  bytes[1] = 1 + Math.floor(i / 200);
  bytes[31] = 7;
  let num = 0n;
  for (const b of bytes) num = (num << 8n) + BigInt(b);
  let out = "";
  while (num > 0n) {
    out = B58[Number(num % 58n)] + out;
    num /= 58n;
  }
  return out;
}

function makeToken(i: number): RegistryToken {
  const mint = makeMint(i);
  return {
    mint,
    symbol: `T${i}`,
    name: `Token ${i}`,
    decimals: 6,
    program: "spl-token",
    logoUrl: null,
    coingeckoId: null,
    website: null,
    status: "verified",
    trustTier: "verified",
    lists: ["majors"],
    sources: ["jupiter"],
    listedOn: ["jupiter"],
    advisory: "none",
    market: {
      priceUsd: 1 + i * 0.01,
      change1hPct: 0.1,
      change24hPct: 1.5,
      change7dPct: 2.2,
      marketCapUsd: 1_000_000 - i,
      marketCapRank: i + 1,
      fdvUsd: 1_000_000 - i,
      volume24hUsd: 500_000 - i,
      liquidityUsd: 250_000,
      holders: 1000,
      circulatingSupply: 1_000_000,
      totalSupply: 1_000_000,
      sparkline7d: Array.from({ length: 25 }, (_, k) => 1 + Math.sin(k / 3) * 0.05),
      provenance: {},
    },
    risk: {
      flags: [],
      mintAuthorityRevoked: true,
      freezeAuthorityRevoked: true,
      topHoldersPct: 20,
      organicScore: 80,
    },
    origin: null,
    issuer: null,
    launchpad: null,
    settlementMode: "amm",
    tradingHours: "24x7",
  } as unknown as RegistryToken;
}

function makeSnapshot(tokens: readonly RegistryToken[]): PennysiaPrivateRegistryPayload {
  return {
    version: 1,
    updatedAt: 1_797_000_000_000,
    sourcesActive: ["jupiter"],
    verifiedCount: tokens.length,
    totalCount: tokens.length,
    blockedMints: [],
    tokens: [...tokens],
    pipeline: createEmptyPipelineStats(),
  } as unknown as PennysiaPrivateRegistryPayload;
}

describe("tokens.pennysia.com performance optimizations", () => {
  it("skips CoinGecko /coins/list?include_platform=true when preloadedIdMap is populated", async () => {
    clearCoinGeckoCache();
    const seenUrls: string[] = [];
    const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const idToMint = new Map<string, string>([["usd-coin", mint]]);
    const mintToId = new Map<string, string>([[mint, "usd-coin"]]);

    const res = await fetchCoinGeckoSource({
      preloadedIdMap: { idToMint, mintToId },
      fetchImpl: async (input) => {
        const url = String(input);
        seenUrls.push(url);
        if (url.includes("page=1")) {
          return new Response(
            JSON.stringify([
              { id: "usd-coin", symbol: "usdc", name: "USD Coin", current_price: 1 },
            ]),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
      },
    });

    expect(seenUrls.some((u) => u.includes("/coins/list"))).toBe(false);
    expect(res.byMint.get(mint)?.coingeckoId).toBe("usd-coin");
  });

  it("renders SSR sparklines for first 12 rows and lazy placeholders for rows 12+", () => {
    const tokens = Array.from({ length: 20 }, (_, i) => makeToken(i));
    const html = renderShowcaseHtml({
      tokens,
      updatedAt: 1_797_000_000_000,
      nonce: "nonce123",
      tickToken: "tok123",
    });
    const lazyMatches = html.match(/<svg[^>]*data-lazy-spark="1"/g) ?? [];
    expect(lazyMatches).toHaveLength(8);
    expect(html).toContain('class="row-spark-svg"');
    expect(html).toContain("<path d=\"M");
  });

  it("defers full command-palette catalog on /token/:mint and /methodology", () => {
    const tokens = Array.from({ length: 150 }, (_, i) => makeToken(i));
    const snapshot = makeSnapshot(tokens);

    const detailHtml = renderTokenDetailHtml({
      token: tokens[0]!,
      searchTokens: tokens,
      updatedAt: snapshot.updatedAt,
      nonce: "nonce123",
      tickToken: "tok123",
    });
    expect(detailHtml).toContain('"catalogDeferred":true');
    const detailMatch = /id="detail-data"[^>]*>(.*?)<\/script>/s.exec(detailHtml);
    const detailJson = JSON.parse(detailMatch?.[1] ?? "{}") as { paletteTokens?: unknown[] };
    expect(detailJson.paletteTokens).toHaveLength(100);

    const methodHtml = renderMethodologyHtml({
      snapshot,
      publicTokens: tokens,
      nonce: "nonce123",
      tickToken: "tok123",
    });
    expect(methodHtml).toContain('"deferred":true');
    const methodMatch = /id="palette-data"[^>]*>(.*?)<\/script>/s.exec(methodHtml);
    const methodJson = JSON.parse(methodMatch?.[1] ?? "{}") as { tokens?: unknown[] };
    expect(methodJson.tokens).toHaveLength(100);
  });

  it("fetches multiple Jupiter /search mint batches in parallel cleanly", async () => {
    clearJupiterVerifiedCache();
    const mints = Array.from({ length: 220 }, (_, i) => makeMint(i));
    let batchCalls = 0;
    const result = await fetchJupiterTokensByMints(mints, {
      fetchImpl: async (input) => {
        batchCalls += 1;
        const url = new URL(String(input));
        const ids = (url.searchParams.get("query") ?? "").split(",").filter(Boolean);
        return new Response(
          JSON.stringify(
            ids.map((id) => ({
              id,
              symbol: "TOK",
              name: "Token",
              decimals: 6,
              usdPrice: 1.25,
            })),
          ),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    expect(batchCalls).toBe(3);
    expect(result.size).toBe(220);
  });

  it("falls back to ADMIN_TOKEN for /_live/catalog HMAC and sets private 60s caching", async () => {
    const nowMs = 1_797_800_000_000;
    const adminToken = "fork-admin-secret-only-1234567890";
    const tickToken = await createLiveTickToken(adminToken, nowMs);
    const env = { ADMIN_TOKEN: adminToken } as WorkerEnv;
    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/_live/catalog", {
        headers: {
          referer: "https://tokens.pennysia.com/",
          "sec-fetch-site": "same-origin",
          "x-pennysia-tick-token": tickToken,
        },
      }),
      env,
      {
        nowMs,
        fetchImpl: async () =>
          new Response("[]", { status: 200, headers: { "content-type": "application/json" } }),
      },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, max-age=60");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("configures immutable long-term caching for fonts in public/_headers", () => {
    const headersFile = readFileSync(resolve(import.meta.dirname, "../public/_headers"), "utf8");
    expect(headersFile).toContain("/fonts/*");
    expect(headersFile).toContain("Cache-Control: public, max-age=31536000, immutable");
    expect(headersFile).toContain("/favicon*");
    expect(headersFile).toContain("/social-banner.jpg");
  });

  it("removes CPU-heavy SVG filters, row backdrop-filter blur, and mask-composite theme wave while keeping strict CSP", () => {
    const tokens = Array.from({ length: 20 }, (_, i) => makeToken(i));
    const html = renderShowcaseHtml({
      tokens,
      updatedAt: 1_797_000_000_000,
      nonce: "nonce123",
      tickToken: "tok123",
    });

    // Hero half-globe: zero SVG <filter>/feGaussianBlur/globe-fade-mask, pauses offscreen
    expect(html).not.toContain("<filter");
    expect(html).not.toContain("feGaussianBlur");
    expect(html).not.toContain("globe-fade-mask");
    expect(html).toContain(".hero-globe-wrap.is-paused");

    // Table rows: zero backdrop-filter blur, desktop sparkline width locked, sidebar anim guard
    expect(html).not.toContain("backdrop-filter: blur(5px)");
    expect(html).toContain("is-sidebar-animating");
    expect(html).toContain("function tickAllSparkReveals(");
    expect(html).toContain('setAttribute("transform", "translate("');

    // Theme wave: GPU clip-path circle with zero mask-composite / @property --vt-r
    expect(html).toContain("clip-path: circle(");
    expect(html).not.toContain("mask-composite");
    expect(html).not.toContain("@property --vt-r");
    expect(html).toContain("function buildDotAtlas(");

    // Strict CSP invariants
    const htmlWithoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(htmlWithoutScripts).not.toMatch(/\sstyle\s*=/i);
    expect(htmlWithoutScripts).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toContain("innerHTML");
    expect(html).not.toMatch(/\.style\./);

    // Compact desktop table rules keep all 8 columns inside 1280px with sidebar open
    expect(html).toContain("@media (min-width: 1081px) and (max-width: 1360px)");
    expect(html).toContain(".row-spark-svg { width: 152px; }");
  });

  it("sends same-origin Referrer-Policy and accepts Sec-Fetch-Site same-origin on /_live/* without Referer", async () => {
    const nowMs = 1_797_800_000_000;
    const adminToken = "fork-admin-secret-only-1234567890";
    const tickToken = await createLiveTickToken(adminToken, nowMs);
    const env = { ADMIN_TOKEN: adminToken } as WorkerEnv;
    const mockFetch: typeof fetch = async (input) => {
      if (String(input).includes("/price/v3")) {
        return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    };

    // GET / sets referrer-policy: same-origin (not no-referrer)
    const homeRes = await handleRequest(new Request("https://tokens.pennysia.com/"), env, {
      nowMs,
      fetchImpl: mockFetch,
    });
    expect(homeRes.status).toBe(200);
    expect(homeRes.headers.get("referrer-policy")).toBe("same-origin");

    // Both /_live/catalog and /_live/ticks allow browser Sec-Fetch-Site: same-origin without Origin/Referer
    for (const path of ["/_live/catalog", "/_live/ticks"]) {
      const okRes = await handleRequest(
        new Request(`https://tokens.pennysia.com${path}`, {
          headers: {
            "sec-fetch-site": "same-origin",
            "x-pennysia-tick-token": tickToken,
          },
        }),
        env,
        { nowMs, fetchImpl: mockFetch },
      );
      expect(okRes.status, path).toBe(200);

      // Cross-site still blocked
      const crossRes = await handleRequest(
        new Request(`https://tokens.pennysia.com${path}`, {
          headers: {
            "sec-fetch-site": "cross-site",
            "x-pennysia-tick-token": tickToken,
          },
        }),
        env,
        { nowMs, fetchImpl: mockFetch },
      );
      expect(crossRes.status, path).toBe(404);

      // External referer still blocked even with sec-fetch-site: same-origin
      const badRefRes = await handleRequest(
        new Request(`https://tokens.pennysia.com${path}`, {
          headers: {
            "sec-fetch-site": "same-origin",
            referer: "https://evil.example/",
            "x-pennysia-tick-token": tickToken,
          },
        }),
        env,
        { nowMs, fetchImpl: mockFetch },
      );
      expect(badRefRes.status, path).toBe(404);

      // Bare request with neither sec-fetch-site nor origin/referer still blocked
      const bareRes = await handleRequest(
        new Request(`https://tokens.pennysia.com${path}`, {
          headers: {
            "x-pennysia-tick-token": tickToken,
          },
        }),
        env,
        { nowMs, fetchImpl: mockFetch },
      );
      expect(bareRes.status, path).toBe(404);
    }
  });

  it("observes and hydrates lazy SSR sparklines on initial deferred load and pointer scrub", () => {
    const tokens = Array.from({ length: 20 }, (_, i) => makeToken(i));
    const html = renderShowcaseHtml({
      tokens,
      updatedAt: 1_797_000_000_000,
      nonce: "nonce123",
      tickToken: "tok123",
    });

    const deferredBranch = /if \(catalogDeferred && !userInteracted\) \{([\s\S]*?)\} else \{/.exec(
      html,
    );
    expect(deferredBranch).not.toBeNull();
    expect(deferredBranch?.[1]).toContain("observeDirectoryRowCharts();");
    expect(html).toContain("hydrateLazySparkSvg(svg, token);\n          finishSparkReveal(svg);");
  });
});
