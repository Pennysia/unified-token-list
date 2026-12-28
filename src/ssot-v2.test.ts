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
            {
              id: "Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk",
              symbol: "USELESS",
              name: "Useless Coin",
              decimals: 6,
              icon: "https://static.datapi.jup.ag/useless.png",
              website: "https://useless.example.com",
              twitter: "https://x.com/uselesscoin",
              telegram: "https://t.me/uselesscoin",
              usdPrice: 0.123456789,
              mcap: 123_456_789.123456,
              liquidity: 450_000.98765,
              holderCount: 12_000,
              stats24h: { buyVolume: 120_000.4567, sellVolume: 80_000.1234, priceChange: 5.1234567 },
              tags: ["verified"],
            },
            {
              id: "LinkhB3afbBKb2EQQu7s7umdZceV3wcvAUJhQAfQ23L",
              symbol: "LINK",
              name: "Chainlink Token",
              decimals: 9,
              usdPrice: 7.5,
              mcap: 5_000_000_000,
              liquidity: 150_000,
              holderCount: 6_700,
              stats24h: { buyVolume: 150, sellVolume: 0, priceChange: -1.2 },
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
        risk: {
          mintAuthorityRevoked: boolean | null;
          freezeAuthorityRevoked: boolean | null;
          organicScore: number | null;
        };
        market: {
          fdvUsd: number | null;
          circulatingSupply: number | null;
          totalSupply: number | null;
          maxSupply: number | null;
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
    expect(sol?.risk).toEqual({
      mintAuthorityRevoked: null,
      freezeAuthorityRevoked: null,
      organicScore: null,
    });
    expect("fdvUsd" in (sol?.market ?? {})).toBe(true);
    expect("circulatingSupply" in (sol?.market ?? {})).toBe(true);

    // Non-curated Jupiter tokens round SSOT metrics cleanly and never inherit untrusted Jupiter socials
    const useless = body.tokens.find(
      (t) => t.mint === "Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk",
    ) as
      | (typeof body.tokens)[number] & {
          website?: string | null;
          socials?: { twitter: string | null; telegram: string | null } | null;
          market: {
            marketCapUsd: number | null;
            liquidityUsd: number | null;
            change24hPct: number | null;
          };
        }
      | undefined;
    expect(useless?.socials).toBeNull();
    expect(useless?.market.marketCapUsd).toBe(123_456_789.12);
    expect(useless?.market.liquidityUsd).toBe(450_000.99);
    expect(useless?.market.change24hPct).toBe(5.1235);

    // Dust Solana volume (< $5,000/24h) suppresses noisy 0%/100% buySharePct to null,
    // and canonical bridged mints carry accurate bridged-asset origin metadata
    const link = body.tokens.find(
      (t) => t.mint === "LinkhB3afbBKb2EQQu7s7umdZceV3wcvAUJhQAfQ23L",
    ) as
      | (typeof body.tokens)[number] & { originLabel?: string }
      | undefined;
    expect(link?.origin).toBe("bridged-asset");
    expect(link?.originLabel).toBe("Chainlink CCIP Bridge (Ethereum)");
    expect(link?.market.buyVolume24hUsd).toBe(150);
    expect(link?.market.buySharePct).toBeNull();

    // Compact sparkline rounding to 5 significant digits
    const rounded = toSsotApiSnapshot({
      updatedAt: 1_798_000_000_000,
      totalCount: 1,
      verifiedCount: 1,
      sourcesActive: ["coingecko"],
      lists: [],
      verifiedMints: [SOL_NATIVE_MINT],
      blockedMints: [],
      tokens: [
        {
          mint: SOL_NATIVE_MINT,
          symbol: "SOL",
          name: "Solana",
          decimals: 9,
          program: "spl-token",
          status: "verified",
          lists: ["majors"],
          sources: ["coingecko"],
          logoUrl: null,
          coingeckoId: "solana",
          website: "https://solana.com/",
          notes: null,
          advisory: "none",
          market: {
            priceUsd: 150.123456789,
            change1hPct: null,
            change24hPct: null,
            change7dPct: null,
            marketCapUsd: null,
            fdvUsd: null,
            marketCapRank: null,
            volume24hUsd: null,
            liquidityUsd: null,
            circulatingSupply: null,
            totalSupply: null,
            maxSupply: null,
            holders: null,
            sparkline7d: [148.12345678912345, 0.000123456789123, 150.987654321],
          },
          risk: {
            mintAuthorityRevoked: null,
            freezeAuthorityRevoked: null,
            organicScore: null,
            topHoldersPct: null,
            devBalancePct: null,
            organicVolume24hUsd: null,
            sellVolume24hUsd: null,
            numSells24h: null,
            rpcVerified: null,
            metadataMutable: null,
            graduatedPool: null,
            createdAtMs: null,
            rugcheckScore: null,
            lpLockedPct: null,
            roundtripSellable: null,
            roundtripLossBps: null,
            flags: [],
          },
        },
      ],
    });
    expect(rounded.tokens[0]?.market.sparkline7d).toEqual([148.12, 0.00012346, 150.99]);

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
