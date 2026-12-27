import { describe, expect, it } from "vitest";
import { clearAllRegistryCaches, toPrivateApiSnapshot, toSsotApiSnapshot } from "./registry.js";
import { SOL_NATIVE_MINT, type WorkerEnv } from "./types.js";
import { handleRequest } from "./worker.js";

const TEST_API_KEY = "test-ssot-v2-secret-key-0123456789";

function makeEnv(): WorkerEnv {
  return {
    PENNYSIA_TOKENS_API_KEY: TEST_API_KEY,
    JUPITER_API_KEY: "test-jup",
  };
}

describe("Pennysia Tokens SSOT v2 (/private/v2/tokens)", () => {
  it("returns opaque 404 without bearer auth and serves full SSOT v2 payload with ETag/304", async () => {
    clearAllRegistryCaches();
    const env = makeEnv();

    const unauth = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v2/tokens"),
      env,
      {
        fetchImpl: async () => new Response("[]", { status: 200 }),
        nowMs: 1_798_000_000_000,
      },
    );
    expect(unauth.status).toBe(404);

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("jup.ag/tokens/v2/tag")) {
        return new Response(
          JSON.stringify([
            {
              id: SOL_NATIVE_MINT,
              symbol: "SOL",
              name: "Solana",
              decimals: 9,
              usdPrice: 150,
              mcap: 70_000_000_000,
              liquidity: 900_000_000,
              holderCount: 3_800_000,
              firstPool: { createdAt: "2021-03-29T10:05:48Z" },
              createdAt: "2024-06-05T08:55:25Z",
              stats24h: { buyVolume: 600_000, sellVolume: 400_000, priceChange: 2.4 },
              tags: ["verified"],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    };

    const first = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v2/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
      env,
      { fetchImpl: mockFetch, nowMs: 1_798_000_000_000 },
    );
    expect(first.status).toBe(200);
    const etag = first.headers.get("etag");
    expect(etag).toMatch(/^W\/"v2-[0-9a-f]{16}"$/);

    const body = (await first.json()) as {
      schemaVersion: number;
      etag: string;
      tokens: Array<{
        mint: string;
        origin: string;
        listedOn: string[];
        createdAtMs: number | null;
        market: {
          solanaVolume24hUsd: number | null;
          buyVolume24hUsd: number | null;
          sellVolume24hUsd: number | null;
          buySharePct: number | null;
          volumeScope: string | null;
        };
      }>;
    };
    expect(body.schemaVersion).toBe(2);
    expect(body.etag).toBe(etag);

    const sol = body.tokens.find((t) => t.mint === SOL_NATIVE_MINT) as
      | (typeof body.tokens)[number] & { website?: string | null }
      | undefined;
    expect(sol).toBeDefined();
    expect(sol?.origin).toBe("native");
    expect(sol?.website).toBe("https://solana.com/");
    // Curated canonical Solana Mainnet Beta genesis (2020-03-16) takes precedence over 2021 wSOL pool
    expect(sol?.createdAtMs).toBe(Date.UTC(2020, 2, 16, 0, 0, 0));
    expect(sol?.market.solanaVolume24hUsd).toBe(1_000_000);
    expect(sol?.market.buyVolume24hUsd).toBe(600_000);
    expect(sol?.market.sellVolume24hUsd).toBe(400_000);
    expect(sol?.market.buySharePct).toBe(60);
    expect(sol?.market.volumeScope).toBe("solana");
    expect(sol?.listedOn).toContain("jupiter");

    // Conditional If-None-Match returns 304 Not Modified with empty body
    const notModified = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v2/tokens", {
        headers: {
          authorization: `Bearer ${TEST_API_KEY}`,
          "if-none-match": etag ?? "",
        },
      }),
      env,
      { fetchImpl: mockFetch, nowMs: 1_798_000_000_000 },
    );
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("etag")).toBe(etag);
    expect(await notModified.text()).toBe("");

    // Legacy v1 remains strictly stripped & backward compatible
    const v1 = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
      env,
      { fetchImpl: mockFetch, nowMs: 1_798_000_000_000 },
    );
    expect(v1.status).toBe(200);
    const v1Body = (await v1.json()) as { tokens: Array<Record<string, unknown>> };
    const v1Sol = v1Body.tokens.find((t) => t.mint === SOL_NATIVE_MINT);
    expect(v1Sol).toBeDefined();
    expect("listedOn" in (v1Sol ?? {})).toBe(false);
    expect("origin" in (v1Sol ?? {})).toBe(false);
    expect(typeof toPrivateApiSnapshot).toBe("function");
    expect(typeof toSsotApiSnapshot).toBe("function");
  });
});
