import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rawCuratedData from "../data/curated.json";
import { createLiveTickToken } from "./auth.js";
import {
  classifyJupiterTags,
  inferSecondaryLists,
  PRIMARY_MARKET_CATEGORIES,
  resolvePrimaryCategory,
  sanitizeJupiterMarketMetrics,
} from "./classifier.js";
import {
  classifyTokenOrigin,
  computeTokenRiskFlags,
  isCommodityAsset,
} from "./filtration.js";
import {
  buildRegistrySnapshot,
  clearAllRegistryCaches,
  getCuratedSeed,
  getPrivateRegistry,
  getStaticBlockedMints,
  pickBestLogoUrl,
  REGISTRY_CACHE_TTL_MS,
  toPrivateApiSnapshot,
} from "./registry.js";
import {
  clearCoinGeckoCache,
  COINGECKO_PRO_BASE_URL,
  COINGECKO_PUBLIC_BASE_URL,
  compactSparkline7d,
  fetchCoinGeckoMarketChartVolume,
  fetchCoinGeckoSource,
  fetchCoinGeckoTokenProfile,
  resolveCoinGeckoEndpoint,
} from "./sources/coingecko.js";
import {
  clearJupiterVerifiedCache,
  fetchJupiterChartSeries,
  fetchJupiterChartWithVolume,
  fetchJupiterLivePrices,
  fetchJupiterSparkline,
  fetchJupiterSparklinesByMints,
  fetchJupiterTokensByMints,
  fetchJupiterVerifiedSource,
  JUPITER_LITE_VERIFIED_URL,
  JUPITER_PRO_VERIFIED_URL,
} from "./sources/jupiter.js";
import {
  evaluateLaunchpadCandidate,
  type RawLaunchpadCandidate,
} from "./sources/launchpads.js";
import { fetchOrcaWhitelistedSource } from "./sources/orca.js";
import { fetchRaydiumMintListSource } from "./sources/raydium.js";
import { renderShowcaseHtml } from "./showcase.js";
import { renderTokenDetailHtml } from "./token-detail.js";
import { fetchSanctumLstSource } from "./sources/sanctum.js";
import {
  type OnChainMintInspection,
  parseOnChainMintAccount,
} from "./sources/solana-rpc.js";
import {
  BRAND_ICON_SVGS,
  buildBrandLogoIndex,
  formatPriceUsd,
  renderBrandLogoHtml,
  sliceSparkline24h,
} from "./ui-shared.js";
import {
  clearTokensXyzCache,
  fetchTokensXyzSource,
  mapTokensXyzListSlug,
} from "./sources/tokens-xyz.js";
import {
  isSafeHttpsUrl,
  isSafeWebsiteUrl,
  isValidSolanaMint,
  normalizeOfficialDiscordUrl,
  normalizeOfficialGithubUrl,
  normalizeOfficialTelegramUrl,
  normalizeOfficialTwitterUrl,
  type PennysiaPrivateRegistryPayload,
  type RegistryToken,
  TOKEN_2022_PROGRAM_ID,
  validateCuratedSeedToken,
  type WorkerEnv,
} from "./types.js";
import PennysiaTokensWorker, { handleRequest } from "./worker.js";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const JUP_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
// Valid 32-byte Base58 Solana addresses not in data/curated.json:
const LIVE_NEW_MINT = "11111111111111111111111111111112";
const SCAM_MINT = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TXYZ_STOCK_MINT = "SysvarRent111111111111111111111111111111111";
const TXYZ_FLAGGED_MINT = "SysvarC1ock11111111111111111111111111111111";
const JUP_ONLY_MINT = "Vote111111111111111111111111111111111111111";
const WRAPPED_RANK1_MINT = "Stake11111111111111111111111111111111111111";
const CG_ONLY_MINT = "BPFLoaderUpgradeab1e11111111111111111111111";

const TEST_API_KEY = "test-pennysia-tokens-api-key-9f4c2b8a";
const TEST_ADMIN_TOKEN = "test-pennysia-admin-token-4d7e1c3f";
const TEST_TXYZ_KEY = "test-tokens-xyz-secret-key";
const TEST_JUP_KEY = "test-jupiter-secret-key";
const TEST_CG_KEY = "test-coingecko-secret-key";

const offlineFetch: typeof fetch = async () =>
  new Response("offline in unit test", { status: 503 });

function createMemoryKv(): {
  kv: KVNamespace;
  store: Map<string, string>;
} {
  const store = new Map<string, string>();

  const kv = {
    async get(key: string): Promise<string | null> {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string): Promise<void> {
      store.set(key, value);
    },
    async delete(key: string): Promise<void> {
      store.delete(key);
    },
    async list(options?: {
      prefix?: string;
      cursor?: string;
    }): Promise<{
      keys: Array<{ name: string }>;
      list_complete: boolean;
      cursor?: string;
      cacheStatus: null;
    }> {
      const prefix = options?.prefix ?? "";
      const keys = Array.from(store.keys())
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((name) => ({ name }));
      return {
        keys,
        list_complete: true,
        cacheStatus: null,
      };
    },
  };

  return { kv: kv as unknown as KVNamespace, store };
}

function createFakeExecutionContext(): ExecutionContext {
  return {
    waitUntil() {},
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;
}

function makeEnv(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    PENNYSIA_TOKENS_API_KEY: TEST_API_KEY,
    ADMIN_TOKEN: TEST_ADMIN_TOKEN,
    UPB_APP_URL: "https://upb.pennysia.com",
    ...overrides,
  };
}

function createMultiSourceFixtureFetch(
  calls?: Array<{ url: string; headers: Headers }>,
): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const headers = new Headers(init?.headers);
    calls?.push({ url, headers });

    // tokens.xyz /v2/lists/tokens
    if (url.includes("api.tokens.xyz/v2/lists/tokens")) {
      if (url.includes("offset=0")) {
        return Response.json({
          tokens: [
            {
              mint: SOL_MINT,
              symbol: "SOL",
              name: "Solana",
              decimals: 9,
              lists: ["majors"],
              logoURI: "https://cdn.tokens.xyz/sol.png",
              coingeckoId: "solana",
              advisory: "none",
              priceUsd: 184.5,
            },
            {
              mint: TXYZ_STOCK_MINT,
              symbol: "NVDAx",
              name: "NVIDIA Tokenized Stock",
              decimals: 8,
              tokenProgram: TOKEN_2022_PROGRAM_ID,
              lists: ["stocks", "etfs", "metals"],
              logoURI: "https://cdn.tokens.xyz/nvdax.png",
              website: "https://backed.fi/nvdax",
              advisory: "none",
              // Unpriced -> triggers /v2/variants batch fetch
            },
            {
              mint: TXYZ_FLAGGED_MINT,
              symbol: "FLAG",
              name: "Advisory Flagged USD Asset",
              decimals: 6,
              lists: ["currencies"],
              advisory: "flagged",
              priceUsd: 0.91,
            },
          ],
          hasMore: false,
        });
      }
      return Response.json({ tokens: [], hasMore: false });
    }

    // tokens.xyz /v2/variants
    if (url.includes("api.tokens.xyz/v2/variants")) {
      return Response.json({
        variants: [
          {
            key: `solana:${TXYZ_STOCK_MINT}`,
            priceUsd: 138.25,
            change1hPct: 0.42,
            change24hPct: 3.15,
            volume24hUsd: 4_500_000,
            marketCapUsd: 95_000_000,
            fdvUsd: 95_000_000,
            coingeckoId: "nvidia-xstock",
            advisory: "none",
          },
        ],
      });
    }

    // Jupiter Verified v2
    if (url.includes("/tokens/v2/tag?query=verified")) {
      return Response.json([
        {
          id: SOL_MINT,
          symbol: "SOL",
          name: "Solana",
          decimals: 9,
          tokenProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          icon: "https://jup.ag/sol.png",
          usdPrice: 185.0,
          mcap: 88_000_000_000,
          fdv: 109_000_000_000,
          liquidity: 650_000_000,
          holderCount: 3_400_000,
          organicScore: 98.5,
          stats24h: {
            priceChange: 4.12,
            buyVolume: 420_000_000,
            sellVolume: 380_000_000,
          },
          audit: {
            mintAuthorityDisabled: true,
            freezeAuthorityDisabled: true,
          },
          tags: ["verified", "strict"],
        },
        {
          id: JUP_ONLY_MINT,
          symbol: "JUP22",
          name: "Jupiter Verified Token-2022",
          decimals: 6,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          icon: "https://jup.ag/jup22.png",
          website: "https://jup22.example.com",
          usdPrice: 2.34,
          mcap: 120_000_000,
          fdv: 240_000_000,
          liquidity: 18_500_000,
          holderCount: 42_100,
          organicScore: 87.3,
          stats24h: {
            priceChange: -1.85,
            buyVolume: 1_200_000,
            sellVolume: 900_000,
          },
          audit: {
            mintAuthorityDisabled: true,
            freezeAuthorityDisabled: false,
          },
          tags: ["verified", "lst"],
        },
        {
          // Obscure wrapped token with huge fake/mirrored BTC mcap to verify Pennysia-verified sort priority
          id: WRAPPED_RANK1_MINT,
          symbol: "wOBSCURE",
          name: "Obscure Wrapped Rank-1 Token",
          decimals: 8,
          tokenProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          usdPrice: 95_000,
          mcap: 1_900_000_000_000,
          tags: ["verified"],
        },
        {
          id: TXYZ_FLAGGED_MINT,
          symbol: "FLAG",
          name: "Advisory Flagged USD Asset",
          decimals: 6,
          tokenProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          audit: {
            mintAuthorityDisabled: false,
            freezeAuthorityDisabled: false,
          },
          tags: ["verified"],
        },
      ]);
    }

    // CoinGecko coins/list?include_platform=true
    if (url.includes("/coins/list?include_platform=true")) {
      return Response.json([
        { id: "solana", symbol: "sol", name: "Solana", platforms: {} },
        {
          id: "tether",
          symbol: "usdt",
          name: "Tether",
          platforms: { solana: USDT_MINT },
        },
        {
          id: "usd-coin",
          symbol: "usdc",
          name: "USDC",
          platforms: { solana: USDC_MINT },
        },
        {
          id: "jupiter-exchange-solana",
          symbol: "jup",
          name: "Jupiter",
          platforms: { solana: JUP_MINT },
        },
        {
          id: "obscure-wrapped-btc",
          symbol: "wobscure",
          name: "Obscure Wrapped Rank-1 Token",
          platforms: { solana: WRAPPED_RANK1_MINT },
        },
        {
          id: "cg-only-sol-token",
          symbol: "cgonly",
          name: "CoinGecko Listed Only",
          platforms: { solana: CG_ONLY_MINT },
        },
      ]);
    }

    // CoinGecko coins/markets
    if (url.includes("/coins/markets") && url.includes("page=1")) {
      return Response.json([
        {
          id: "tether",
          symbol: "usdt",
          name: "Tether",
          image: "https://coin-images.coingecko.com/usdt.png",
          current_price: 1.0,
          price_change_percentage_1h_in_currency: 0.01,
          price_change_percentage_24h_in_currency: 0.02,
          price_change_percentage_7d_in_currency: -0.01,
          market_cap: 140_000_000_000,
          fully_diluted_valuation: 140_000_000_000,
          market_cap_rank: 3,
          total_volume: 65_000_000_000,
          circulating_supply: 140_000_000_000,
          total_supply: 140_000_000_000,
          max_supply: null,
          sparkline_in_7d: {
            price: Array.from({ length: 40 }, (_, i) => 0.9998 + (i % 5) * 0.0001),
          },
        },
        {
          id: "solana",
          symbol: "sol",
          name: "Solana",
          image: "https://coin-images.coingecko.com/sol.png",
          current_price: 186.42,
          price_change_percentage_1h_in_currency: 0.85,
          price_change_percentage_24h_in_currency: 5.24,
          price_change_percentage_7d_in_currency: 12.6,
          market_cap: 89_500_000_000,
          fully_diluted_valuation: 110_000_000_000,
          market_cap_rank: 5,
          total_volume: 4_800_000_000,
          circulating_supply: 480_000_000,
          total_supply: 590_000_000,
          max_supply: null,
          sparkline_in_7d: {
            price: Array.from({ length: 168 }, (_, i) => 165.0 + i * 0.128),
          },
        },
        {
          id: "usd-coin",
          symbol: "usdc",
          name: "USDC",
          image: "https://coin-images.coingecko.com/usdc.png",
          current_price: 0.9999,
          price_change_percentage_1h_in_currency: 0,
          price_change_percentage_24h_in_currency: 0,
          price_change_percentage_7d_in_currency: 0.01,
          market_cap: 58_000_000_000,
          fully_diluted_valuation: 58_000_000_000,
          market_cap_rank: 7,
          total_volume: 8_200_000_000,
          circulating_supply: 58_000_000_000,
          total_supply: 58_000_000_000,
          max_supply: null,
          sparkline_in_7d: {
            price: Array.from({ length: 36 }, () => 0.9999),
          },
        },
        {
          id: "jupiter-exchange-solana",
          symbol: "jup",
          name: "Jupiter",
          image: "https://coin-images.coingecko.com/jup.png",
          current_price: 1.12,
          price_change_percentage_1h_in_currency: -0.3,
          price_change_percentage_24h_in_currency: 2.75,
          price_change_percentage_7d_in_currency: 8.4,
          market_cap: 3_000_000_000,
          fully_diluted_valuation: 11_200_000_000,
          market_cap_rank: 42,
          total_volume: 210_000_000,
          circulating_supply: 2_680_000_000,
          total_supply: 7_000_000_000,
          max_supply: 10_000_000_000,
        },
        {
          id: "obscure-wrapped-btc",
          symbol: "wobscure",
          name: "Obscure Wrapped Rank-1 Token",
          image: "https://coin-images.coingecko.com/obscure.png",
          current_price: 95_000,
          market_cap: 1_900_000_000_000,
          market_cap_rank: 1,
          total_volume: 50_000,
        },
        {
          id: "cg-only-sol-token",
          symbol: "cgonly",
          name: "CoinGecko Listed Only",
          image: "https://coin-images.coingecko.com/cgonly.png",
          current_price: 0.45,
          price_change_percentage_24h_in_currency: -3.2,
          market_cap: 12_000_000,
          market_cap_rank: 950,
          total_volume: 320_000,
        },
      ]);
    }

    if (url.includes("/coins/markets") && url.includes("page=2")) {
      return Response.json([]);
    }

    // CoinGecko /coins/{id} profile (on-demand for /token/:mint)
    if (url.includes("/coins/solana?")) {
      return Response.json({
        id: "solana",
        description: {
          en: "Solana is a high-throughput Layer 1 blockchain designed for global finance and decentralized applications.",
        },
        links: {
          homepage: ["https://solana.com"],
          twitter_screen_name: "solana",
          telegram_channel_identifier: "solana",
        },
      });
    }

    // GeckoTerminal Solana pools (on-demand for /token/:mint)
    if (url.includes("api.geckoterminal.com/api/v2/networks/solana/tokens/")) {
      if (url.includes(SOL_MINT)) {
        return Response.json({
          data: [
            {
              id: "solana_Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
              attributes: {
                name: "SOL / USDC",
                address: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
                reserve_in_usd: "14980000",
                volume_usd: { h24: "47750000" },
                transactions: { h24: { buys: 28000, sells: 28400 } },
                price_change_percentage: { h24: "5.24" },
              },
              relationships: { dex: { data: { id: "orca" } } },
            },
          ],
        });
      }
      return Response.json({ data: [] });
    }

    return new Response("Not Found", { status: 404 });
  };
}

beforeEach(() => {
  clearAllRegistryCaches();
  clearCoinGeckoCache();
  // Prevent any accidental live internet calls in tests
  vi.stubGlobal("fetch", offlineFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearAllRegistryCaches();
  clearCoinGeckoCache();
});

describe("data/curated.json & data/blocked.json integrity", () => {
  it("contains >= 170 unique, strictly valid canonical Solana mainnet mints and 7 permanent safety-blocked mints", () => {
    expect(Array.isArray(rawCuratedData)).toBe(true);
    expect(rawCuratedData.length).toBeGreaterThanOrEqual(170);

    const seenMints = new Set<string>();
    for (let i = 0; i < rawCuratedData.length; i += 1) {
      const result = validateCuratedSeedToken(rawCuratedData[i], i);
      expect(result.ok, result.ok ? undefined : result.errors.join("; ")).toBe(
        true,
      );
      if (result.ok) {
        expect(isValidSolanaMint(result.value.mint)).toBe(true);
        expect(seenMints.has(result.value.mint)).toBe(false);
        seenMints.add(result.value.mint);
        if (result.value.logoUrl !== null) {
          expect(isSafeHttpsUrl(result.value.logoUrl)).toBe(true);
        }
      }
    }

    expect(getCuratedSeed().length).toBe(rawCuratedData.length);
    const staticBlocked = getStaticBlockedMints();
    expect(staticBlocked.length).toBe(7);
    // Insolvent Sollet bridge mints must never appear in curated.json
    for (const b of staticBlocked) {
      expect(seenMints.has(b.mint)).toBe(false);
    }
  });

  it("rejects non-Solana addresses and unsafe URLs", () => {
    expect(isValidSolanaMint("not-a-mint")).toBe(false);
    expect(isValidSolanaMint("0x1234567890abcdef")).toBe(false);
    expect(isValidSolanaMint("0OIl".repeat(10))).toBe(false);
    expect(isValidSolanaMint(SOL_MINT)).toBe(true);
    expect(isValidSolanaMint(LIVE_NEW_MINT)).toBe(true);

    expect(isSafeHttpsUrl("http://example.com/logo.png")).toBe(false);
    expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsUrl("https://user:pass@example.com/logo.png")).toBe(
      false,
    );
    expect(isSafeHttpsUrl("https://cdn.example.com/logo.png")).toBe(true);
  });
});

describe("strictly private API authentication & fail-closed 404s", () => {
  it("returns opaque 404 when PENNYSIA_TOKENS_API_KEY is unconfigured or blank", async () => {
    const res1 = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
      makeEnv({ PENNYSIA_TOKENS_API_KEY: undefined }),
    );
    expect(res1.status).toBe(404);
    expect(await res1.text()).toBe("Not Found");

    const res2 = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: "Bearer   " },
      }),
      makeEnv({ PENNYSIA_TOKENS_API_KEY: "   " }),
    );
    expect(res2.status).toBe(404);
  });

  it("returns opaque 404 when Authorization header is missing, wrong, or cross-secret", async () => {
    const env = makeEnv();

    for (const headers of [
      undefined,
      { authorization: "Bearer wrong-token" },
      { authorization: `Basic ${TEST_API_KEY}` },
      { authorization: `Bearer ${TEST_ADMIN_TOKEN}` },
    ]) {
      const res = await handleRequest(
        new Request("https://tokens.pennysia.com/private/v1/tokens", {
          headers,
        }),
        env,
      );
      expect(res.status).toBe(404);
    }
  });

  it("exposes zero public JSON token endpoints", async () => {
    const env = makeEnv();
    const forbiddenPublicPaths = [
      "/list.json",
      "/tokens.json",
      "/curated.json",
      "/api/v1/tokens",
      "/api/v1/tokens/curated",
      "/v1/tokens",
    ];

    for (const path of forbiddenPublicPaths) {
      const res = await handleRequest(
        new Request(`https://tokens.pennysia.com${path}`),
        env,
      );
      expect(res.status, path).toBe(404);
    }
  });

  it("returns opaque 404 for admin override endpoints when ADMIN_TOKEN is unset or wrong", async () => {
    const { kv } = createMemoryKv();

    const unconfigured = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        headers: { authorization: `Bearer ${TEST_ADMIN_TOKEN}` },
      }),
      makeEnv({ ADMIN_TOKEN: undefined, OVERRIDES_KV: kv }),
    );
    expect(unconfigured.status).toBe(404);

    const invalid = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: {
          authorization: `Bearer ${TEST_API_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ mint: SCAM_MINT, status: "blocked" }),
      }),
      makeEnv({ OVERRIDES_KV: kv }),
    );
    expect(invalid.status).toBe(404);
  });
});

describe("upstream source fetchers & fail-closed behavior", () => {
  it("maps tokens.xyz curated lists, enriches unpriced variants, and fails closed when unset or errored", async () => {
    expect(mapTokensXyzListSlug("majors")).toBe("majors");
    expect(mapTokensXyzListSlug("currencies")).toBe("stablecoins");
    expect(mapTokensXyzListSlug("lsts")).toBe("lsts");
    expect(mapTokensXyzListSlug("rwas")).toBe("rwas");
    expect(mapTokensXyzListSlug("metals")).toBe("rwas");
    expect(mapTokensXyzListSlug("etfs")).toBe("rwas");
    expect(mapTokensXyzListSlug("stocks")).toBe("stocks");
    expect(mapTokensXyzListSlug("pre-ipo-t-tokens")).toBe("stocks");

    // Unset API key -> empty map without network call
    const calls: Array<{ url: string; headers: Headers }> = [];
    const fixtureFetch = createMultiSourceFixtureFetch(calls);
    const empty = await fetchTokensXyzSource({
      apiKey: undefined,
      fetchImpl: fixtureFetch,
    });
    expect(empty.size).toBe(0);
    expect(calls).toHaveLength(0);

    // Configured API key -> fetches lists + variants for unpriced NVDAx
    const loaded = await fetchTokensXyzSource({
      apiKey: TEST_TXYZ_KEY,
      fetchImpl: fixtureFetch,
    });
    expect(loaded.size).toBe(3);
    expect(calls.some((c) => c.url.includes("/v2/lists/tokens"))).toBe(true);
    expect(calls.some((c) => c.url.includes("/v2/variants?keys="))).toBe(true);
    expect(calls[0]?.headers.get("x-api-key")).toBe(TEST_TXYZ_KEY);

    const nvda = loaded.get(TXYZ_STOCK_MINT);
    expect(nvda?.lists.sort()).toEqual(["rwas", "stocks"]);
    expect(nvda?.priceUsd).toBe(138.25);
    expect(nvda?.change1hPct).toBe(0.42);
    expect(nvda?.change24hPct).toBe(3.15);
    expect(nvda?.marketCapUsd).toBe(95_000_000);
    expect(nvda?.coingeckoId).toBe("nvidia-xstock");

    const flagged = loaded.get(TXYZ_FLAGGED_MINT);
    expect(flagged?.advisory).toBe("flagged");
    expect(flagged?.lists).toEqual(["stablecoins"]);

    // Upstream failure -> silent empty map
    const errored = await fetchTokensXyzSource({
      apiKey: TEST_TXYZ_KEY,
      fetchImpl: offlineFetch,
    });
    expect(errored.size).toBe(0);
  });

  it("fetches Jupiter Verified v2 with lite/pro endpoint switching and extracts audit/market/program", async () => {
    const calls: Array<{ url: string; headers: Headers }> = [];
    const fixtureFetch = createMultiSourceFixtureFetch(calls);

    const liteRes = await fetchJupiterVerifiedSource({
      fetchImpl: fixtureFetch,
    });
    expect(calls[0]?.url).toBe(JUPITER_LITE_VERIFIED_URL);
    expect(calls[0]?.headers.get("x-api-key")).toBeNull();
    expect(liteRes.size).toBe(4);

    const jup22 = liteRes.get(JUP_ONLY_MINT);
    expect(jup22).toMatchObject({
      symbol: "JUP22",
      program: "token-2022",
      decimals: 6,
      priceUsd: 2.34,
      marketCapUsd: 120_000_000,
      fdvUsd: 240_000_000,
      liquidityUsd: 18_500_000,
      holders: 42_100,
      organicScore: 87.3,
      change24hPct: -1.85,
      volume24hUsd: 2_100_000,
      mintAuthorityRevoked: true,
      freezeAuthorityRevoked: false,
    });

    const proCalls: Array<{ url: string; headers: Headers }> = [];
    await fetchJupiterVerifiedSource({
      apiKey: TEST_JUP_KEY,
      fetchImpl: createMultiSourceFixtureFetch(proCalls),
    });
    expect(proCalls[0]?.url).toBe(JUPITER_PRO_VERIFIED_URL);
    expect(proCalls[0]?.headers.get("x-api-key")).toBe(TEST_JUP_KEY);

    // Fails closed silently on error
    const errored = await fetchJupiterVerifiedSource({
      fetchImpl: offlineFetch,
    });
    expect(errored.size).toBe(0);

    // Batch mint lookup (/tokens/v2/search?query=...) & -100% fail-closed guard when usdPrice is null
    const extra = await fetchJupiterTokensByMints([SOL_MINT, JUP_ONLY_MINT], {
      fetchImpl: async () =>
        Response.json([
          {
            id: SOL_MINT,
            symbol: "WYLDS",
            name: "Hastra Wrapped YLDS",
            decimals: 6,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            usdPrice: 0.9994,
            liquidity: 1137,
            holderCount: 490,
            stats24h: { priceChange: -0.097, buyVolume: 120, sellVolume: 98 },
          },
          {
            id: JUP_ONLY_MINT,
            symbol: "WM",
            name: "WrappedM",
            decimals: 6,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            // Missing usdPrice -> Jupiter emits bogus -100 priceChange -> must fail closed to null
            liquidity: 10,
            holderCount: 90,
            stats24h: { priceChange: -100, buyVolume: 500, sellVolume: 449 },
          },
        ]),
    });
    expect(extra.get(SOL_MINT)?.holders).toBe(490);
    expect(extra.get(SOL_MINT)?.change24hPct).toBeCloseTo(-0.097, 3);
    expect(extra.get(JUP_ONLY_MINT)?.holders).toBe(90);
    expect(extra.get(JUP_ONLY_MINT)?.change24hPct).toBeNull();
  });

  it("fetches real 7D hourly Jupiter Datapi sparklines and fails closed on empty/error responses", async () => {
    const requestedUrls: string[] = [];
    const sparkFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes(SOL_MINT)) {
        return Response.json({
          candles: Array.from({ length: 168 }, (_, i) => ({
            time: 1_797_000_000 + i * 3600,
            close: 70 + i * 0.02,
          })),
        });
      }
      if (url.includes(JUP_ONLY_MINT)) {
        return Response.json({ candles: [{ time: 1_797_000_000, close: 1.0 }] });
      }
      return new Response("Unavailable", { status: 503 });
    };

    const pts = await fetchJupiterSparkline(SOL_MINT, {
      fetchImpl: sparkFetch,
      nowMs: 1_800_000_000_000,
    });
    expect(pts).not.toBeNull();
    expect(pts?.length).toBe(168);
    expect(pts?.[0]).toBeCloseTo(70.0, 6);
    expect(pts?.[167]).toBeCloseTo(70.0 + 167 * 0.02, 6);
    expect(requestedUrls[0]).toContain("interval=1_HOUR");
    expect(requestedUrls[0]).toContain("candles=168");
    expect(requestedUrls[0]).toContain("type=price");

    // Fewer than 2 closes or upstream error -> fail closed null
    expect(
      await fetchJupiterSparkline(JUP_ONLY_MINT, { fetchImpl: sparkFetch }),
    ).toBeNull();
    expect(
      await fetchJupiterSparkline(USDC_MINT, { fetchImpl: sparkFetch }),
    ).toBeNull();
    expect(
      await fetchJupiterSparkline("invalid-mint", { fetchImpl: sparkFetch }),
    ).toBeNull();

    // Batch helper returns only mints with >= 2 valid closes
    const batch = await fetchJupiterSparklinesByMints(
      [SOL_MINT, JUP_ONLY_MINT, USDC_MINT],
      { fetchImpl: sparkFetch, nowMs: 1_800_000_000_000 },
    );
    expect(batch.size).toBe(1);
    expect(batch.get(SOL_MINT)?.length).toBe(168);
  });

  it("resolves CoinGecko Pro/Demo/Public endpoints and fails closed on 429 without touching KV", async () => {
    expect(resolveCoinGeckoEndpoint(TEST_CG_KEY, undefined)).toEqual({
      baseUrl: COINGECKO_PRO_BASE_URL,
      headers: { "x-cg-pro-api-key": TEST_CG_KEY },
      mode: "pro",
    });
    expect(resolveCoinGeckoEndpoint(TEST_CG_KEY, "demo")).toEqual({
      baseUrl: COINGECKO_PUBLIC_BASE_URL,
      headers: { "x-cg-demo-api-key": TEST_CG_KEY },
      mode: "demo",
    });
    expect(resolveCoinGeckoEndpoint(undefined, undefined)).toEqual({
      baseUrl: COINGECKO_PUBLIC_BASE_URL,
      headers: {},
      mode: "public",
    });

    const cgCalls: Array<{ url: string; headers: Headers }> = [];
    const data = await fetchCoinGeckoSource({
      apiKey: TEST_CG_KEY,
      plan: "demo",
      fetchImpl: createMultiSourceFixtureFetch(cgCalls),
    });
    expect(
      cgCalls.some(
        (c) =>
          c.url.includes("/coins/markets") && c.url.includes("sparkline=true"),
      ),
    ).toBe(true);
    expect(data.byMint.get(SOL_MINT)?.priceUsd).toBe(186.42);
    expect(data.byMint.get(SOL_MINT)?.marketCapRank).toBe(5);
    expect(data.byMint.get(USDC_MINT)?.marketCapUsd).toBe(58_000_000_000);
    expect(data.byMint.get(CG_ONLY_MINT)?.symbol).toBe("CGONLY");

    // Full hourly 7D sparkline preserved (168 pts) so 1D homepage slicing yields exact 25 hourly points; missing -> null
    const solSpark = data.byMint.get(SOL_MINT)?.sparkline7d ?? null;
    expect(solSpark).not.toBeNull();
    expect(solSpark?.length).toBe(168);
    expect(solSpark?.[0]).toBeCloseTo(165.0, 6);
    expect(solSpark?.[167]).toBeCloseTo(165.0 + 167 * 0.128, 6);
    const solSpark1d = sliceSparkline24h(solSpark);
    expect(solSpark1d?.length).toBe(25);
    expect(solSpark1d?.[0]).toBeCloseTo(165.0 + 143 * 0.128, 6);
    expect(solSpark1d?.[24]).toBeCloseTo(165.0 + 167 * 0.128, 6);
    expect(data.byMint.get(CG_ONLY_MINT)?.sparkline7d).toBeNull();

    // Fail-closed sparkline parser: never synthesizes missing or 1-point arrays
    expect(compactSparkline7d(undefined)).toBeNull();
    expect(compactSparkline7d({ price: [] })).toBeNull();
    expect(compactSparkline7d({ price: [1.23] })).toBeNull();
    expect(compactSparkline7d({ price: [0, -5, Number.NaN] })).toBeNull();
    expect(compactSparkline7d({ price: [10, 11, 12] })).toEqual([10, 11, 12]);

    // 429 fails closed silently to empty maps
    const rateLimited = await fetchCoinGeckoSource({
      fetchImpl: async () => new Response("Too Many Requests", { status: 429 }),
    });
    expect(rateLimited.byMint.size).toBe(0);
    expect(rateLimited.byId.size).toBe(0);
  });
});

describe("multi-source merge, exact /private/v1/tokens contract & RPC", () => {
  it("merges Pennysia + tokens.xyz + Jupiter + CoinGecko with exact payload shape and sort priority", async () => {
    const { kv, store } = createMemoryKv();
    const env = makeEnv({
      OVERRIDES_KV: kv,
      TOKENS_XYZ_API_KEY: TEST_TXYZ_KEY,
      JUPITER_API_KEY: TEST_JUP_KEY,
      COINGECKO_API_KEY: TEST_CG_KEY,
    });
    const fixtureFetch = createMultiSourceFixtureFetch();

    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
      env,
      { fetchImpl: fixtureFetch, nowMs: 1800000000000 },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    // CRITICAL COMPLIANCE: CoinGecko data must NEVER be written to KV
    expect(store.size).toBe(0);

    const body = (await res.json()) as PennysiaPrivateRegistryPayload;
    expect(Object.keys(body).sort()).toEqual([
      "blockedMints",
      "lists",
      "sourcesActive",
      "tokens",
      "totalCount",
      "updatedAt",
      "verifiedCount",
      "verifiedMints",
    ]);

    expect(body.sourcesActive).toEqual([
      "pennysia",
      "tokens.xyz",
      "jupiter",
      "coingecko",
    ]);
    const seedLen = getCuratedSeed().length;
    // curated seed + NVDAx + FLAG + JUP22 + wOBSCURE (CG_ONLY_MINT excluded!)
    expect(body.totalCount).toBe(seedLen + 4);
    expect(body.tokens).toHaveLength(seedLen + 4);
    expect(body.blockedMints).toEqual(
      getStaticBlockedMints()
        .map((b) => b.mint)
        .sort(),
    );

    // Sorting check: SOL (featured native asset) is pinned #1, followed by Pennysia-verified majors
    // ahead of obscure rank-1 wrapped token (wOBSCURE with $1.9T mcap)!
    expect(body.tokens.slice(0, 4).map((t) => t.symbol)).toEqual([
      "SOL",
      "USDT",
      "USDC",
      "JUP",
    ]);
    const obscureIdx = body.tokens.findIndex(
      (t) => t.mint === WRAPPED_RANK1_MINT,
    );
    expect(obscureIdx).toBeGreaterThanOrEqual(seedLen);

    // Exact token shape check on SOL (merged across all 4 sources)
    const sol = body.tokens.find((t) => t.mint === SOL_MINT);
    expect(sol).toBeDefined();
    expect(Object.keys(sol as RegistryToken).sort()).toEqual([
      "advisory",
      "coingeckoId",
      "decimals",
      "lists",
      "logoUrl",
      "market",
      "mint",
      "name",
      "notes",
      "program",
      "risk",
      "sources",
      "status",
      "symbol",
      "website",
    ]);
    expect(Object.keys((sol as RegistryToken).risk).sort()).toEqual([
      "freezeAuthorityRevoked",
      "mintAuthorityRevoked",
      "organicScore",
    ]);
    expect(Object.keys((sol as RegistryToken).market).sort()).toEqual([
      "change1hPct",
      "change24hPct",
      "change7dPct",
      "circulatingSupply",
      "fdvUsd",
      "holders",
      "liquidityUsd",
      "marketCapRank",
      "marketCapUsd",
      "maxSupply",
      "priceUsd",
      "totalSupply",
      "volume24hUsd",
    ]);

    expect(sol).toMatchObject({
      mint: SOL_MINT,
      symbol: "SOL",
      status: "verified",
      sources: ["pennysia", "tokens.xyz", "jupiter", "coingecko"],
      advisory: "none",
      risk: {
        mintAuthorityRevoked: true,
        freezeAuthorityRevoked: true,
        organicScore: 98.5,
      },
      market: {
        priceUsd: 186.42,
        change1hPct: 0.85,
        change24hPct: 5.24,
        change7dPct: 12.6,
        marketCapUsd: 89_500_000_000,
        fdvUsd: 110_000_000_000,
        marketCapRank: 5,
        volume24hUsd: 4_800_000_000,
        circulatingSupply: 480_000_000,
        totalSupply: 590_000_000,
        maxSupply: null,
        liquidityUsd: 650_000_000,
        holders: 3_400_000,
      },
    });

    // Advisory-flagged token is downgraded to "listed" even when Jupiter Verified
    const flagged = body.tokens.find((t) => t.mint === TXYZ_FLAGGED_MINT);
    expect(flagged?.advisory).toBe("flagged");
    expect(flagged?.status).toBe("listed");
    expect(body.verifiedMints).not.toContain(TXYZ_FLAGGED_MINT);

    // Unverified CoinGecko-only token is excluded from the curated directory (enrichment only)
    const cgOnly = body.tokens.find((t) => t.mint === CG_ONLY_MINT);
    expect(cgOnly).toBeUndefined();
    expect(body.verifiedMints).not.toContain(CG_ONLY_MINT);

    // Jupiter Token-2022 LST token gets verified status + lsts list + Token-2022 program
    const jup22 = body.tokens.find((t) => t.mint === JUP_ONLY_MINT);
    expect(jup22?.status).toBe("verified");
    expect(jup22?.program).toBe("token-2022");
    expect(jup22?.lists).toEqual(["lsts"]);
    expect(body.verifiedMints).toContain(JUP_ONLY_MINT);
  });

  it("exposes WorkerEntrypoint.getPrivateRegistry() RPC matching HTTP /private/v1/tokens", async () => {
    const env = makeEnv();
    const worker = new PennysiaTokensWorker(createFakeExecutionContext(), env);

    const seedLen = getCuratedSeed().length;
    const rpcPayload = await worker.getPrivateRegistry();
    expect(rpcPayload.totalCount).toBe(seedLen);
    expect(rpcPayload.verifiedCount).toBe(seedLen);
    expect(rpcPayload.verifiedMints).toContain(SOL_MINT);
    expect(rpcPayload.blockedMints).toEqual(
      getStaticBlockedMints()
        .map((b) => b.mint)
        .sort(),
    );

    const httpRes = await worker.fetch(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
    );
    expect(httpRes.status).toBe(200);
    expect(await httpRes.json()).toEqual(rpcPayload);
  });

  it("deduplicates concurrent requests via single-flight cache within 3-min TTL", async () => {
    let fetchCount = 0;
    const countingFetch: typeof fetch = async (input, init) => {
      fetchCount += 1;
      return createMultiSourceFixtureFetch()(input, init);
    };
    vi.stubGlobal("fetch", countingFetch);

    const env = makeEnv({ TOKENS_XYZ_API_KEY: TEST_TXYZ_KEY });
    const [a, b, c] = await Promise.all([
      getPrivateRegistry(env, { nowMs: 1_800_000_000_000 }),
      getPrivateRegistry(env, { nowMs: 1_800_000_000_000 }),
      getPrivateRegistry(env, { nowMs: 1_800_000_000_000 }),
    ]);

    expect(a.totalCount).toBe(getCuratedSeed().length + 4);
    expect(b).toBe(a);
    expect(c).toBe(a);
    const callsAfterFirst = fetchCount;
    expect(callsAfterFirst).toBeGreaterThan(0);

    // Subsequent call within 3-minute fresh TTL hits memory cache with zero upstream calls
    const cached = await getPrivateRegistry(env, {
      nowMs: 1_800_000_060_000,
    });
    expect(cached).toBe(a);
    expect(fetchCount).toBe(callsAfterFirst);

    // Stale-While-Revalidate (between 3 min and 15 min): returns cached immediately and triggers waitUntil refresh
    const bgTasks: Promise<unknown>[] = [];
    const stale = await getPrivateRegistry(env, {
      nowMs: 1_800_000_000_000 + REGISTRY_CACHE_TTL_MS + 10_000,
      waitUntil: (p) => bgTasks.push(p),
    });
    expect(stale).toBe(a);
    expect(bgTasks).toHaveLength(1);
    await Promise.all(bgTasks);
    expect(fetchCount).toBeGreaterThan(callsAfterFirst);
  });

  it("serves observability /health probe without leaking mints or secrets", async () => {
    const env = makeEnv();
    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/health"),
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    const seedLen = getCuratedSeed().length;
    expect(body).toEqual({
      ok: true,
      count: seedLen,
      totalCount: seedLen,
      pricedCount: 0,
      categorizedCount: seedLen,
      cacheState: "fresh",
      sourcesActive: ["pennysia"],
    });
  });

  it("classifies yield-bearing/wrapped/launchpad tokens deterministically and fails closed on uncorroborated inflated mcap", () => {
    expect(classifyJupiterTags(["verified", "yb"], "USDY", "Ondo US Dollar Yield")).toEqual({
      lists: ["defi", "stablecoins"],
      excluded: false,
    });
    expect(classifyJupiterTags(["verified", "deprecated"]).excluded).toBe(true);

    expect(
      inferSecondaryLists({
        mint: SOL_MINT,
        symbol: "SolvBTC",
        name: "SolvBTC",
        priceUsd: 88_000,
      }),
    ).toEqual(["majors"]);
    expect(
      inferSecondaryLists({
        mint: "HNg5PYJmtqcmzXrv6S9zP1CDKk5BgDuyFBxbvNApump",
        symbol: "MEME",
        name: "Fun Coin",
        priceUsd: 0.01,
      }),
    ).toEqual(["memes"]);

    // Sector-accurate secondary classification (DeFi blue-chips, AI, DePIN, ETH LSTs, ETFs)
    expect(
      inferSecondaryLists({ mint: SOL_MINT, symbol: "AAVE", name: "Aave", priceUsd: 160 }),
    ).toEqual(["defi"]);
    expect(
      inferSecondaryLists({ mint: SOL_MINT, symbol: "LINK", name: "Chainlink", priceUsd: 15 }),
    ).toEqual(["defi"]);
    expect(
      inferSecondaryLists({ mint: SOL_MINT, symbol: "RENDER", name: "Render", priceUsd: 4.5 }),
    ).toEqual(["ai"]);
    expect(
      inferSecondaryLists({ mint: SOL_MINT, symbol: "FIL", name: "Filecoin", priceUsd: 3.2 }),
    ).toEqual(["depin"]);
    expect(
      inferSecondaryLists({ mint: SOL_MINT, symbol: "wstETH", name: "Wrapped stETH", priceUsd: 3000 }),
    ).toEqual(["lsts"]);
    expect(
      inferSecondaryLists({
        mint: SOL_MINT,
        symbol: "SPYon",
        name: "SPDR S&P 500 ETF (Ondo Tokenized ETF)",
        priceUsd: 590,
      }),
    ).toEqual(["rwas"]);

    // Canonical 8-category primary resolution & core-first taxonomy order
    expect(PRIMARY_MARKET_CATEGORIES).toEqual([
      "majors",
      "stable",
      "stock",
      "rwa",
      "staking",
      "defi",
      "ai",
      "meme",
    ]);
    expect(resolvePrimaryCategory({ symbol: "SOL", lists: ["majors", "lsts", "perps"] })).toBe("majors");
    expect(resolvePrimaryCategory({ symbol: "cbBTC", lists: ["majors"] })).toBe("majors");
    expect(resolvePrimaryCategory({ symbol: "JUP", lists: ["majors", "defi", "perps"] })).toBe("defi");
    expect(resolvePrimaryCategory({ symbol: "BONK", lists: ["majors", "memes", "perps"] })).toBe("meme");
    expect(resolvePrimaryCategory({ symbol: "RENDER", lists: ["majors", "ai", "depin"] })).toBe("ai");
    expect(resolvePrimaryCategory({ symbol: "JitoSOL", lists: ["lsts"] })).toBe("staking");
    expect(resolvePrimaryCategory({ symbol: "SPYx", name: "SP500 xStock", lists: ["rwas"] })).toBe("rwa");
    expect(resolvePrimaryCategory({ symbol: "NVDAx", name: "NVIDIA xStock", lists: ["rwas", "stocks"] })).toBe("stock");
    expect(resolvePrimaryCategory({ symbol: "USDC", lists: ["stablecoins"] })).toBe("stable");

    // Meme-name guard prevents meme tokens with gold/treasury/USD/SOL names from leaking into RWA/stable/staking
    expect(resolvePrimaryCategory({ symbol: "PEPEGOLD", name: "Pepe Gold", lists: [] })).toBe("meme");
    expect(resolvePrimaryCategory({ symbol: "DOGETBILL", name: "Doge Treasury", lists: ["memes"] })).toBe("meme");
    expect(
      inferSecondaryLists({ mint: SOL_MINT, symbol: "PEPEGOLD", name: "Pepe Gold", priceUsd: 0.02 }),
    ).toEqual(["memes"]);
    expect(
      inferSecondaryLists({ mint: SOL_MINT, symbol: "DOGEUSD", name: "Doge Dollar", priceUsd: 1.0 }),
    ).toEqual(["memes"]);
    expect(
      inferSecondaryLists({ mint: SOL_MINT, symbol: "INUSOL", name: "Inu Staked SOL", priceUsd: 80 }),
    ).toEqual(["memes"]);

    // Canonical bridged cross-chain mints resolve to bridged-asset origin labels
    const linkOrigin = classifyTokenOrigin({
      mint: "LinkhB3afbBKb2EQQu7s7umdZceV3wcvAUJhQAfQ23L",
      symbol: "LINK",
      name: "Chainlink Token",
      lists: ["majors", "defi"],
      sources: ["pennysia", "jupiter"],
      launchpad: null,
    });
    expect(linkOrigin.origin.category).toBe("bridged-asset");
    expect(linkOrigin.origin.label).toBe("Chainlink CCIP Bridge (Ethereum)");
    expect(linkOrigin.expectedIssuerAuthority).toBe(true);

    const zecOrigin = classifyTokenOrigin({
      mint: "A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS",
      symbol: "ZEC",
      name: "Zcash",
      lists: ["majors"],
      sources: ["pennysia", "jupiter"],
      launchpad: null,
    });
    expect(zecOrigin.origin.category).toBe("bridged-asset");
    expect(zecOrigin.origin.label).toBe("OmniBridge (Zcash)");

    const ccOrigin = classifyTokenOrigin({
      mint: "9fQdbtgJDvBXAX9QefbsSXBiEzMsv79ve4Lj7cbJeh2M",
      symbol: "CC",
      name: "Canton Coin",
      lists: ["majors"],
      sources: ["jupiter"],
      launchpad: null,
    });
    expect(ccOrigin.origin.category).toBe("bridged-asset");
    expect(ccOrigin.origin.label).toBe("LayerZero OFT (Canton)");

    const gtOrigin = classifyTokenOrigin({
      mint: "GThUuvC3NMqgJbu5PKCa1NnrPFSPwQehRjt656p4JTub",
      symbol: "GT",
      name: "Gate",
      lists: ["majors"],
      sources: ["pennysia", "jupiter"],
      launchpad: null,
    });
    expect(gtOrigin.origin.category).toBe("bridged-asset");
    expect(gtOrigin.origin.label).toBe("LayerZero OFT (GateChain)");

    const pepeOrigin = classifyTokenOrigin({
      mint: "PEPEqnuuCDbBC89p1u9vpnP1KQ2oj1xTcQBsjt9X55m",
      symbol: "PEPE",
      name: "Pepe",
      lists: ["memes"],
      sources: ["jupiter"],
      launchpad: null,
    });
    expect(pepeOrigin.origin.category).toBe("bridged-asset");
    expect(pepeOrigin.origin.label).toBe("Cross-Chain Bridge (Ethereum)");

    // Uncorroborated $9.8B Jupiter-only pre-minted mcap on $405 vol -> fails closed to null
    const sanitized = sanitizeJupiterMarketMetrics({
      isStockLike: false,
      isCoreCurated: false,
      hasTokensXyz: false,
      cgMarketCapUsd: null,
      jupMarketCapUsd: 9_790_000_000,
      jupFdvUsd: 9_790_000_000,
      jupVolume24hUsd: 405,
      jupVolume1hUsd: 0,
      jupLiquidityUsd: 37_000,
    });
    expect(sanitized.marketCapUsd).toBeNull();
    expect(sanitized.fdvUsd).toBeNull();
  });

  it("serves SEO /robots.txt (disallowing /private/) and /sitemap.xml", async () => {
    const env = makeEnv();
    const robotsRes = await handleRequest(
      new Request("https://tokens.pennysia.com/robots.txt"),
      env,
    );
    expect(robotsRes.status).toBe(200);
    const robots = await robotsRes.text();
    expect(robots).toContain("Disallow: /private/");
    expect(robots).toContain("Sitemap: https://tokens.pennysia.com/sitemap.xml");

    const sitemapRes = await handleRequest(
      new Request("https://tokens.pennysia.com/sitemap.xml"),
      env,
    );
    expect(sitemapRes.status).toBe(200);
    expect(sitemapRes.headers.get("content-type")).toContain("application/xml");
    const xml = await sitemapRes.text();
    expect(xml).toContain("<loc>https://tokens.pennysia.com/</loc>");
    expect(xml).toContain(`<loc>https://tokens.pennysia.com/token/${SOL_MINT}</loc>`);
  });
});

describe("KV override precedence (blocked excludes from tokens)", () => {
  it("excludes blocked mints from tokens across all sources and supports live add/edit/delete", async () => {
    const { kv } = createMemoryKv();
    const env = makeEnv({
      OVERRIDES_KV: kv,
      TOKENS_XYZ_API_KEY: TEST_TXYZ_KEY,
    });
    const fixtureFetch = createMultiSourceFixtureFetch();
    const adminHeaders = {
      authorization: `Bearer ${TEST_ADMIN_TOKEN}`,
      "content-type": "application/json",
    };

    // 1. Add a brand-new verified token live
    const addRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          mint: LIVE_NEW_MINT,
          symbol: "PENNY",
          name: "Pennysia Governance",
          decimals: 6,
          program: "token-2022",
          status: "verified",
          lists: ["defi"],
          website: "https://pennysia.com",
          notes: "Added via live KV override",
        }),
      }),
      env,
    );
    expect(addRes.status).toBe(200);

    // 2. Override USDC metadata & status to "listed"
    const editRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          mint: USDC_MINT,
          status: "listed",
          lists: ["majors", "stablecoins", "defi"],
          notes: "Downgraded temporarily for review",
        }),
      }),
      env,
    );
    expect(editRes.status).toBe(200);

    // 3. Block SOL (present in curated + tokens.xyz + Jupiter + CoinGecko) & unknown SCAM_MINT
    await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ mint: SOL_MINT, status: "blocked" }),
      }),
      env,
    );
    await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ mint: SCAM_MINT, status: "blocked" }),
      }),
      env,
    );

    const privateRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
      env,
      { fetchImpl: fixtureFetch },
    );
    const snapshot = (await privateRes.json()) as PennysiaPrivateRegistryPayload;

    // Blocked mints MUST be excluded from `tokens` and listed in `blockedMints` (alongside static safety blocklist)
    const staticBlockedMints = getStaticBlockedMints().map((b) => b.mint);
    expect(snapshot.tokens.find((t) => t.mint === SOL_MINT)).toBeUndefined();
    expect(snapshot.tokens.find((t) => t.mint === SCAM_MINT)).toBeUndefined();
    expect(snapshot.blockedMints).toEqual(
      [...staticBlockedMints, SCAM_MINT, SOL_MINT].sort(),
    );
    expect(snapshot.verifiedMints).not.toContain(SOL_MINT);
    expect(snapshot.verifiedMints).not.toContain(USDC_MINT);
    expect(snapshot.verifiedMints).toContain(LIVE_NEW_MINT);

    const usdc = snapshot.tokens.find((t) => t.mint === USDC_MINT);
    expect(usdc?.status).toBe("listed");
    expect(usdc?.lists).toEqual(["majors", "stablecoins", "defi"]);
    expect(usdc?.notes).toBe("Downgraded temporarily for review");
    expect(usdc?.sources).toContain("kv-override");

    const penny = snapshot.tokens.find((t) => t.mint === LIVE_NEW_MINT);
    expect(penny?.website).toBe("https://pennysia.com");

    // Blocked SOL returns 404 on /token/:mint and is absent from /
    const detailBlocked = await handleRequest(
      new Request(`https://tokens.pennysia.com/token/${SOL_MINT}`),
      env,
      { fetchImpl: fixtureFetch },
    );
    expect(detailBlocked.status).toBe(404);

    const dirRes = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      env,
      { fetchImpl: fixtureFetch },
    );
    const dirHtml = await dirRes.text();
    expect(dirHtml).not.toContain(SOL_MINT);
    expect(dirHtml).toContain(LIVE_NEW_MINT);

    // Delete SOL block override -> SOL immediately restored
    const delRes = await handleRequest(
      new Request(
        `https://tokens.pennysia.com/private/v1/overrides/${SOL_MINT}`,
        {
          method: "DELETE",
          headers: { authorization: `Bearer ${TEST_ADMIN_TOKEN}` },
        },
      ),
      env,
    );
    expect(delRes.status).toBe(200);

    const restoredRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
      env,
      { fetchImpl: fixtureFetch },
    );
    const restored = (await restoredRes.json()) as PennysiaPrivateRegistryPayload;
    expect(restored.verifiedMints).toContain(SOL_MINT);
    expect(restored.blockedMints).toEqual(
      [...staticBlockedMints, SCAM_MINT].sort(),
    );
  });

  it("enforces blocked > upstream in pure buildRegistrySnapshot", () => {
    const snapshot = buildRegistrySnapshot({
      overrides: [{ mint: SOL_MINT, status: "blocked", updatedAt: 1800000000000 }],
      jupiter: new Map([
        [
          SOL_MINT,
          {
            mint: SOL_MINT,
            symbol: "SOL",
            name: "Solana",
            decimals: 9,
            program: "spl-token",
            logoUrl: null,
            website: null,
            priceUsd: 200,
            marketCapUsd: 90_000_000_000,
            fdvUsd: null,
            liquidityUsd: null,
            circulatingSupply: null,
            totalSupply: null,
            holders: null,
            organicScore: 99,
            change24hPct: 5,
            volume24hUsd: null,
            mintAuthorityRevoked: true,
            freezeAuthorityRevoked: true,
            tags: ["verified"],
          },
        ],
      ]),
    });

    expect(snapshot.tokens.find((t) => t.mint === SOL_MINT)).toBeUndefined();
    expect(snapshot.blockedMints).toContain(SOL_MINT);
    expect(snapshot.verifiedMints).not.toContain(SOL_MINT);
  });

  it("sanitizes spoofed Jupiter volume/liquidity, inflated xStock mcap, active authorities, and prunes dormant/deprecated Jupiter shells", async () => {
    const spoofMint = LIVE_NEW_MINT;
    const xstockMint = TXYZ_STOCK_MINT;
    const usdcLikeMint = JUP_ONLY_MINT;
    const deadShellMint = WRAPPED_RANK1_MINT;

    const jup = await fetchJupiterVerifiedSource({
      fetchImpl: async () =>
        Response.json([
          {
            id: usdcLikeMint,
            symbol: "REGUSD",
            name: "Regulated USD",
            decimals: 6,
            tokenProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
            icon: "https://cdn.example.com/regusd.png",
            usdPrice: 1.0,
            liquidity: 25_000_000,
            mintAuthority: "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG",
            freezeAuthority: "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar",
            audit: { topHoldersPercentage: 25.9 },
            stats1h: {
              buyVolume: 1_000_000,
              sellVolume: 500_000,
              numBuys: 1200,
              numSells: 1300,
              numTraders: 400,
            },
            tags: ["verified", "stable"],
          },
          {
            id: spoofMint,
            symbol: "SPOOF",
            name: "Spoofed Pool Coin",
            decimals: 6,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            icon: "https://cdn.example.com/spoof.png",
            usdPrice: 0.001,
            mcap: 627_000,
            fdv: 627_000,
            liquidity: 24_600_000_000,
            stats24h: {
              buyVolume: 42_000_000_000,
              sellVolume: 49_000_000_000,
            },
            tags: ["verified"],
          },
          {
            id: xstockMint,
            symbol: "MPCx",
            name: "Marathon Petroleum xStock",
            decimals: 8,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            icon: "https://cdn.example.com/mpcx.png",
            usdPrice: 150,
            mcap: 109_000_000_000,
            fdv: 109_000_000_000,
            liquidity: 120_000,
            tags: ["verified", "xstocks", "stocks", "rwa"],
          },
          {
            id: deadShellMint,
            symbol: "DEADx",
            name: "Unpriced Dormant Shell",
            decimals: 8,
            tokenProgram: TOKEN_2022_PROGRAM_ID,
            tags: ["verified", "xstocks", "stocks"],
          },
        ]),
    });

    const snapshot = buildRegistrySnapshot({ jupiter: jup });

    const reg = snapshot.tokens.find((t) => t.mint === usdcLikeMint);
    expect(reg?.risk.mintAuthorityRevoked).toBe(false);
    expect(reg?.risk.freezeAuthorityRevoked).toBe(false);
    expect(reg?.risk.topHoldersPct).toBeCloseTo(25.9, 4);
    expect(reg?.market.volume1hUsd).toBe(1_500_000);
    expect(reg?.market.trades1h).toBe(2500);
    expect(reg?.lists).toContain("stablecoins");

    // Spoofed Jupiter-only pool (both spoofed vol & liq nulled out, no CG backing) is pruned entirely
    const spoof = snapshot.tokens.find((t) => t.mint === spoofMint);
    expect(spoof).toBeUndefined();

    const xstock = snapshot.tokens.find((t) => t.mint === xstockMint);
    expect(xstock?.lists).toContain("stocks");
    expect(xstock?.market.marketCapUsd).toBeNull();
    expect(xstock?.market.fdvUsd).toBeNull();

    // Dormant unpriced Jupiter-only shell is pruned from the curated directory
    expect(
      snapshot.tokens.find((t) => t.mint === deadShellMint),
    ).toBeUndefined();
  });

  it("blocks insolvent legacy Sollet mints and prunes dust-pool xStock shells with distorted prices", () => {
    const soEthMint = "2FPyTwcZLUg1MDrwsyoP4D6s1tM7hAkHYRjkNb5w6Pxk";
    const dustStockMint = LIVE_NEW_MINT;
    const snapshot = buildRegistrySnapshot({
      tokensXyz: new Map([
        [
          dustStockMint,
          {
            mint: dustStockMint,
            symbol: "CLSKx",
            name: "CleanSpark xStock",
            decimals: 8,
            program: "token-2022",
            lists: ["rwas", "stocks"],
            logoUrl: "https://cdn.example.com/clskx.png",
            coingeckoId: null,
            website: null,
            advisory: "none",
            priceUsd: 685.15,
            change1hPct: null,
            change24hPct: null,
            volume24hUsd: 0.02,
            marketCapUsd: 584_000_000,
            fdvUsd: 584_000_000,
            liquidityUsd: 0.05,
          },
        ],
      ]),
      jupiter: new Map([
        [
          soEthMint,
          {
            mint: soEthMint,
            symbol: "soETH",
            name: "Wrapped Ethereum (Sollet)",
            decimals: 6,
            program: "spl-token",
            logoUrl: "https://cdn.example.com/soeth.png",
            website: null,
            priceUsd: 2000,
            marketCapUsd: 58_000_000,
            fdvUsd: 58_000_000,
            liquidityUsd: 9_000,
            circulatingSupply: null,
            totalSupply: null,
            holders: 5000,
            organicScore: 50,
            change24hPct: 0,
            volume24hUsd: 2_600,
            mintAuthorityRevoked: true,
            freezeAuthorityRevoked: true,
            tags: ["verified"],
          },
        ],
      ]),
    });

    expect(snapshot.tokens.find((t) => t.mint === soEthMint)).toBeUndefined();
    expect(snapshot.blockedMints).toContain(soEthMint);
    expect(
      snapshot.tokens.find((t) => t.mint === dustStockMint),
    ).toBeUndefined();
  });

  it("overrides stale CoinGecko price when CoinGecko lacks sparkline and liquid Jupiter diverges >20%, and adopts Jupiter on-chain sparklines", () => {
    const dsolMint = "Dso1bDeDjCQxTrWHqUUi63oBvV7Mdm6WaobLbQ7gnPQ";
    const realSpark = Array.from({ length: 84 }, (_, i) => 72.0 + i * 0.016);

    const snapshot = buildRegistrySnapshot({
      coingecko: {
        byMint: new Map([
          [
            dsolMint,
            {
              coingeckoId: "drift-staked-sol",
              mint: dsolMint,
              symbol: "DSOL",
              name: "Drift Staked SOL",
              logoUrl: null,
              priceUsd: 128.92, // Stale/frozen CoinGecko price
              change1hPct: null,
              change24hPct: -0.67,
              change7dPct: null,
              marketCapUsd: 260_000_000,
              fdvUsd: 260_000_000,
              marketCapRank: 180,
              volume24hUsd: 500_000,
              circulatingSupply: 2_000_000,
              totalSupply: 2_000_000,
              maxSupply: null,
              sparkline7d: null, // Missing sparkline signals stale feed
            },
          ],
        ]),
        byId: new Map(),
      },
      jupiter: new Map([
        [
          dsolMint,
          {
            mint: dsolMint,
            symbol: "dSOL",
            name: "Drift Staked SOL",
            decimals: 9,
            program: "spl-token",
            logoUrl: null,
            website: null,
            priceUsd: 73.36, // Live on-chain price (>43% away from stale CG $128.92)
            marketCapUsd: 146_000_000,
            fdvUsd: 146_000_000,
            liquidityUsd: 8_500_000,
            circulatingSupply: 2_000_000,
            totalSupply: 2_000_000,
            holders: 19_500,
            organicScore: 95,
            change24hPct: 1.42,
            volume24hUsd: 3_200_000,
            mintAuthorityRevoked: false,
            freezeAuthorityRevoked: true,
            tags: ["verified", "lst"],
          },
        ],
      ]),
      jupiterSparklines: new Map([[dsolMint, realSpark]]),
    });

    const dsol = snapshot.tokens.find((t) => t.mint === dsolMint);
    expect(dsol).toBeDefined();
    expect(dsol?.market.priceUsd).toBe(73.36);
    expect(dsol?.market.change24hPct).toBe(1.42);
    expect(dsol?.market.marketCapUsd).toBe(146_000_000);
    expect(dsol?.market.sparkline7d).toEqual(realSpark);
  });
});

describe("public SSR directory (GET /) & asset detail page (GET /token/:mint)", () => {
  it("renders GET / with Swiss-minimalist tokens.xyz layout, rotating nonce CSP, sparklines, Command+K palette, and zero inline styles/secrets", async () => {
    const env = makeEnv({ TOKENS_XYZ_API_KEY: TEST_TXYZ_KEY });
    const fixtureFetch = createMultiSourceFixtureFetch();

    const res1 = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      env,
      { fetchImpl: fixtureFetch },
    );
    const res2 = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      env,
      { fetchImpl: fixtureFetch },
    );

    expect(res1.status).toBe(200);
    expect(res1.headers.get("content-type")).toBe("text/html; charset=utf-8");

    const csp1 = res1.headers.get("content-security-policy") ?? "";
    const csp2 = res2.headers.get("content-security-policy") ?? "";
    const nonce1 = /script-src 'nonce-([^']+)'/.exec(csp1)?.[1];
    const nonce2 = /script-src 'nonce-([^']+)'/.exec(csp2)?.[1];
    expect(nonce1).toBeTruthy();
    expect(nonce2).toBeTruthy();
    expect(nonce1).not.toBe(nonce2);

    expect(csp1).not.toContain("unsafe-inline");
    expect(csp1).not.toContain("unsafe-eval");
    expect(csp1).toContain("connect-src 'self'");
    expect(csp1).toContain(`style-src 'nonce-${nonce1}'`);

    const html = await res1.text();
    expect(html).toContain(`<script nonce="${nonce1}">`);
    expect(html).toContain(`<style nonce="${nonce1}">`);

    // Strict CSP DOM hygiene: ZERO inline style="" attributes and ZERO on* event attributes
    const htmlWithoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(htmlWithoutScripts).not.toMatch(/\sstyle\s*=/i);
    expect(htmlWithoutScripts).not.toMatch(/\son[a-z]+\s*=/i);

    // Swiss-minimalist header, Registry Stats hero, ⌘K palette, 3 double-framed highlight cards, tabs, table & footer
    expect(html).toContain("Pennysia Tokens");
    expect(html).toContain("Find tokens...");
    expect(html).toContain('>Trade <span aria-hidden="true">&#8599;</span></a>');
    expect(html).not.toContain("Assets API");
    expect(html).not.toContain("<h1>Tokens on Solana</h1>");
    expect(html).toContain("Verified Tokens");
    expect(html).toContain("Tracked Liquidity");
    expect(html).not.toContain("Live Priced Assets");
    expect(html).toContain("Trusted Sources");
    expect(html).toContain('id="cmd-palette"');
    expect(html).toContain("Featured Asset");
    expect(html).toContain("Highest Volume (24H)");
    expect(html).toContain("Biggest Gainer (24H)");
    expect(html).toContain("Biggest Loser (24H)");
    expect(html).toContain('data-promo-tone="violet"');
    expect(html).toContain('data-promo-tone="blue"');
    expect(html).toContain('data-promo-tone="green"');
    expect(html).toContain('data-promo-tone="red"');
    expect(html).toContain("/fonts/Geist-Variable.woff2");
    expect(html).toContain("ETFs &amp; Stocks");
    expect(html).toContain("Perps");
    expect(html).toContain("AI &amp; DePIN");
    expect(html).not.toContain("Verified only");
    expect(html).toContain(`${getCuratedSeed().length + 3} tokens`);
    expect(html).toContain("4 sources");
    expect(html).toContain('data-sort="rank"');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('data-sort="name">Token');
    expect(html).toContain('data-sort="mcap" title="Market Cap">MCap');
    expect(html).toContain('data-sort="vol24h"');
    expect(html).toContain("<span>Vol</span>");
    expect(html).toContain('data-sort="liq"');
    expect(html).toContain("<span>Liquidity</span>");
    expect(html).toContain('data-sort="holders"');
    expect(html).toContain("<span>Holders</span>");
    expect(html).toContain(`href="/token/${SOL_MINT}"`);
    expect(html).toContain("row-spark-svg");
    expect(html).toContain("Show 50 more");
    expect(html).toContain("Managed by");
    expect(html).toContain("footer-brand-logo");
    expect(html).not.toContain("Powered by CoinGecko API");

    // Pennysia brand SVG assets served cleanly (both light & dark logos)
    const logoRes = await handleRequest(
      new Request("https://tokens.pennysia.com/brand/logo-on-light.svg"),
      env,
    );
    expect(logoRes.status).toBe(200);
    expect(logoRes.headers.get("content-type")).toBe(
      "image/svg+xml; charset=utf-8",
    );
    expect(await logoRes.text()).toContain("<title>Pennysia</title>");

    const darkLogoRes = await handleRequest(
      new Request("https://tokens.pennysia.com/brand/logo-on-dark.svg"),
      env,
    );
    expect(darkLogoRes.status).toBe(200);
    expect(darkLogoRes.headers.get("content-type")).toBe(
      "image/svg+xml; charset=utf-8",
    );
    expect(await darkLogoRes.text()).toContain("<title>Pennysia</title>");

    const favRes = await handleRequest(
      new Request("https://tokens.pennysia.com/favicon.svg"),
      env,
    );
    expect(favRes.status).toBe(200);
    expect(favRes.headers.get("content-type")).toBe(
      "image/svg+xml; charset=utf-8",
    );

    // Navbar theme toggle, mobile search button & zero per-token verified checkmark badges
    expect(res1.headers.get("vary")).toBe("Cookie");
    expect(html).toContain("data-theme-toggle");
    expect(html).toContain("mobile-search-btn");
    expect(html).toContain("/brand/logo-on-light.svg");
    expect(html).toContain("/brand/logo-on-dark.svg");
    expect(html).not.toContain("verified-icon");
    expect(html).not.toContain("v-mark");
    expect(html).not.toContain("tc-verified");
    expect(html).not.toContain("palette-v-dot");

    // Duplicate-symbol disambiguation helper + clean table rows (no mint chips on table rows)
    const { computeDuplicateSymbolSet } = await import("./ui-shared.js");
    const dups = computeDuplicateSymbolSet([
      { symbol: "SOL" },
      { symbol: "WBTC" },
      { symbol: "wbtc" },
    ]);
    expect(dups.has("WBTC")).toBe(true);
    expect(dups.has("SOL")).toBe(false);
    expect(htmlWithoutScripts).not.toContain('class="dup-mint-tag"');

    // Compact subscript zero notation for micro-prices (e.g. BONK) so mobile Price/24h never collide
    expect(formatPriceUsd(0.00000204)).toBe("$0.0₅204");
    expect(formatPriceUsd(0.003359)).toBe("$0.003359");
    expect(formatPriceUsd(59.62)).toBe("$59.62");

    // SSR cookie-driven dark mode (zero hydration flash)
    const darkRes = await handleRequest(
      new Request("https://tokens.pennysia.com/", {
        headers: { cookie: "upb_theme=dark" },
      }),
      env,
      { fetchImpl: fixtureFetch },
    );
    expect(darkRes.status).toBe(200);
    expect(await darkRes.text()).toContain('<html lang="en" data-theme="dark">');

    // Zero leaked secrets or private routes
    expect(html).not.toContain(TEST_API_KEY);
    expect(html).not.toContain(TEST_ADMIN_TOKEN);
    expect(html).not.toContain(TEST_TXYZ_KEY);
    expect(html).not.toContain("/private/v1/");
  });

  it("renders GET /token/:mint with area chart, 4-col Stats, Security gauge & attestations, sticky Trade/Inspect card, and strict CSP", async () => {
    const env = makeEnv({
      TOKENS_XYZ_API_KEY: TEST_TXYZ_KEY,
      COINGECKO_API_KEY: TEST_CG_KEY,
    });
    const fixtureFetch = createMultiSourceFixtureFetch();

    const res1 = await handleRequest(
      new Request(`https://tokens.pennysia.com/token/${SOL_MINT}`),
      env,
      { fetchImpl: fixtureFetch },
    );
    const res2 = await handleRequest(
      new Request(`https://tokens.pennysia.com/token/${SOL_MINT}`),
      env,
      { fetchImpl: fixtureFetch },
    );

    expect(res1.status).toBe(200);
    expect(res1.headers.get("content-type")).toBe("text/html; charset=utf-8");

    const csp1 = res1.headers.get("content-security-policy") ?? "";
    const csp2 = res2.headers.get("content-security-policy") ?? "";
    const nonce1 = /script-src 'nonce-([^']+)'/.exec(csp1)?.[1];
    const nonce2 = /script-src 'nonce-([^']+)'/.exec(csp2)?.[1];
    expect(nonce1).toBeTruthy();
    expect(nonce1).not.toBe(nonce2);
    expect(csp1).not.toContain("unsafe-inline");
    expect(csp1).toContain("connect-src 'self'");

    const html = await res1.text();
    const htmlWithoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(htmlWithoutScripts).not.toMatch(/\sstyle\s*=/i);
    expect(htmlWithoutScripts).not.toMatch(/\son[a-z]+\s*=/i);

    // Breadcrumbs, native SOL identity header (no $SOL, no mint copy, no SPL Token, no 9 dec)
    expect(html).toContain('<h1>SOL <span class="id-name-muted">Solana</span></h1>');
    expect(html).not.toContain("id-pill-sym");
    expect(html).not.toContain("So11...1112");
    expect(html).not.toContain("9 dec");
    expect(html).not.toContain("SPL Token");
    expect(html).not.toContain('class="aside-contract"');
    expect(html).not.toContain("Mint Address");
    expect(html).not.toContain("dex-native");
    expect(html).toContain("4 SOURCES");
    expect(html).toContain(`https://solscan.io/token/${SOL_MINT}`);
    expect(html).not.toContain('id="side-panel-trade"');
    expect(html).not.toContain('id="side-panel-inspect"');
    expect(html).toContain('id="cmd-palette"');

    // Real SVG area chart with 24H / 7D switch
    expect(html).toContain('id="detail-chart-svg"');
    expect(html).toContain('data-chart-range="24h"');
    expect(html).toContain('data-chart-range="7d"');
    expect(html).toContain('data-chart-range="1m"');
    expect(html).toContain('data-chart-range="1y"');
    expect(html).toContain("stats-group-title");
    expect(html).toContain("venue-ico-btn");
    expect(html).toContain("copy-ico-default");
    expect(html).not.toContain("Live chart history unavailable for this mint");

    // 4-column Stats section
    expect(html).toContain("$186.42");
    expect(html).toContain("▲ 5.24%");
    expect(html).toContain("$89.50B");
    expect(html).toContain("#5");
    expect(html).toContain("Circulating Supply");
    expect(html).toContain("Total Supply");

    // Security 2-card section: protocol-native checks for native SOL (no SPL mint/freeze/launchpad rows)
    expect(html).toContain("Native L1 Gas Token");
    expect(html).toContain("Solana Protocol Consensus");
    expect(html).toContain("Native L1 Gas Token (non-SPL)");
    expect(html).not.toContain("<span>Mint Authority</span>");
    expect(html).not.toContain("<span>Freeze Authority</span>");
    expect(html).not.toContain("<span>Launchpad Origin</span>");
    expect(html).not.toContain("<span>RugCheck Risk Score</span>");
    expect(html).toContain("Operator Advisory");
    expect(html).toContain("Clear");
    expect(html).toContain("Structural &amp; Trust Score");
    expect(html).toContain("98.5");
    expect(html).toContain("Established");
    expect(html).toContain("Pennysia Curated");
    expect(html).toContain("Solana Foundation (tokens.xyz)");
    expect(html).toContain("Jupiter Verified");
    expect(html).toContain("CoinGecko");
    expect(html).toContain("Solana Markets");
    expect(html).toContain("settled via Wrapped SOL");
    expect(html).toContain("SOL / USDC");
    expect(html).toContain("pool-pair-logos");
    expect(html).toContain("pool-tok-base");
    expect(html).toContain("pool-tok-quote");
    expect(html).toContain("Orca");
    expect(html).toContain("Solana Variants &amp; LSTs");
    expect(html).toContain("M18.244 2.25h3.308");
    expect(html).toContain('class="about-section"');
    for (const cls of [".stats-grid", ".markets-card", ".sec-card", ".meta-card", ".variant-card"]) {
      const m = new RegExp(`\\${cls}\\s*\\{[^}]*\\}`).exec(html);
      expect(m, cls).not.toBeNull();
      expect(m![0], cls).toContain("background: transparent;");
    }
    expect(html).toContain("About Solana");
    expect(html).toContain("high-throughput Layer 1 blockchain");
    expect(html).toContain("https://solana.com");
    expect(html).toContain("https://x.com/solana");
    expect(html).not.toContain('<div class="caution-banner"');
    expect(html).toContain("data-theme-toggle");
    expect(html).not.toContain("verified-icon");
    expect(html).not.toContain("id-verified");

    // SSR cookie-driven dark mode on /token/:mint
    const darkDetailRes = await handleRequest(
      new Request(`https://tokens.pennysia.com/token/${SOL_MINT}`, {
        headers: { cookie: "upb_theme=dark" },
      }),
      env,
      { fetchImpl: fixtureFetch },
    );
    expect(darkDetailRes.status).toBe(200);
    expect(await darkDetailRes.text()).toContain(
      '<html lang="en" data-theme="dark">',
    );

    // Zero secrets or private endpoints
    expect(html).not.toContain(TEST_API_KEY);
    expect(html).not.toContain(TEST_ADMIN_TOKEN);
    expect(html).not.toContain(TEST_TXYZ_KEY);
    expect(html).not.toContain(TEST_CG_KEY);
    expect(html).not.toContain("/private/v1/");
  });

  it("renders stablecoin Peg Status, Caution Banner for flagged/depegged tokens, and fail-closed empty chart when sparkline is null", async () => {
    const env = makeEnv({
      TOKENS_XYZ_API_KEY: TEST_TXYZ_KEY,
      COINGECKO_API_KEY: TEST_CG_KEY,
    });
    const fixtureFetch = createMultiSourceFixtureFetch();

    // 1. USDC (on peg at $0.9999) -> shows Peg Status "On peg", no caution banner
    const usdcRes = await handleRequest(
      new Request(`https://tokens.pennysia.com/token/${USDC_MINT}`),
      env,
      { fetchImpl: fixtureFetch },
    );
    expect(usdcRes.status).toBe(200);
    const usdcHtml = await usdcRes.text();
    expect(usdcHtml).toContain("Peg Status");
    expect(usdcHtml).toContain("Live depeg monitor");
    expect(usdcHtml).toContain("On peg");
    expect(usdcHtml).toContain("vs $1.00 peg");
    expect(usdcHtml).not.toContain('<div class="caution-banner"');
    // Real SPL token (USDC) keeps full mint/program/authority metadata, without $USDC or dec pills
    expect(usdcHtml).not.toContain("id-pill-sym");
    expect(usdcHtml).not.toContain("6 dec");
    expect(usdcHtml).toContain('class="aside-contract meta-card"');
    expect(usdcHtml.indexOf('class="about-section"')).toBeLessThan(
      usdcHtml.indexOf('class="aside-contract meta-card"'),
    );
    expect(usdcHtml).toContain("Canonical Solana Mint");
    expect(usdcHtml).toContain("Program ID (SPL Token)");
    expect(usdcHtml).toContain("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
    expect(usdcHtml).toContain("<span>Mint Authority</span>");
    expect(usdcHtml).toContain("<span>Freeze Authority</span>");
    expect(usdcHtml).toContain("id-mint-copy");
    expect(usdcHtml).toContain("copy-ico-default");
    expect(usdcHtml).toContain("venue-ico-btn");
    expect(usdcHtml).not.toContain('class="mint-copy"');

    // 2. TXYZ_FLAGGED_MINT (flagged advisory + stablecoin at $0.91 -> 9.00% off peg + no sparkline + unscored)
    const flaggedRes = await handleRequest(
      new Request(`https://tokens.pennysia.com/token/${TXYZ_FLAGGED_MINT}`),
      env,
      { fetchImpl: fixtureFetch },
    );
    expect(flaggedRes.status).toBe(200);
    const flaggedHtml = await flaggedRes.text();
    expect(flaggedHtml).toContain('<div class="caution-banner"');
    expect(flaggedHtml).toContain("operator advisory flag");
    expect(flaggedHtml).toContain("9.00% off $1.00 peg");
    expect(flaggedHtml).toContain("Warning");
    expect(flaggedHtml).toContain("Live chart history unavailable for this mint");
    expect(flaggedHtml).toContain("Unscored");
    expect(flaggedHtml).not.toContain('id="detail-chart-svg"');
  });

  it("returns clean 404 HTML page with strict CSP on invalid or unknown /token/:mint", async () => {
    const env = makeEnv();

    for (const badPath of [
      "/token/not-a-valid-mint",
      `/token/${LIVE_NEW_MINT}`,
      `/token/${SOL_MINT}/extra`,
    ]) {
      const res = await handleRequest(
        new Request(`https://tokens.pennysia.com${badPath}`),
        env,
      );
      expect(res.status, badPath).toBe(404);
      expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
      const csp = res.headers.get("content-security-policy") ?? "";
      expect(csp).toContain("connect-src 'none'");
      expect(csp).not.toContain("unsafe-inline");
      const html = await res.text();
      expect(html).toContain("Token Not Found");
      expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
      expect(html).toContain("Back to Tokens");
      expect(html).toContain("data-theme-toggle");
      const htmlWithoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, "");
      expect(htmlWithoutScripts).not.toMatch(/\sstyle\s*=/i);
      expect(htmlWithoutScripts).not.toMatch(/\son[a-z]+\s*=/i);
    }
  });

  it("HTML-escapes untrusted characters cleanly on both / and /token/:mint", async () => {
    const { kv } = createMemoryKv();
    const env = makeEnv({ OVERRIDES_KV: kv });

    await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: {
          authorization: `Bearer ${TEST_ADMIN_TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          mint: LIVE_NEW_MINT,
          symbol: "XSS",
          name: '<img src=x onerror="alert(1)">',
          decimals: 6,
          program: "spl-token",
          status: "verified",
          lists: ["defi"],
          notes: "</script><script>alert(1)</script>",
        }),
      }),
      env,
    );

    const dirRes = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      env,
    );
    const dirHtml = await dirRes.text();
    expect(dirHtml).not.toContain('<img src=x onerror="alert(1)">');
    expect(dirHtml).not.toContain("<script>alert(1)</script>");
    expect(dirHtml).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");

    const detailRes = await handleRequest(
      new Request(`https://tokens.pennysia.com/token/${LIVE_NEW_MINT}`),
      env,
    );
    expect(detailRes.status).toBe(200);
    const detailHtml = await detailRes.text();
    expect(detailHtml).not.toContain('<img src=x onerror="alert(1)">');
    expect(detailHtml).not.toContain("<script>alert(1)</script>");
    expect(detailHtml).toContain(
      "&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;",
    );
  });
});

describe("automated filtration framework, new Solana sources, launchpad anti-rug & /methodology", () => {
  it("fetches Sanctum LSTs, Raydium official list + blacklist, and Orca whitelisted tokens safely", async () => {
    const sanctum = await fetchSanctumLstSource({
      fetchImpl: async () =>
        Response.json({
          lsts: [
            {
              mint: LIVE_NEW_MINT,
              symbol: "testSOL",
              name: "Test Staked SOL",
              decimals: 9,
              token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
              logo_uri: "https://cdn.example.com/testsol.png",
              pool: { program: "SanctumSpl", pool: SOL_MINT },
            },
          ],
        }),
    });
    expect(sanctum.size).toBe(1);
    expect(sanctum.get(LIVE_NEW_MINT)?.poolProgram).toBe("SanctumSpl");

    const raydium = await fetchRaydiumMintListSource({
      fetchImpl: async () =>
        Response.json({
          success: true,
          data: {
            blacklist: [SCAM_MINT],
            mintList: [
              {
                address: LIVE_NEW_MINT,
                symbol: "RAYOK",
                name: "Raydium Curated Token",
                decimals: 6,
                programId: TOKEN_2022_PROGRAM_ID,
                logoURI: "https://cdn.example.com/rayok.png",
                tags: ["hasFreeze"],
              },
              {
                address: SCAM_MINT,
                symbol: "BAD",
                name: "Blacklisted Mint",
                decimals: 6,
                programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
              },
            ],
          },
        }),
    });
    expect(raydium.blacklist.has(SCAM_MINT)).toBe(true);
    expect(raydium.mints.has(SCAM_MINT)).toBe(false);
    expect(raydium.mints.get(LIVE_NEW_MINT)?.hasFreezeTag).toBe(true);

    const orca = await fetchOrcaWhitelistedSource({
      fetchImpl: async () =>
        Response.json({
          tokens: [
            {
              mint: LIVE_NEW_MINT,
              symbol: "ORCOK",
              name: "Orca Whitelisted",
              decimals: 6,
              whitelisted: true,
              poolToken: false,
              token2022: false,
              coingeckoId: "orca-whitelisted",
            },
            {
              mint: JUP_ONLY_MINT,
              symbol: "LP",
              name: "Orca LP Receipt",
              decimals: 6,
              whitelisted: true,
              poolToken: true,
            },
            {
              mint: CG_ONLY_MINT,
              symbol: "UNW",
              name: "Not Whitelisted",
              decimals: 6,
              whitelisted: false,
              poolToken: false,
            },
          ],
        }),
    });
    expect(orca.size).toBe(1);
    expect(orca.get(LIVE_NEW_MINT)?.coingeckoId).toBe("orca-whitelisted");
  });

  it("inspects Solana Token-2022 extensions on-chain and enforces 10-point zero-trust launchpad anti-rug gates", () => {
    const cleanT22 = parseOnChainMintAccount(LIVE_NEW_MINT, {
      owner: TOKEN_2022_PROGRAM_ID,
      data: {
        parsed: {
          info: {
            decimals: 6,
            isInitialized: true,
            mintAuthority: null,
            freezeAuthority: null,
            extensions: [
              { extension: "metadataPointer", state: { authority: null } },
              { extension: "tokenMetadata", state: { updateAuthority: null } },
            ],
          },
        },
      },
    });
    expect(cleanT22.criticalFlags).toEqual([]);

    const honeypotT22 = parseOnChainMintAccount(SCAM_MINT, {
      owner: TOKEN_2022_PROGRAM_ID,
      data: {
        parsed: {
          info: {
            decimals: 6,
            isInitialized: true,
            mintAuthority: null,
            freezeAuthority: null,
            extensions: [
              { extension: "permanentDelegate", state: { delegate: SOL_MINT } },
              {
                extension: "transferHook",
                state: { authority: SOL_MINT, programId: null },
              },
              {
                extension: "transferFeeConfig",
                state: {
                  transferFeeConfigAuthority: SOL_MINT,
                  newerTransferFee: { transferFeeBasisPoints: 0 },
                  olderTransferFee: { transferFeeBasisPoints: 0 },
                },
              },
            ],
          },
        },
      },
    });
    expect(honeypotT22.criticalFlags).toContain("token2022_permanent_delegate");
    expect(honeypotT22.criticalFlags).toContain(
      "token2022_transfer_hook_authority",
    );
    expect(honeypotT22.criticalFlags).toContain("token2022_mutable_transfer_fee");

    const nowMs = 1_800_000_000_000;
    const baseCandidate: RawLaunchpadCandidate = {
      mint: LIVE_NEW_MINT,
      symbol: "INSTAR",
      name: "Instar Robotics",
      decimals: 6,
      program: "token-2022",
      logoUrl: "https://cdn.example.com/instar.png",
      website: "https://instar.example.com",
      twitter: null,
      telegram: null,
      launchpad: "pump.fun",
      graduatedPool: "EpqFnqfWKbn2d3knHJAHSCi5do8t2pcYHXTHtjRXWGfw",
      createdAtMs: nowMs - 48 * 3600 * 1000,
      priceUsd: 0.001,
      change1hPct: 2.1,
      change24hPct: 12.4,
      marketCapUsd: 1_000_000,
      fdvUsd: 1_000_000,
      liquidityUsd: 90_000,
      volume24hUsd: 800_000,
      organicVolume24hUsd: 120_000,
      volume1hUsd: 40_000,
      trades1h: 200,
      traders1h: 90,
      trades24h: 4000,
      traders24h: 1500,
      holders: 4500,
      circulatingSupply: 1_000_000_000,
      totalSupply: 1_000_000_000,
      organicScore: 84,
      mintAuthorityDisabled: true,
      freezeAuthorityDisabled: true,
      topHoldersPct: 23,
      devBalancePct: 0.1,
      tags: ["token-2022"],
    };

    // Clean Token-2022 graduated mint WITH RPC verification passes
    expect(evaluateLaunchpadCandidate(baseCandidate, cleanT22, nowMs).admitted).toBe(
      true,
    );
    // Token-2022 WITHOUT RPC verification FAILS CLOSED
    expect(
      evaluateLaunchpadCandidate(baseCandidate, null, nowMs).reasons,
    ).toContain("token2022_rpc_unverified");
    // Token-2022 honeypot extensions REJECTED
    expect(
      evaluateLaunchpadCandidate(baseCandidate, honeypotT22, nowMs).admitted,
    ).toBe(false);
    // Untrusted launchpad program REJECTED
    expect(
      evaluateLaunchpadCandidate(
        { ...baseCandidate, launchpad: "evil-rug-pad" },
        cleanT22,
        nowMs,
      ).reasons,
    ).toContain("untrusted_launchpad_program");
    // Ungraduated bonding curve REJECTED
    expect(
      evaluateLaunchpadCandidate(
        { ...baseCandidate, graduatedPool: null },
        cleanT22,
        nowMs,
      ).reasons,
    ).toContain("ungraduated_bonding_curve");
    // Dev holding >5% supply REJECTED
    expect(
      evaluateLaunchpadCandidate(
        { ...baseCandidate, devBalancePct: 10.5 },
        cleanT22,
        nowMs,
      ).reasons,
    ).toContain("high_dev_balance");
    // Buy-only honeypot (zero sells) REJECTED
    expect(
      evaluateLaunchpadCandidate(
        { ...baseCandidate, sellVolume24hUsd: 0, numSells24h: 0 },
        cleanT22,
        nowMs,
      ).reasons,
    ).toContain("honeypot_no_sell_activity");
    // Serial rugger / spam deployer REJECTED
    expect(
      evaluateLaunchpadCandidate(
        { ...baseCandidate, devMints: 40, devMigrations: 1 },
        cleanT22,
        nowMs,
      ).reasons,
    ).toContain("serial_rug_deployer");

    // Transparent risk & verification parameter flags
    const flags = computeTokenRiskFlags({
      advisory: "none",
      mintAuthorityRevoked: true,
      freezeAuthorityRevoked: true,
      organicScore: 84,
      topHoldersPct: 35,
      devBalancePct: 0.1,
      liquidityUsd: 90_000,
      sellVolume24hUsd: 240_000,
      numSells24h: 1200,
      priceDivergencePct: null,
      rpcVerified: true,
      metadataMutable: false,
      graduatedPool: "EpqFnqfWKbn2d3knHJAHSCi5do8t2pcYHXTHtjRXWGfw",
      admissionSourceCount: 2,
      isCoreCurated: false,
    });
    const flagCodes = flags.map((f) => f.code);
    expect(flagCodes).toContain("rpc_verified");
    expect(flagCodes).toContain("authorities_revoked");
    expect(flagCodes).toContain("two_sided_sellable");
    expect(flagCodes).toContain("graduated_dex_pool");
    expect(flagCodes).toContain("high_top10_concentration");
  });

  it("blocks symbol impersonators & Raydium-blacklisted mints and renders GET /methodology with strict CSP", async () => {
    const fakeSolMint = LIVE_NEW_MINT;
    const blacklistedMint = SCAM_MINT;

    const snapshot = buildRegistrySnapshot({
      jupiter: new Map([
        [
          fakeSolMint,
          {
            mint: fakeSolMint,
            symbol: "SOL", // Impersonating protected canonical SOL symbol!
            name: "Fake Wrapped SOL",
            decimals: 9,
            program: "spl-token",
            logoUrl: "https://cdn.example.com/fakesol.png",
            website: null,
            priceUsd: 70,
            marketCapUsd: 10_000_000,
            fdvUsd: 10_000_000,
            liquidityUsd: 100_000,
            circulatingSupply: null,
            totalSupply: null,
            holders: 1500,
            organicScore: 70,
            change24hPct: 1,
            volume24hUsd: 50_000,
            mintAuthorityRevoked: true,
            freezeAuthorityRevoked: true,
            tags: ["verified"],
          },
        ],
        [
          blacklistedMint,
          {
            mint: blacklistedMint,
            symbol: "RUGME",
            name: "Raydium Blacklisted",
            decimals: 6,
            program: "spl-token",
            logoUrl: "https://cdn.example.com/rug.png",
            website: null,
            priceUsd: 0.5,
            marketCapUsd: 5_000_000,
            fdvUsd: 5_000_000,
            liquidityUsd: 50_000,
            circulatingSupply: null,
            totalSupply: null,
            holders: 800,
            organicScore: 50,
            change24hPct: 0,
            volume24hUsd: 20_000,
            mintAuthorityRevoked: true,
            freezeAuthorityRevoked: true,
            tags: ["verified"],
          },
        ],
      ]),
      raydium: {
        mints: new Map(),
        blacklist: new Set([blacklistedMint]),
      },
    });

    expect(snapshot.tokens.find((t) => t.mint === fakeSolMint)).toBeUndefined();
    expect(snapshot.tokens.find((t) => t.mint === blacklistedMint)).toBeUndefined();
    expect(snapshot.pipeline?.symbolImpersonationsBlocked).toBe(1);
    expect(snapshot.pipeline?.blocked).toBeGreaterThanOrEqual(1);

    // GET /methodology renders live funnel stats, sources, launchpad gates, and strict rotating nonce CSP
    const env = makeEnv({ TOKENS_XYZ_API_KEY: TEST_TXYZ_KEY });
    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/methodology"),
      env,
      { fetchImpl: createMultiSourceFixtureFetch() },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain("unsafe-inline");
    const html = await res.text();
    const htmlNoScripts = html.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(htmlNoScripts).not.toMatch(/\sstyle\s*=/i);
    expect(htmlNoScripts).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).toContain("How Pennysia verifies Solana tokens");
    expect(html).toContain("Solana launchpad safety and admission thresholds");
    expect(html).toContain("Refresh cadence and continuous auto-revocation");
    expect(html).toContain("For users and developers");
    expect(html).toContain("Pump.fun");
    expect(html).toContain("Raydium LaunchLab");
    expect(html).toContain("Meteora DBC");
    expect(html).toContain("RugCheck On-Chain Safety Engine");
    expect(html).toContain("Cloudflare Cron + D1");
  });

  it("verifies single-venue PumpSwap tokens via Solana RPC + RugCheck, blocks bundled sniper rings, and strips UI-only fields in private API", async () => {
    const { parseRugCheckSummary, evaluateRugCheckSafety } = await import(
      "./sources/rugcheck.js"
    );
    const { fetchMultiVenueDiscovery } = await import("./sources/venues.js");

    const nowMs = Date.UTC(2026, 11, 21, 12, 0, 0);
    const pumpMint = "9pxxZhzPLxn8ANm5oYd5zeMMBnW6K6uLWqHTTwGCpump";

    // 1. RugCheck risk direction: lower = safer (BONK = 7 passes; bundled sniper ring = 54 fails)
    const cleanRc = parseRugCheckSummary(pumpMint, {
      tokenProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      score: 101,
      score_normalised: 7,
      lpLockedPct: 99.4,
      risks: [{ name: "Mutable metadata", level: "warn", score: 100 }],
    });
    expect(cleanRc).not.toBeNull();
    expect(evaluateRugCheckSafety(cleanRc!).safe).toBe(true);

    const sniperRingRc = parseRugCheckSummary(pumpMint, {
      tokenProgram: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
      score: 12801,
      score_normalised: 54,
      lpLockedPct: 77.5,
      risks: [
        { name: "High holder correlation", level: "warn", value: "(18)", score: 2800 },
      ],
    });
    expect(sniperRingRc).not.toBeNull();
    expect(evaluateRugCheckSafety(sniperRingRc!).safe).toBe(false);
    expect(evaluateRugCheckSafety(sniperRingRc!).reasons).toContain(
      "rugcheck_high_risk_score",
    );

    // 2. Single-venue PumpSwap-only candidate (NO Jupiter organicScore!) passes with RPC + RugCheck + balanced DEX activity
    const singleVenueCandidate: RawLaunchpadCandidate = {
      mint: pumpMint,
      symbol: "PUMPONLY",
      name: "PumpSwap Native Token",
      decimals: 6,
      program: "spl-token",
      logoUrl: "https://cdn.example.com/pumponly.png",
      website: "https://pumponly.example.com",
      twitter: null,
      telegram: null,
      launchpad: "pump.fun",
      graduatedPool: "BPpbk1Qmjn87RJBdBNYXg2hvuR86LydBnGdcMT34ge2",
      createdAtMs: nowMs - 48 * 60 * 60 * 1000,
      priceUsd: 0.042,
      change1hPct: 2.1,
      change24hPct: 14.5,
      marketCapUsd: 4_200_000,
      fdvUsd: 4_200_000,
      liquidityUsd: 120_000,
      volume24hUsd: 450_000,
      organicVolume24hUsd: null,
      sellVolume24hUsd: null,
      numBuys24h: 420,
      numSells24h: 360,
      volume1hUsd: null,
      trades1h: null,
      traders1h: null,
      trades24h: 780,
      traders24h: null,
      holders: null,
      circulatingSupply: null,
      totalSupply: null,
      organicScore: null,
      mintAuthorityDisabled: null,
      freezeAuthorityDisabled: null,
      topHoldersPct: null,
      devBalancePct: null,
      listedVenues: ["pumpswap"],
      tags: [],
    };

    const cleanSplRpc: OnChainMintInspection = {
      mint: pumpMint,
      exists: true,
      program: "spl-token",
      decimals: 6,
      isInitialized: true,
      mintAuthority: null,
      freezeAuthority: null,
      extensions: {
        hasPermanentDelegate: false,
        hasTransferHookProgram: false,
        hasTransferHookAuthority: false,
        hasNonTransferable: false,
        hasPausable: false,
        hasDefaultFrozenState: false,
        hasMintCloseAuthority: false,
        transferFeeBps: null,
        hasTransferFeeAuthority: false,
        metadataMutable: false,
        extensionNames: [],
      },
      criticalFlags: [],
    };

    const singlePass = evaluateLaunchpadCandidate(
      singleVenueCandidate,
      cleanSplRpc,
      nowMs,
      cleanRc,
    );
    expect(singlePass.admitted).toBe(true);
    expect(singlePass.verificationPath).toBe("single-venue-rpc+rugcheck");

    // Fails closed when RugCheck is missing or shows bundled sniper ring or wash-volume anomaly
    expect(
      evaluateLaunchpadCandidate(singleVenueCandidate, cleanSplRpc, nowMs, null)
        .reasons,
    ).toContain("single_venue_rugcheck_required");
    expect(
      evaluateLaunchpadCandidate(
        singleVenueCandidate,
        cleanSplRpc,
        nowMs,
        sniperRingRc,
      ).admitted,
    ).toBe(false);
    expect(
      evaluateLaunchpadCandidate(
        { ...singleVenueCandidate, volume24hUsd: 8_000_000 }, // >50x $120K liq
        cleanSplRpc,
        nowMs,
        cleanRc,
      ).reasons,
    ).toContain("wash_volume_anomaly");

    // 3. Multi-venue discovery + unified `listedOn` + strict stripping in `toPrivateApiSnapshot`
    const venueFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("dexes/pumpswap/pools")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                attributes: {
                  address: "BPpbk1Qmjn87RJBdBNYXg2hvuR86LydBnGdcMT34ge2",
                  base_token_price_usd: "0.042",
                  reserve_in_usd: "120000",
                  volume_usd: { h24: "450000" },
                  pool_created_at: new Date(nowMs - 48 * 3600_000).toISOString(),
                  transactions: { h24: { buys: 420, sells: 360 } },
                },
                relationships: {
                  base_token: { data: { id: `solana_${pumpMint}` } },
                },
              },
            ],
            included: [
              {
                id: `solana_${pumpMint}`,
                attributes: {
                  address: pumpMint,
                  symbol: "PUMPONLY",
                  name: "PumpSwap Native Token",
                  decimals: 6,
                  image_url: "https://cdn.example.com/pumponly.png",
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const venueDisc = await fetchMultiVenueDiscovery({
      fetchImpl: venueFetch,
      nowMs,
      bypassCache: true,
    });
    expect(venueDisc.activeVenues).toContain("pumpswap");
    expect(venueDisc.byMint.get(pumpMint)?.launchpad).toBe("pump.fun");

    const snap = buildRegistrySnapshot({
      venueDiscovery: venueDisc,
      launchpads: {
        admitted: new Map([
          [
            pumpMint,
            {
              ...singleVenueCandidate,
              rpcVerified: true,
              metadataMutable: false,
              rugcheckScore: 7,
              lpLockedPct: 99.4,
              verificationPath: "single-venue-rpc+rugcheck",
            },
          ],
        ]),
        evaluatedCount: 1,
        rejectedCount: 0,
        rejectionReasons: {},
        rugcheckEvaluated: 1,
        rugcheckRejected: 0,
        singleVenuePromoted: 1,
      },
      nowMs,
    });

    const uiToken = snap.tokens.find((t) => t.mint === pumpMint);
    expect(uiToken?.status).toBe("verified");
    expect(uiToken?.listedOn).toContain("pumpswap");
    expect(uiToken?.listedOn).toContain("pump.fun");
    expect(uiToken?.risk.rugcheckScore).toBe(7);
    expect(uiToken?.risk.lpLockedPct).toBe(99.4);

    // Private API snapshot must strip all UI-only fields cleanly for UPB wire compatibility
    const privateSnap = toPrivateApiSnapshot(snap);
    const apiToken = privateSnap.tokens.find((t) => t.mint === pumpMint);
    expect(apiToken).toBeDefined();
    expect("listedOn" in (apiToken ?? {})).toBe(false);
    expect("rugcheckScore" in (apiToken?.risk ?? {})).toBe(false);
    expect("lpLockedPct" in (apiToken?.risk ?? {})).toBe(false);
    expect("verificationTier" in (apiToken?.risk ?? {})).toBe(false);

    // 4. POST /private/v1/sweep is opaque 404 without ADMIN_TOKEN and 200 with valid Bearer ADMIN_TOKEN
    const envWithAdmin = makeEnv({ ADMIN_TOKEN: TEST_ADMIN_TOKEN });
    const unauthSweep = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/sweep", {
        method: "POST",
      }),
      envWithAdmin,
      { fetchImpl: venueFetch, nowMs },
    );
    expect(unauthSweep.status).toBe(404);

    const authSweep = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/sweep", {
        method: "POST",
        headers: { authorization: `Bearer ${TEST_ADMIN_TOKEN}` },
      }),
      envWithAdmin,
      { fetchImpl: venueFetch, nowMs },
    );
    expect(authSweep.status).toBe(200);
    const sweepBody = (await authSweep.json()) as {
      ok: boolean;
      sweep: { discoveredCount: number };
    };
    expect(sweepBody.ok).toBe(true);
    expect(sweepBody.sweep.discoveredCount).toBeGreaterThanOrEqual(1);

    // 5. RugCheck-corroborated CBUCKS-class PumpSwap fast-track (medium organicScore 59.9 + 1/100 RugCheck + 99.97% LP locked)
    const cbucksCandidate: RawLaunchpadCandidate = {
      ...singleVenueCandidate,
      mint: "DtcicPCKTKeAh7TDEzTym3hXeoHAoMiBdYJhMYxZpump",
      symbol: "CBUCKS",
      name: "Cartoon Money",
      holders: 3135,
      liquidityUsd: 94_956,
      volume24hUsd: 68_000,
      organicVolume24hUsd: 15_091,
      sellVolume24hUsd: 38_371,
      numBuys24h: 388,
      numSells24h: 365,
      traders24h: 307,
      organicScore: 59.9,
      topHoldersPct: 34.0,
      devBalancePct: 0,
      mintAuthorityDisabled: true,
      freezeAuthorityDisabled: true,
    };
    const cbucksRc = parseRugCheckSummary(cbucksCandidate.mint, {
      score: 1,
      score_normalised: 1,
      lpLockedPct: 99.97,
      risks: [],
    });
    expect(
      evaluateLaunchpadCandidate(
        cbucksCandidate,
        { ...cleanSplRpc, mint: cbucksCandidate.mint },
        nowMs,
        cbucksRc,
      ).admitted,
    ).toBe(true);

    // 6. Dead-token & duplicate-symbol dead-clone pruner
    const deadCloneMint = "METADDFL6wWMWEoKTFJwcThTbUmtarRJZjRpzUvkxhr";
    const activeLeaderMint = "METAwkXcqyXKy1AtsSgJ8JiUHwGCafnZL38n3vYmeta";
    const zeroLiqShellMint = "9DRPPWWw5sH8j6y7nK9L1mN2pQ3rS4tU5vW6xY7zA8bC";
    const dedupSnap = buildRegistrySnapshot({
      jupiter: new Map([
        [
          activeLeaderMint,
          {
            mint: activeLeaderMint,
            symbol: "META",
            name: "MetaDAO",
            decimals: 6,
            program: "spl-token",
            logoUrl: "https://cdn.example.com/meta.png",
            website: null,
            priceUsd: 5.5,
            marketCapUsd: 120_000_000,
            fdvUsd: 120_000_000,
            liquidityUsd: 920_000,
            circulatingSupply: null,
            totalSupply: null,
            holders: 12_000,
            organicScore: 90,
            change24hPct: 2.1,
            volume24hUsd: 11_900_000,
            mintAuthorityRevoked: true,
            freezeAuthorityRevoked: true,
            tags: ["verified"],
          },
        ],
        [
          deadCloneMint,
          {
            mint: deadCloneMint,
            symbol: "META",
            name: "MetaDAO Legacy v1",
            decimals: 6,
            program: "spl-token",
            logoUrl: "https://cdn.example.com/meta-old.png",
            website: null,
            priceUsd: 5.0,
            marketCapUsd: 50_000_000,
            fdvUsd: 50_000_000,
            liquidityUsd: 22_000,
            circulatingSupply: null,
            totalSupply: null,
            holders: 400,
            organicScore: 5,
            change24hPct: 0,
            volume24hUsd: 78,
            mintAuthorityRevoked: true,
            freezeAuthorityRevoked: true,
            tags: ["verified"],
          },
        ],
        [
          zeroLiqShellMint,
          {
            mint: zeroLiqShellMint,
            symbol: "ULTRA",
            name: "Dead Zero Liq Shell",
            decimals: 6,
            program: "spl-token",
            logoUrl: "https://cdn.example.com/ultra.png",
            website: null,
            priceUsd: 1.0,
            marketCapUsd: 31_000_000,
            fdvUsd: 31_000_000,
            liquidityUsd: 0,
            circulatingSupply: null,
            totalSupply: null,
            holders: 1,
            organicScore: 0,
            change24hPct: 0,
            volume24hUsd: 0,
            mintAuthorityRevoked: true,
            freezeAuthorityRevoked: true,
            tags: ["verified"],
          },
        ],
      ]),
      nowMs,
    });
    expect(dedupSnap.tokens.find((t) => t.mint === activeLeaderMint)).toBeDefined();
    expect(dedupSnap.tokens.find((t) => t.mint === deadCloneMint)).toBeUndefined();
    expect(dedupSnap.tokens.find((t) => t.mint === zeroLiqShellMint)).toBeUndefined();

    // 7. Round-trip sellability probe, true on-chain origin classifier, and RFQ institutional blue-chip rescue
    const { checkRoundTripSellability } = await import("./sources/sellability.js");
    const { classifyTokenOrigin } = await import("./filtration.js");

    const passQuoteFetch: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes(`inputMint=${SOL_MINT}`)) {
        return Response.json({ outAmount: "1000000000" });
      }
      return Response.json({ outAmount: "49200000" }); // ~1.6% spread -> pass
    };
    const passProbe = await checkRoundTripSellability(pumpMint, {
      fetchImpl: passQuoteFetch,
      bypassCache: true,
    });
    expect(passProbe.sellable).toBe(true);
    expect(passProbe.roundtripLossBps).toBe(160);

    const honeypotQuoteFetch: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes(`inputMint=${SOL_MINT}`)) {
        return Response.json({ outAmount: "1000000000" });
      }
      return Response.json({ errorCode: "NO_ROUTES_FOUND", error: "No route" }, { status: 400 });
    };
    const blockedProbe = await checkRoundTripSellability(pumpMint, {
      fetchImpl: honeypotQuoteFetch,
      bypassCache: true,
    });
    expect(blockedProbe.sellable).toBe(false);
    expect(blockedProbe.reason).toBe("honeypot_sell_route_blocked");

    expect(
      classifyTokenOrigin({
        mint: SOL_MINT,
        symbol: "SOL",
        name: "Solana",
        lists: ["majors"],
        sources: ["pennysia"],
        launchpad: null,
      }).origin.category,
    ).toBe("native");
    expect(
      classifyTokenOrigin({
        mint: "KeGv7bsf7y2W8x3n9P1qR4sT5uV6wX7yZ8aB9cD2eF3g",
        symbol: "TSLAon",
        name: "Tesla (Ondo Tokenized Stock)",
        lists: ["stocks"],
        sources: ["tokens.xyz", "jupiter"],
        launchpad: null,
      }).expectedIssuerAuthority,
    ).toBe(true);

    // RFQ blue-chip rescue (e.g. Ondo TSLAon with $169 AMM liq but $1.98M real volume)
    const tslaOnMint = "KeGv7bsf7y2W8x3n9P1qR4sT5uV6wX7yZ8aB9cD2eF3g";
    const rfqSnap = buildRegistrySnapshot({
      jupiter: new Map([
        [
          tslaOnMint,
          {
            mint: tslaOnMint,
            symbol: "TSLAon",
            name: "Tesla (Ondo Tokenized Stock)",
            decimals: 8,
            program: "token-2022",
            logoUrl: "https://cdn.example.com/tslaon.png",
            website: null,
            priceUsd: 265,
            marketCapUsd: 27_000_000,
            fdvUsd: 27_000_000,
            liquidityUsd: 169,
            circulatingSupply: null,
            totalSupply: null,
            holders: 850,
            organicScore: 70,
            change24hPct: 1.5,
            volume24hUsd: 1_980_000,
            mintAuthorityRevoked: false,
            freezeAuthorityRevoked: false,
            tags: ["verified", "ondo"],
          },
        ],
      ]),
      d1TokenAudits: new Map([
        [
          tslaOnMint,
          {
            mint: tslaOnMint,
            program: "token-2022",
            decimals: 8,
            rpcVerified: true,
            mintAuthorityRevoked: false,
            freezeAuthorityRevoked: false,
            metadataMutable: true,
            criticalFlags: [],
            rugcheckScore: 10,
            lpLockedPct: 95,
            rugcheckDanger: false,
            roundtripSellable: true,
            roundtripLossBps: 45,
            auditedAt: nowMs,
          },
        ],
      ]),
      nowMs,
    });
    const tslaToken = rfqSnap.tokens.find((t) => t.mint === tslaOnMint);
    expect(tslaToken).toBeDefined();
    expect(tslaToken?.origin?.category).toBe("regulated-issuer");
    expect(tslaToken?.risk.rpcVerified).toBe(true);
    expect(tslaToken?.risk.roundtripSellable).toBe(true);
    const rfqPriv = toPrivateApiSnapshot(rfqSnap).tokens.find((t) => t.mint === tslaOnMint);
    expect("origin" in (rfqPriv ?? {})).toBe(false);
    expect("roundtripSellable" in (rfqPriv?.risk ?? {})).toBe(false);

    // 8. Paginated direct DEX crawlers (Meteora DLMM, Orca v2, Pump.fun live) + Launchpads tab + enrichmentOnly guard
    const meteoraMint = "METE111111111111111111111111111111111111111";
    const orcaMint = "orca222222222222222222222222222222222222222";
    const pumpLiveMint = "PMP333333333333333333333333333333333333pump";
    const directFetch: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes("dlmm.datapi.meteora.ag/pools")) {
        return Response.json({
          data: [
            {
              address: "PoolMet111111111111111111111111111111111111",
              is_blacklisted: false,
              tvl: 85_000,
              volume: { "24h": 140_000 },
              created_at: nowMs - 72 * 3600_000,
              launchpad: "met-dbc",
              token_x: {
                address: meteoraMint,
                symbol: "METX",
                name: "Meteora Graduated",
                decimals: 6,
                price: 0.12,
                market_cap: 12_000_000,
              },
              token_y: { address: SOL_MINT, symbol: "SOL", name: "Solana", decimals: 9 },
            },
          ],
        });
      }
      if (u.includes("api.orca.so/v2/solana/pools")) {
        return Response.json({
          data: [
            {
              address: "PoolOrc111111111111111111111111111111111111",
              hasWarning: false,
              tvlUsdc: "120000",
              stats: { "24h": { volume: "95000" } },
              tokenA: {
                address: orcaMint,
                symbol: "ORCX",
                name: "Orca Active",
                decimals: 6,
                imageUrl: "https://cdn.example.com/orcx.png",
              },
              tokenB: { address: SOL_MINT, symbol: "SOL", name: "Solana", decimals: 9 },
            },
          ],
          meta: { cursor: { next: "CURSOR_PAGE_2" } },
        });
      }
      if (u.includes("frontend-api-v3.pump.fun/coins/currently-live")) {
        return Response.json([
          {
            mint: pumpLiveMint,
            symbol: "PLIVE",
            name: "Pump Live Graduated",
            complete: true,
            is_banned: false,
            nsfw: false,
            pump_swap_pool: "PoolPmp111111111111111111111111111111111111",
            image_uri: "https://cdn.example.com/plive.png",
            canonical_pool_liquidity_usd: 42_000,
            volume_24h_usd: 90_000,
            price_usd: 0.005,
            market_cap_usd: 5_000_000,
            created_timestamp: nowMs - 48 * 3600_000,
          },
        ]);
      }
      return Response.json({ data: [] });
    };

    const deepDisc = await fetchMultiVenueDiscovery({
      fetchImpl: directFetch,
      nowMs,
      bypassCache: true,
      deep: true,
      cursors: { meteoraDlmmPage: 1, orcaPage: 1, pumpLiveOffset: 0 },
    });
    expect(deepDisc.byMint.get(meteoraMint)?.launchpad).toBe("met-dbc");
    expect(deepDisc.byMint.get(orcaMint)?.venues).toContain("orca");
    expect(deepDisc.byMint.get(pumpLiveMint)?.launchpad).toBe("pump.fun");
    expect(deepDisc.nextCursors?.meteoraDlmmPage).toBe(2);
    expect(deepDisc.nextCursors?.orcaCursor).toBe("CURSOR_PAGE_2");
    expect(deepDisc.nextCursors?.pumpLiveOffset).toBe(50);

    // enrichmentOnly guard: Orca-only mint with Jupiter search telemetry must NOT claim "jupiter" verified source
    const orcaOnlySnap = buildRegistrySnapshot({
      orca: new Map([
        [
          orcaMint,
          {
            mint: orcaMint,
            symbol: "ORCX",
            name: "Orca Active",
            decimals: 6,
            program: "spl-token",
            logoUrl: "https://cdn.example.com/orcx.png",
            coingeckoId: null,
            whitelisted: true,
          },
        ],
      ]),
      jupiter: new Map([
        [
          orcaMint,
          {
            mint: orcaMint,
            symbol: "ORCX",
            name: "Orca Active",
            decimals: 6,
            program: "spl-token",
            logoUrl: "https://cdn.example.com/orcx.png",
            website: null,
            priceUsd: 1.25,
            marketCapUsd: 2_000_000,
            fdvUsd: 2_000_000,
            liquidityUsd: 45_000,
            circulatingSupply: null,
            totalSupply: null,
            holders: 600,
            organicScore: 70,
            change24hPct: 2.0,
            volume24hUsd: 22_000,
            mintAuthorityRevoked: true,
            freezeAuthorityRevoked: true,
            tags: [],
            enrichmentOnly: true,
          },
        ],
      ]),
      nowMs,
    });
    const orcaTok = orcaOnlySnap.tokens.find((t) => t.mint === orcaMint);
    expect(orcaTok?.status).toBe("verified");
    expect(orcaTok?.sources).toContain("orca");
    expect(orcaTok?.sources).not.toContain("jupiter");

    // Launchpads tab rendered on GET /
    const homeWithLpRes = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      makeEnv(),
      { fetchImpl: createMultiSourceFixtureFetch() },
    );
    expect(await homeWithLpRes.text()).toContain('data-tab="launchpads"');
  });

  it("ingests Backpack Exchange (.US equities + crypto), Sunrise Wormhole/LayerZero gateway assets, and network-wide GeckoTerminal pools", async () => {
    const { fetchBackpackSolanaSource } = await import("./sources/backpack.js");
    const { parseSunriseListedAssetsMarkdown } = await import("./sources/sunrise.js");
    const { fetchMultiVenueDiscovery } = await import("./sources/venues.js");

    const nowMs = Date.UTC(2026, 11, 21, 6, 0, 0);
    const nvdaBpMint = "NVDAVuiB7hwd3m5Wa1JuHNovPaPG6BH1QNztbKFxNjv";
    const monSunriseMint = "CrAr4RRJMBVwRsZtT62pEhfA9H5utymC2mVx8e7FreP2";
    const taoSunriseMint = "taoC6xyv2v8tDLcev4uaGUgV4vdQsWJrGft2kcBRrBY";
    const spcxSunriseMint = "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb";

    // 1. Backpack parser keeps only valid Solana mints (ignores Bitcoin/Ethereum)
    const bpFetch: typeof fetch = async () =>
      Response.json([
        {
          symbol: "BTC",
          displayName: "Bitcoin",
          coingeckoId: "bitcoin",
          tokens: [
            { blockchain: "Bitcoin", contractAddress: "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh", nativeDecimals: 8, depositEnabled: true, withdrawEnabled: true },
          ],
        },
        {
          symbol: "NVDA.US",
          displayName: "NVIDIA Corporation",
          coingeckoId: null,
          tokens: [
            { blockchain: "Solana", contractAddress: nvdaBpMint, nativeDecimals: 6, depositEnabled: true, withdrawEnabled: true },
          ],
        },
      ]);
    const bpMap = await fetchBackpackSolanaSource({ fetchImpl: bpFetch, nowMs, bypassCache: true });
    expect(bpMap.size).toBe(1);
    expect(bpMap.get(nvdaBpMint)?.isTokenizedEquity).toBe(true);
    expect(bpMap.get(nvdaBpMint)?.symbol).toBe("NVDA.US");

    // 2. Sunrise listed-assets markdown parser extracts originChain & bridgeRoute
    const md = [
      "| Token | Origin chain | Bridge route | CA | Mint authority | Update authority | Listing date (UTC) |",
      "| - | - | - | - | - | - | - |",
      `| MON | Monad | Wormhole NTT | \`${monSunriseMint}\` | GJF9 | 4iUt | 2025-11-24 |`,
      `| TAO | Bittensor EVM | LayerZero | \`${taoSunriseMint}\` | 8vJK | 3VaY | 2026-05-05 |`,
      `| SPCX | Solana | — | \`${spcxSunriseMint}\` | HK6j | 2cVY | 2026-06-12 |`,
    ].join("\n");
    const sunMap = parseSunriseListedAssetsMarkdown(md);
    expect(sunMap.size).toBe(3);
    expect(sunMap.get(monSunriseMint)?.originChain).toBe("Monad");
    expect(sunMap.get(monSunriseMint)?.bridgeRoute).toBe("Wormhole NTT");
    expect(sunMap.get(taoSunriseMint)?.bridgeRoute).toBe("LayerZero");
    expect(sunMap.get(spcxSunriseMint)?.isTokenizedEquity).toBe(true);

    // 3. Snapshot classifies Backpack .US equity as Regulated Issuer + ["stocks", "rwas"]
    //    and Sunrise MON as Bridged Asset / Bridge Custodian, stripping UI-only fields in private API
    const snap = buildRegistrySnapshot({
      backpack: bpMap,
      sunrise: sunMap,
      jupiter: new Map([
        [
          nvdaBpMint,
          {
            mint: nvdaBpMint,
            symbol: "NVDA",
            name: "NVIDIA Corporation",
            decimals: 6,
            program: "token-2022",
            logoUrl: "https://cdn.example.com/nvda.png",
            website: null,
            priceUsd: 143.5,
            marketCapUsd: 50_000_000,
            fdvUsd: 50_000_000,
            liquidityUsd: 1_270_000,
            circulatingSupply: null,
            totalSupply: null,
            holders: 21_439,
            organicScore: 80,
            change24hPct: 1.2,
            volume24hUsd: 813_000,
            mintAuthorityRevoked: false,
            freezeAuthorityRevoked: false,
            tags: [],
            enrichmentOnly: true,
          },
        ],
        [
          monSunriseMint,
          {
            mint: monSunriseMint,
            symbol: "MON",
            name: "Monad",
            decimals: 9,
            program: "spl-token",
            logoUrl: "https://cdn.example.com/mon.png",
            website: null,
            priceUsd: 0.45,
            marketCapUsd: 400_000_000,
            fdvUsd: 400_000_000,
            liquidityUsd: 2_500_000,
            circulatingSupply: null,
            totalSupply: null,
            holders: 35_000,
            organicScore: 90,
            change24hPct: 4.5,
            volume24hUsd: 9_000_000,
            mintAuthorityRevoked: false,
            freezeAuthorityRevoked: true,
            tags: ["verified"],
          },
        ],
      ]),
      nowMs,
    });

    const nvdaTok = snap.tokens.find((t) => t.mint === nvdaBpMint);
    expect(nvdaTok?.status).toBe("verified");
    expect(nvdaTok?.lists).toContain("stocks");
    expect(nvdaTok?.lists).toContain("rwas");
    expect(nvdaTok?.sources).toContain("backpack");
    expect(nvdaTok?.sources).not.toContain("jupiter");
    expect(nvdaTok?.origin?.label).toBe("Backpack Securities");
    expect(nvdaTok?.risk.authorityContext).toBe("Regulated Issuer");
    expect(nvdaTok?.risk.flags?.some((f) => f.label === "Issuer Freeze Authority" && f.severity === "warn")).toBe(true);

    const monTok = snap.tokens.find((t) => t.mint === monSunriseMint);
    expect(monTok?.sources).toContain("sunrise");
    expect(monTok?.origin?.category).toBe("bridged-asset");
    expect(monTok?.origin?.label).toBe("Sunrise / Wormhole NTT (Monad)");
    expect(monTok?.risk.authorityContext).toBe("Bridge Custodian");

    // Private API strips UI-only origin & authorityContext fields
    const privNvda = toPrivateApiSnapshot(snap).tokens.find((t) => t.mint === nvdaBpMint);
    expect(privNvda).toBeDefined();
    expect("origin" in (privNvda ?? {})).toBe(false);
    expect("authorityContext" in (privNvda?.risk ?? {})).toBe(false);

    // 4. Jupiter verified source counter excludes enrichmentOnly records
    expect(snap.pipeline?.sourceCounts.jupiter).toBe(1);
    expect(snap.pipeline?.sourceCounts.backpack).toBe(1);
    expect(snap.pipeline?.sourceCounts.sunrise).toBe(3);

    // 5. Network-wide GeckoTerminal deep crawl rotates gtSolanaPage cursor
    const gtMint = "GTDX111111111111111111111111111111111111111";
    const gtUrls: string[] = [];
    const gtFetch: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      gtUrls.push(u);
      if (u.includes("networks/solana/pools?include=base_token")) {
        return Response.json({
          data: [
            {
              attributes: {
                address: "PoolGt1111111111111111111111111111111111111",
                base_token_price_usd: "1.05",
                reserve_in_usd: "90000",
                volume_usd: { h24: "200000" },
              },
              relationships: {
                base_token: { data: { id: `solana_${gtMint}` } },
                dex: { data: { id: "phoenix" } },
              },
            },
          ],
          included: [
            {
              id: `solana_${gtMint}`,
              attributes: {
                address: gtMint,
                symbol: "GTDX",
                name: "GeckoTerminal 40-DEX Token",
                decimals: 6,
              },
            },
          ],
        });
      }
      return Response.json({ data: [] });
    };
    const gtDisc = await fetchMultiVenueDiscovery({
      fetchImpl: gtFetch,
      nowMs,
      bypassCache: true,
      deep: true,
      cursors: { gtSolanaPage: 3 },
    });
    expect(gtUrls.some((u) => u.includes("networks/solana/pools?include=base_token&sort=h24_volume_usd_desc&page=3"))).toBe(true);
    expect(gtUrls.some((u) => u.includes("networks/solana/trending_pools?include=base_token&page=1"))).toBe(true);
    expect(gtDisc.byMint.get(gtMint)?.venues).toContain("phoenix");
    expect(gtDisc.nextCursors?.gtSolanaPage).toBe(4);
  });

  it("classifies structured issuers, applies 3-way price consensus, surfaces D1 sparklines & RPC holders, and renders issuer/source filters with strict CSP", async () => {
    const { classifyTokenOrigin } = await import("./filtration.js");
    const { fetchExactSmallHolderCount } = await import("./sources/solana-rpc.js");
    const { renderShowcaseHtml } = await import("./showcase.js");
    const { renderTokenDetailHtml } = await import("./token-detail.js");

    const nowMs = Date.UTC(2026, 11, 21, 12, 0, 0);
    const buidlMint = "BU1DL11111111111111111111111111111111111111";
    const usycMint = "USYC111111111111111111111111111111111111111";
    const usdyMint = "USDY111111111111111111111111111111111111111";
    const nvdaxMint = "NVDAx11111111111111111111111111111111111111";
    const nvdaBpMint = "NVDAB11111111111111111111111111111111111111";
    const ustbMint = "USTB111111111111111111111111111111111111111";
    const jaaaMint = "JAAA111111111111111111111111111111111111111";
    const monMint = "CrAr4RRJMBVwRsZtT62pEhfA9H5utymC2mVx8e7FreP2";
    const cbbtcMint = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
    const consensusMint = "CNS1111111111111111111111111111111111111111";

    // 1. Structured issuer classification
    expect(
      classifyTokenOrigin({
        mint: buidlMint,
        symbol: "BUIDL",
        name: "BlackRock USD Institutional Digital Liquidity Fund",
        lists: ["rwas"],
        sources: ["jupiter"],
        launchpad: null,
      }),
    ).toMatchObject({
      issuer: { id: "blackrock", name: "BlackRock", kind: "issuer" },
      isMintRedeemRwa: true,
    });

    expect(
      classifyTokenOrigin({
        mint: usycMint,
        symbol: "USYC",
        name: "US Yield Coin",
        lists: ["rwas"],
        sources: ["jupiter"],
        launchpad: null,
      }),
    ).toMatchObject({
      issuer: { id: "circle", name: "Circle", kind: "issuer" },
      isMintRedeemRwa: true,
    });

    expect(
      classifyTokenOrigin({
        mint: usdyMint,
        symbol: "USDY",
        name: "Ondo US Dollar Yield",
        lists: ["rwas"],
        sources: ["jupiter"],
        launchpad: null,
      }).issuer,
    ).toEqual({ id: "ondo", name: "Ondo", kind: "issuer" });

    expect(
      classifyTokenOrigin({
        mint: nvdaxMint,
        symbol: "NVDAx",
        name: "NVIDIA xStock",
        lists: ["stocks", "rwas"],
        sources: ["jupiter"],
        launchpad: null,
      }).issuer,
    ).toEqual({ id: "backed-xstocks", name: "Backed / xStocks", kind: "issuer" });

    expect(
      classifyTokenOrigin({
        mint: nvdaBpMint,
        symbol: "NVDA.US",
        name: "NVIDIA",
        lists: ["stocks", "rwas"],
        sources: ["backpack"],
        launchpad: null,
        isBackpackEquity: true,
      }).issuer,
    ).toEqual({ id: "backpack-securities", name: "Backpack Securities", kind: "issuer" });

    expect(
      classifyTokenOrigin({
        mint: ustbMint,
        symbol: "USTB",
        name: "Superstate Short Duration US Government Securities",
        lists: ["rwas"],
        sources: ["jupiter"],
        launchpad: null,
      }),
    ).toMatchObject({
      issuer: { id: "superstate", name: "Superstate", kind: "issuer" },
      isMintRedeemRwa: true,
    });

    expect(
      classifyTokenOrigin({
        mint: jaaaMint,
        symbol: "JAAA",
        name: "Janus Henderson Anemoy AAA CLO Fund",
        lists: ["rwas"],
        sources: ["jupiter"],
        launchpad: null,
      }),
    ).toMatchObject({
      issuer: { id: "centrifuge", name: "Centrifuge", kind: "issuer" },
      isMintRedeemRwa: true,
    });

    expect(
      classifyTokenOrigin({
        mint: monMint,
        symbol: "MON",
        name: "Monad",
        lists: [],
        sources: ["sunrise"],
        launchpad: null,
        sunriseOriginChain: "Monad",
        sunriseBridgeRoute: "Wormhole NTT",
      }).issuer,
    ).toEqual({ id: "sunrise", name: "Sunrise", kind: "bridge" });

    expect(
      classifyTokenOrigin({
        mint: cbbtcMint,
        symbol: "cbBTC",
        name: "Coinbase Wrapped BTC",
        lists: ["majors"],
        sources: ["jupiter"],
        launchpad: null,
      }).issuer,
    ).toEqual({ id: "coinbase", name: "Coinbase", kind: "bridge" });

    // 2. Exact small holder count helper fails closed at >= 20 accounts
    const smallCount = await fetchExactSmallHolderCount(buidlMint, {
      fetchImpl: async () =>
        Response.json({
          jsonrpc: "2.0",
          result: {
            value: [
              { amount: "1000000" },
              { amount: "500000" },
              { amount: "0" },
            ],
          },
        }),
    });
    expect(smallCount).toBe(2);

    const truncatedCount = await fetchExactSmallHolderCount(usdyMint, {
      fetchImpl: async () =>
        Response.json({
          jsonrpc: "2.0",
          result: {
            value: Array.from({ length: 20 }, () => ({ amount: "1000" })),
          },
        }),
    });
    expect(truncatedCount).toBeNull();

    // 3. 3-way price consensus + D1 sparklines + D1 RPC holder backfill + private API stripping
    const d1Spark = [1.0, 1.01, 1.02, 1.03, 1.02, 1.04];
    const snap = buildRegistrySnapshot({
      seed: [],
      nowMs,
      tokensXyz: new Map([
        [
          consensusMint,
          {
            mint: consensusMint,
            symbol: "CNS",
            name: "Consensus Token",
            decimals: 6,
            program: "spl-token",
            lists: ["defi"],
            advisory: "none",
            logoUrl: "https://example.com/cns.png",
            coingeckoId: "consensus-token",
            website: null,
            priceUsd: 10.0,
            change1hPct: null,
            change24hPct: 1.5,
            marketCapUsd: 1_000_000,
            fdvUsd: 1_000_000,
            volume1hUsd: null,
            volume24hUsd: 50_000,
            liquidityUsd: 80_000,
            trades1h: null,
            traders1h: null,
            trades24h: null,
            traders24h: null,
            holders: 500,
            circulatingSupply: 100_000,
            totalSupply: 100_000,
          },
        ],
      ]),
      jupiter: new Map([
        [
          consensusMint,
          {
            mint: consensusMint,
            symbol: "CNS",
            name: "Consensus Token",
            decimals: 6,
            program: "spl-token",
            logoUrl: "https://example.com/cns.png",
            website: null,
            priceUsd: 10.1,
            marketCapUsd: 1_010_000,
            fdvUsd: 1_010_000,
            liquidityUsd: 100_000,
            circulatingSupply: 100_000,
            totalSupply: 100_000,
            holders: 600,
            organicScore: 80,
            change24hPct: 2.0,
            volume24hUsd: 80_000,
            mintAuthorityRevoked: true,
            freezeAuthorityRevoked: true,
            tags: ["verified"],
          },
        ],
        [
          buidlMint,
          {
            mint: buidlMint,
            symbol: "BUIDL",
            name: "BlackRock USD Institutional Digital Liquidity Fund",
            decimals: 6,
            program: "spl-token",
            logoUrl: "https://example.com/buidl.png",
            website: null,
            priceUsd: 1.0,
            marketCapUsd: 2_000_000_000,
            fdvUsd: 2_000_000_000,
            liquidityUsd: null,
            circulatingSupply: 2_000_000_000,
            totalSupply: 2_000_000_000,
            holders: null,
            organicScore: null,
            change24hPct: 0.0,
            volume24hUsd: 100_000,
            mintAuthorityRevoked: false,
            freezeAuthorityRevoked: false,
            tags: ["verified", "rwa"],
          },
        ],
      ]),
      coingecko: {
        byMint: new Map([
          [
            consensusMint,
            {
              coingeckoId: "consensus-token",
              mint: consensusMint,
              symbol: "CNS",
              name: "Consensus Token",
              logoUrl: "https://example.com/cns.png",
              priceUsd: 15.0, // >20% outlier vs median 10.1
              change1hPct: null,
              change24hPct: 50.0,
              change7dPct: 55.0,
              marketCapUsd: 1_500_000,
              fdvUsd: 1_500_000,
              marketCapRank: null,
              volume24hUsd: 90_000,
              circulatingSupply: 100_000,
              totalSupply: 100_000,
              maxSupply: null,
              sparkline7d: d1Spark,
            },
          ],
        ]),
        byId: new Map(),
      },
      d1OnChainSparklines: new Map([[buidlMint, d1Spark]]),
      d1TokenAudits: new Map([
        [
          buidlMint,
          {
            mint: buidlMint,
            program: "spl-token",
            decimals: 6,
            rpcVerified: true,
            mintAuthorityRevoked: false,
            freezeAuthorityRevoked: false,
            metadataMutable: false,
            criticalFlags: [],
            rugcheckScore: null,
            lpLockedPct: null,
            rugcheckDanger: false,
            roundtripSellable: null,
            roundtripLossBps: null,
            holdersCount: 11,
            auditedAt: nowMs,
          },
        ],
      ]),
    });

    const cnsTok = snap.tokens.find((t) => t.mint === consensusMint);
    expect(cnsTok?.market.priceUsd).toBe(10.1);
    expect(cnsTok?.market.provenance?.price).toBe("consensus");

    const buidlTok = snap.tokens.find((t) => t.mint === buidlMint);
    expect(buidlTok?.market.sparkline7d).toEqual(d1Spark);
    expect(buidlTok?.market.holders).toBe(11);
    expect(buidlTok?.market.provenance?.holders).toBe("solana-rpc");
    expect(buidlTok?.settlementMode).toBe("mint-redeem");
    expect(buidlTok?.issuer).toEqual({ id: "blackrock", name: "BlackRock", kind: "issuer" });

    // Private API strips issuer, settlementMode, and market.provenance
    const priv = toPrivateApiSnapshot(snap);
    const privBuidl = priv.tokens.find((t) => t.mint === buidlMint);
    expect(privBuidl).toBeDefined();
    expect("issuer" in (privBuidl ?? {})).toBe(false);
    expect("settlementMode" in (privBuidl ?? {})).toBe(false);
    expect("provenance" in (privBuidl?.market ?? {})).toBe(false);

    // 4. Showcase UI: Filter sidebar, mobile drawer trigger, Market/Settlement/Source/Issuer filters, Mint/Redeem pill, strict CSP
    const showcaseHtml = renderShowcaseHtml({
      tokens: snap.tokens,
      sourcesActive: snap.sourcesActive,
      updatedAt: nowMs,
      nonce: "test-nonce-1",
    });
    const showcaseNoScript = showcaseHtml.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(showcaseHtml).toContain('id="filter-sidebar"');
    expect(showcaseHtml).toContain('id="filter-drawer-btn"');
    expect(showcaseHtml).toContain('id="filter-reset-btn"');
    expect(showcaseHtml).toContain('id="active-filter-chips"');
    expect(showcaseHtml).toContain('id="source-filter"');
    expect(showcaseHtml).toContain('id="provider-row"');
    expect(showcaseHtml).toContain('data-hours="weekdays"');
    expect(showcaseHtml).toContain('data-settlement="mint-redeem"');
    expect(showcaseHtml).toContain('id="cat-pill-dyn"');
    expect(showcaseHtml).toContain('id="cat-tab-pill"');
    expect(showcaseHtml).toContain('id="cat-tabs-shell"');
    expect(showcaseHtml).toContain("cat-scroll-fade-prev");
    expect(showcaseHtml).toContain("cat-scroll-fade-next");
    expect(showcaseHtml).toContain('id="cat-scroll-prev"');
    expect(showcaseHtml).toContain('id="cat-scroll-next"');
    expect(showcaseHtml).toContain('aria-label="Scroll categories left"');
    expect(showcaseHtml).toContain('aria-label="Scroll categories right"');
    expect(showcaseHtml).toContain('id="directory-layout"');
    expect(showcaseHtml).toContain("1500ms cubic-bezier(0.37, 0.65, 0.25, 1)");
    expect(showcaseHtml).toContain("dir-sidebar-inner");
    expect(showcaseHtml).toContain("data-collapsible");
    expect(showcaseHtml).toContain("side-group-trigger");
    expect(showcaseHtml).toContain("side-group-body");
    expect(showcaseHtml).toContain("side-seg-thumb");
    expect(showcaseHtml).toContain('data-seg="hours"');
    expect(showcaseHtml).toContain('data-seg="settlement"');
    expect(showcaseHtml).toContain("is-sidebar-visible");
    expect(showcaseHtml).toContain("syncDesktopSidebarVisibility");
    expect(showcaseHtml).toContain(
      '<a class="header-cta" href="https://pennysia.com" target="_blank" rel="noopener noreferrer">Trade <span aria-hidden="true">&#8599;</span></a>',
    );
    const footerMatch = /<nav class="footer-links"[\s\S]*?<\/nav>/.exec(showcaseHtml);
    expect(footerMatch).not.toBeNull();
    const footerHtml = footerMatch![0];
    expect(footerHtml).toContain('href="https://pennysia.com"');
    expect(footerHtml).toContain(">Website ");
    expect(footerHtml).not.toContain("Prime Broker");
    expect(footerHtml).not.toContain("How It Works");
    expect(footerHtml).not.toContain("/methodology");
    expect(showcaseHtml).toContain('<a class="header-nav-link" href="/methodology">How It Works</a>');
    expect(showcaseHtml).toContain(
      '<a class="header-nav-link" href="https://github.com/Pennysia/unified-token-list" target="_blank" rel="noopener noreferrer">GitHub <span class="nav-ext-arrow" aria-hidden="true">&#8599;</span></a>',
    );
    expect(showcaseHtml).toContain("filter-ico-wrap");
    expect(showcaseHtml).toContain("social-banner.jpg");
    expect(showcaseHtml).toContain('property="og:image:width" content="1200"');
    expect(showcaseHtml).toContain('property="og:image:height" content="630"');
    expect(showcaseHtml).toContain('name="twitter:card" content="summary_large_image"');
    expect(showcaseHtml).toContain('name="twitter:site" content="@pennysialabs"');
    expect(showcaseHtml).toContain('rel="canonical"');
    expect(showcaseHtml).toContain('type="application/ld+json"');
    expect(showcaseHtml).toContain('href="/favicon.ico"');
    expect(showcaseHtml).toContain('href="/favicon.svg"');
    expect(showcaseHtml).toContain('href="/favicon-32x32.png"');
    expect(showcaseHtml).toContain('href="/favicon-192x192.png"');
    expect(showcaseHtml).toContain('href="/apple-touch-icon.png"');
    expect(showcaseHtml).toContain('href="/manifest.json"');
    expect(showcaseHtml).toContain("issuerLogos");
    expect(showcaseHtml).toContain("background: transparent;");
    expect(showcaseHtml).toContain("Mint/Redeem");
    expect(showcaseHtml).toContain('id="header-search-input"');
    expect(showcaseHtml).toContain('id="cmd-palette"');
    expect(showcaseHtml).toContain("sp-browse-split");
    expect(showcaseHtml).toContain('id="sp-cat-rail"');
    expect(showcaseHtml).toContain("sp-mkt-head");
    expect(showcaseHtml).toContain('id="sp-cards"');
    expect(showcaseHtml).toContain("sp-keys");
    expect(showcaseHtml).toContain("max-width: 1400px;");
    expect(showcaseNoScript).not.toMatch(/\sstyle\s*=/i);
    expect(showcaseNoScript).not.toMatch(/\son[a-z]+\s*=/i);

    // 5. Token detail UI: clickable Issuer link, clickable Source pill, via provenance tags
    const detailHtml = renderTokenDetailHtml({
      token: buidlTok!,
      updatedAt: nowMs,
      nonce: "test-nonce-2",
    });
    const detailNoScript = detailHtml.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(detailHtml).toContain('href="/?issuer=blackrock"');
    expect(detailHtml).toContain('href="/?source=jupiter"');
    expect(detailHtml).toContain("social-banner.jpg");
    expect(detailHtml).toContain('name="twitter:card" content="summary_large_image"');
    expect(detailHtml).toContain('id="header-search-input"');
    expect(detailHtml).toContain('id="cmd-palette"');
    expect(detailHtml).toContain("sp-browse-split");
    expect(detailHtml).toContain('id="sp-cat-rail"');
    expect(detailHtml).toContain("sp-mkt-head");
    expect(detailHtml).toContain('id="sp-cards"');
    expect(detailHtml).toContain("sp-keys");
    expect(detailHtml).toContain('"@type":"FinancialProduct"');
    expect(detailHtml).toContain("via Solana RPC");
    expect(detailHtml).toContain("Mint/Redeem");
    expect(detailNoScript).not.toMatch(/\sstyle\s*=/i);
    expect(detailNoScript).not.toMatch(/\son[a-z]+\s*=/i);
  });

  it("renders updated /methodology, hides null Stats/Security rows, enriches missing detail metrics on-demand, and shows only true asset variants", async () => {
    const { renderMethodologyHtml } = await import("./methodology.js");
    const { renderTokenDetailHtml } = await import("./token-detail.js");

    const nowMs = Date.UTC(2026, 11, 21, 12, 0, 0);
    const makeTok = (overrides: Record<string, unknown>) => ({
      mint: "11111111111111111111111111111112",
      symbol: "TKN",
      name: "Token",
      decimals: 6,
      program: "spl-token" as const,
      status: "verified" as const,
      lists: [] as string[],
      sources: ["jupiter"],
      logoUrl: null,
      coingeckoId: null,
      website: null,
      notes: null,
      advisory: "none" as const,
      risk: {
        mintAuthorityRevoked: true,
        freezeAuthorityRevoked: true,
        organicScore: 80,
        topHoldersPct: null,
        devBalancePct: null,
        roundtripSellable: null,
        roundtripLossBps: null,
      },
      market: {
        priceUsd: 1.0,
        change1hPct: null,
        change24hPct: null,
        change7dPct: null,
        marketCapUsd: null,
        fdvUsd: null,
        marketCapRank: null,
        volume24hUsd: null,
        circulatingSupply: null,
        totalSupply: null,
        maxSupply: null,
        liquidityUsd: null,
        holders: null,
        sparkline7d: null,
      },
      ...overrides,
    });

    // 1. /methodology reflects dynamic source count, Backpack/Sunrise, 3-source consensus, Issuer callout, Mint/Redeem, split CG vs Datapi
    const snap = buildRegistrySnapshot({ seed: [], nowMs });
    const methSnapshot = {
      ...snap,
      sourcesActive: ["pennysia", "tokens.xyz", "jupiter", "backpack", "sunrise", "coingecko"],
    };
    const methTokens = [
      makeTok({
        mint: USDC_MINT,
        symbol: "USDC",
        name: "USD Coin",
        lists: ["stablecoins"],
        logoUrl: "https://cdn.example.com/usdc.png",
        issuer: { id: "circle", name: "Circle", category: "regulated-issuer" },
      }),
      makeTok({
        mint: "11111111111111111111111111111113",
        symbol: "BUIDL",
        name: "BlackRock USD",
        lists: ["rwas"],
        logoUrl: "https://cdn.example.com/buidl.png",
        issuer: { id: "blackrock", name: "BlackRock", category: "rwa-issuer" },
      }),
    ];
    const methHtml = renderMethodologyHtml({
      snapshot: methSnapshot,
      publicTokens: methTokens as unknown as Parameters<typeof renderMethodologyHtml>[0]["publicTokens"],
      nonce: "meth-nonce-1",
    });
    const methNoScript = methHtml.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(methHtml).toContain("6 Solana Sources");
    expect(methHtml).toContain("3-source price consensus");
    expect(methHtml).toContain("Structured asset issuer vs. data source categorization");
    expect(methHtml).toContain("left filter sidebar");
    expect(methHtml).toContain("Mint/Redeem");
    expect(methHtml).toContain("Jupiter Datapi (On-Chain Charts)");
    expect(methHtml).toContain("onchain_sparklines");
    expect(methHtml).toContain("brand-ico-wrap");
    expect(methHtml).toContain("/favicon.svg");
    expect(methHtml).toContain("doc-issuer-pill");
    expect(methHtml).toContain('href="/?source=jupiter"');
    expect(methHtml).toContain('href="/?issuer=blackrock"');
    expect(methHtml).toContain('href="/?issuer=circle"');
    expect(methHtml).toContain("https://cdn.example.com/buidl.png");
    expect(methHtml).toContain("#059669"); // local RugCheck shield SVG
    expect(methHtml).toContain("#8DC63F"); // local CoinGecko vector SVG
    expect(methHtml).toContain('id="header-search-input"');
    expect(methHtml).toContain('id="cmd-palette"');
    expect(methHtml).toContain("sp-browse-split");
    expect(methHtml).toContain('id="sp-cat-rail"');
    expect(methHtml).toContain("sp-mkt-head");
    expect(methHtml).toContain('id="sp-cards"');
    expect(methHtml).toContain("sp-keys");
    expect(methHtml).toContain('id="open-source"');
    expect(methHtml).toContain("https://github.com/Pennysia/unified-token-list");
    expect(methHtml).toContain("wrangler d1 create");
    expect(methHtml).toContain("data-filter-avatar");
    expect(methHtml).toContain("social-banner.jpg");
    expect(methHtml).toContain('name="twitter:card" content="summary_large_image"');
    expect(methHtml).toContain('rel="canonical"');
    expect(methHtml).toContain('"@type":"TechArticle"');
    expect(methHtml).toContain('href="/favicon.ico"');
    expect(methHtml).toContain('href="/manifest.json"');
    expect(methNoScript).not.toMatch(/\sstyle\s*=/i);
    expect(methNoScript).not.toMatch(/\son[a-z]+\s*=/i);

    // 2. True variants only (EURC -> EURCV only; USDC -> USDT only, excluding BUIDL/USYC; NVDA.US -> NVDAx only; SPCX/MON/CATE -> hidden)
    const eurc = makeTok({
      mint: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
      symbol: "EURC",
      name: "Euro Coin",
      lists: ["stablecoins"],
    });
    const eurcv = makeTok({
      mint: "DghpMkatB2v5M7aQ4uR8p9V3x2K1n6L5m4C3b2A1z9Y8",
      symbol: "EURCV",
      name: "EUR CoinVertible",
      lists: ["stablecoins"],
      sources: ["tokens.xyz", "backpack", "sunrise"],
    });
    const usdc = makeTok({
      mint: USDC_MINT,
      symbol: "USDC",
      name: "USD Coin",
      lists: ["stablecoins"],
    });
    const usdt = makeTok({
      mint: USDT_MINT,
      symbol: "USDT",
      name: "Tether USD",
      lists: ["stablecoins"],
    });
    const usyc = makeTok({
      mint: "USYC111111111111111111111111111111111111111",
      symbol: "USYC",
      name: "US Yield Coin",
      lists: ["stablecoins", "rwas"],
      settlementMode: "mint-redeem" as const,
    });
    const buidl = makeTok({
      mint: "BU1DL11111111111111111111111111111111111111",
      symbol: "BUIDL",
      name: "BlackRock USD Institutional Digital Liquidity Fund",
      lists: ["stablecoins", "rwas"],
      settlementMode: "mint-redeem" as const,
    });
    const nvdaBp = makeTok({
      mint: "NVDAB11111111111111111111111111111111111111",
      symbol: "NVDA.US",
      name: "NVIDIA",
      lists: ["stocks", "rwas"],
      sources: ["backpack"],
    });
    const nvdax = makeTok({
      mint: "NVDAx11111111111111111111111111111111111111",
      symbol: "NVDAx",
      name: "NVIDIA xStock",
      lists: ["stocks", "rwas"],
    });
    const aaplx = makeTok({
      mint: "AAPLx11111111111111111111111111111111111111",
      symbol: "AAPLx",
      name: "Apple xStock",
      lists: ["stocks", "rwas"],
    });
    const spcx = makeTok({
      mint: "SPCX111111111111111111111111111111111111111",
      symbol: "SPCX",
      name: "SpaceX Pre-IPO",
      lists: ["stocks", "rwas"],
    });
    const mon = makeTok({
      mint: "CrAr4RRJMBVwRsZtT62pEhfA9H5utymC2mVx8e7FreP2",
      symbol: "MON",
      name: "Monad",
      lists: ["majors"],
    });
    const cate = makeTok({
      mint: "CATE111111111111111111111111111111111111111",
      symbol: "CATE",
      name: "Catecoin",
      lists: ["memes"],
    });

    const catalog = [eurc, eurcv, usdc, usdt, usyc, buidl, nvdaBp, nvdax, aaplx, spcx, mon, cate] as unknown as Parameters<typeof renderTokenDetailHtml>[0]["searchTokens"];

    const eurcHtml = renderTokenDetailHtml({
      token: eurc as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
      searchTokens: catalog,
      updatedAt: nowMs,
      nonce: "n1",
    });
    expect(eurcHtml).toContain("Euro (EUR) Variants");
    expect(eurcHtml).toContain('<span class="variant-name">EURCV</span>');
    expect(eurcHtml).not.toContain('<span class="variant-name">USDC</span>');
    expect(eurcHtml).not.toContain('<span class="variant-name">USDT</span>');

    const usdcHtml = renderTokenDetailHtml({
      token: usdc as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
      searchTokens: catalog,
      updatedAt: nowMs,
      nonce: "n2",
    });
    expect(usdcHtml).toContain("US Dollar (USD) Variants");
    expect(usdcHtml).toContain('<span class="variant-name">USDT</span>');
    expect(usdcHtml).not.toContain('<span class="variant-name">USYC</span>');
    expect(usdcHtml).not.toContain('<span class="variant-name">BUIDL</span>');
    expect(usdcHtml).not.toContain('<span class="variant-name">EURC</span>');

    const nvdaHtml = renderTokenDetailHtml({
      token: nvdaBp as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
      searchTokens: catalog,
      updatedAt: nowMs,
      nonce: "n3",
    });
    expect(nvdaHtml).toContain("NVDA Tokenized Variants");
    expect(nvdaHtml).toContain('<span class="variant-name">NVDAx</span>');
    expect(nvdaHtml).not.toContain('<span class="variant-name">AAPLx</span>');

    for (const solo of [spcx, mon, cate]) {
      const soloHtml = renderTokenDetailHtml({
        token: solo as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
        searchTokens: catalog,
        updatedAt: nowMs,
        nonce: "n4",
      });
      expect(soloHtml).not.toContain('id="variants-section"');
    }

    // Strict accuracy checks: INF excluded from SOL LSTs, COPX != COPon, CAKE crypto != CAKE stock, xBTC leveraged != WBTC, sUSDe/syrupUSDC excluded from USDC
    const solTok = makeTok({
      mint: SOL_MINT,
      symbol: "SOL",
      name: "Solana",
      lists: ["majors", "lsts"],
    });
    const jitoSolTok = makeTok({
      mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
      symbol: "JitoSOL",
      name: "Jito Staked SOL",
      lists: ["lsts"],
    });
    const infTok = makeTok({
      mint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm",
      symbol: "INF",
      name: "Sanctum Infinity",
      lists: ["lsts"],
    });
    const copxTok = makeTok({
      mint: "COPX11111111111111111111111111111111111111",
      symbol: "COPX",
      name: "Global X Copper Miners ETF",
      lists: ["rwas", "stocks"],
    });
    const coponTok = makeTok({
      mint: "COPo11111111111111111111111111111111111111",
      symbol: "COPon",
      name: "ConocoPhillips (Ondo Tokenized)",
      lists: ["rwas", "stocks"],
    });
    const cakeDefiTok = makeTok({
      mint: "CAKD11111111111111111111111111111111111111",
      symbol: "Cake",
      name: "PancakeSwap Token",
      lists: ["defi"],
    });
    const cakeStockTok = makeTok({
      mint: "CAKS11111111111111111111111111111111111111",
      symbol: "CAKE",
      name: "The Cheesecake Factory - Backpack Securities",
      lists: ["rwas", "stocks"],
    });
    const wbtcTok = makeTok({
      mint: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh",
      symbol: "WBTC",
      name: "Wrapped BTC (Wormhole)",
      lists: ["majors"],
    });
    const xbtcLevTok = makeTok({
      mint: "XBTCL1111111111111111111111111111111111111",
      symbol: "xBTC",
      name: "Hylo Leveraged BTC",
      lists: ["majors"],
    });
    const susdeTok = makeTok({
      mint: "SUSDE1111111111111111111111111111111111111",
      symbol: "sUSDe",
      name: "Staked USDe",
      lists: ["stablecoins"],
    });
    const syrupTok = makeTok({
      mint: "SYRUP1111111111111111111111111111111111111",
      symbol: "syrupUSDC",
      name: "Syrup USDC",
      lists: ["stablecoins"],
    });
    const strictCatalog = [
      ...(catalog ?? []),
      solTok,
      jitoSolTok,
      infTok,
      copxTok,
      coponTok,
      cakeDefiTok,
      cakeStockTok,
      wbtcTok,
      xbtcLevTok,
      susdeTok,
      syrupTok,
    ] as unknown as Parameters<typeof renderTokenDetailHtml>[0]["searchTokens"];

    const solStrictHtml = renderTokenDetailHtml({
      token: solTok as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
      searchTokens: strictCatalog,
      updatedAt: nowMs,
      nonce: "ns1",
    });
    expect(solStrictHtml).toContain('<span class="variant-name">JitoSOL</span>');
    expect(solStrictHtml).not.toContain('<span class="variant-name">INF</span>');

    const infStrictHtml = renderTokenDetailHtml({
      token: infTok as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
      searchTokens: strictCatalog,
      updatedAt: nowMs,
      nonce: "ns2",
    });
    expect(infStrictHtml).not.toContain('id="variants-section"');

    const copxStrictHtml = renderTokenDetailHtml({
      token: copxTok as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
      searchTokens: strictCatalog,
      updatedAt: nowMs,
      nonce: "ns3",
    });
    expect(copxStrictHtml).not.toContain('<span class="variant-name">COPon</span>');

    const cakeStrictHtml = renderTokenDetailHtml({
      token: cakeDefiTok as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
      searchTokens: strictCatalog,
      updatedAt: nowMs,
      nonce: "ns4",
    });
    expect(cakeStrictHtml).not.toContain('id="variants-section"');

    const wbtcStrictHtml = renderTokenDetailHtml({
      token: wbtcTok as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
      searchTokens: strictCatalog,
      updatedAt: nowMs,
      nonce: "ns5",
    });
    expect(wbtcStrictHtml).not.toContain('<span class="variant-name">xBTC</span>');

    const usdcStrictHtml = renderTokenDetailHtml({
      token: usdc as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
      searchTokens: strictCatalog,
      updatedAt: nowMs,
      nonce: "ns6",
    });
    expect(usdcStrictHtml).not.toContain('<span class="variant-name">sUSDe</span>');
    expect(usdcStrictHtml).not.toContain('<span class="variant-name">syrupUSDC</span>');

    // 3. Null Stats cells & null Security rows omitted; observed 7D change derived from sparkline; Backpack/Sunrise attestations shown
    const spark30 = Array.from({ length: 30 }, (_, i) => (i === 29 ? 1.1 : 1.0));
    const eurcvHtml = renderTokenDetailHtml({
      token: {
        ...eurcv,
        market: { ...eurcv.market, priceUsd: 1.1, sparkline7d: spark30 },
      } as unknown as Parameters<typeof renderTokenDetailHtml>[0]["token"],
      searchTokens: catalog,
      updatedAt: nowMs,
      nonce: "n5",
    });
    expect(eurcvHtml).toContain("7D Change");
    expect(eurcvHtml).toContain("10.00%");
    expect(eurcvHtml).not.toContain(">24H Volume ");
    expect(eurcvHtml).not.toContain(">Circulating Supply<");
    expect(eurcvHtml).not.toContain(">Distribution<");
    expect(eurcvHtml).not.toContain(">Liquidity<");
    expect(eurcvHtml).not.toContain(">Holders<");
    expect(eurcvHtml).toContain("Backpack Exchange");
    expect(eurcvHtml).toContain("Sunrise (Wormhole)");

    // 4. Worker GET /token/:mint enriches missing detail stats & RPC authorities on-demand
    const detailEnv = makeEnv();
    const onDemandMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const onDemandFetch: typeof fetch = async (input) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes("tokens/v2/search?query=")) {
        return Response.json([
          {
            id: onDemandMint,
            symbol: "USDC",
            name: "USD Coin",
            decimals: 6,
            tokenProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
            usdPrice: 1.0,
            circSupply: 50_000_000_000,
            totalSupply: 50_000_000_000,
            organicScore: 99,
            audit: {
              mintAuthorityDisabled: false,
              freezeAuthorityDisabled: false,
              topHoldersPercentage: 18.5,
            },
          },
        ]);
      }
      if (u.includes("mainnet-beta") || u.includes("publicnode")) {
        return Response.json({
          jsonrpc: "2.0",
          result: {
            value: [
              {
                owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
                data: {
                  parsed: {
                    info: {
                      isInitialized: true,
                      decimals: 6,
                      mintAuthority: "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG",
                      freezeAuthority: "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYWrRCrar",
                    },
                  },
                },
              },
            ],
          },
        });
      }
      return Response.json({ data: [] });
    };
    const res = await handleRequest(
      new Request(`https://tokens.pennysia.com/token/${onDemandMint}`),
      detailEnv,
      { fetchImpl: onDemandFetch, bypassCache: true },
    );
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("50.00B");
    expect(body).toContain("18.5% top 10");
    expect(body).toContain("Active");
    const bodyNoScript = body.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(bodyNoScript).not.toMatch(/\sstyle\s*=/i);
    expect(bodyNoScript).not.toMatch(/\son[a-z]+\s*=/i);
  });

  it("recovers legitimate Jupiter-verified LST/PreStock small-holder tokens, Ondo *on RFQ equities, and $5K+ liquid pools while still pruning junk", () => {
    const nowMs = Date.UTC(2026, 11, 21, 12, 0, 0);
    const orcaSolMint = "orCASoL111111111111111111111111111111111111";
    const databricksMint = "DBRK111111111111111111111111111111111111111";
    const smallMemeMint = "SMMM111111111111111111111111111111111111111";
    const ivvonMint = "1VVon11111111111111111111111111111111111111";
    const unpricedOndoMint = "UNPon11111111111111111111111111111111111111";
    const dustXstockMint = "DSTx111111111111111111111111111111111111111";
    const liq5kMint = "LQ5K111111111111111111111111111111111111111";
    const dust500Mint = "DST5111111111111111111111111111111111111111";

    const jupBase = {
      decimals: 6,
      program: "spl-token" as const,
      logoUrl: "https://example.com/icon.png",
      website: null,
      marketCapUsd: 100_000,
      fdvUsd: 100_000,
      circulatingSupply: 100_000,
      totalSupply: 100_000,
      organicScore: 50,
      change24hPct: 0.5,
      mintAuthorityRevoked: true,
      freezeAuthorityRevoked: true,
    };

    const snap = buildRegistrySnapshot({
      seed: [],
      nowMs,
      jupiter: new Map([
        [
          orcaSolMint,
          {
            ...jupBase,
            mint: orcaSolMint,
            symbol: "orcaSOL",
            name: "Orca Staked SOL",
            priceUsd: 61.5,
            liquidityUsd: 15_000,
            volume24hUsd: 16,
            holders: 26,
            tags: ["verified", "lst"],
          },
        ],
        [
          databricksMint,
          {
            ...jupBase,
            mint: databricksMint,
            symbol: "DATABRICKS",
            name: "Databricks PreStocks",
            priceUsd: 284.2,
            liquidityUsd: 15_000,
            volume24hUsd: 35,
            holders: 26,
            tags: ["verified", "stocks", "rwa", "prestocks"],
          },
        ],
        [
          smallMemeMint,
          {
            ...jupBase,
            mint: smallMemeMint,
            symbol: "SMEME",
            name: "Small Holder Meme",
            priceUsd: 0.01,
            liquidityUsd: 15_000,
            volume24hUsd: 500,
            holders: 20,
            tags: ["verified", "meme"],
          },
        ],
        [
          ivvonMint,
          {
            ...jupBase,
            mint: ivvonMint,
            symbol: "IVVon",
            name: "iShares Core S&P 500 ETF (Ondo Tokenized)",
            priceUsd: 550.0,
            liquidityUsd: 0,
            volume24hUsd: 0,
            holders: 135,
            tags: ["verified", "stocks", "rwa", "ondo"],
          },
        ],
        [
          unpricedOndoMint,
          {
            ...jupBase,
            mint: unpricedOndoMint,
            symbol: "UNPon",
            name: "Unpriced (Ondo Tokenized)",
            priceUsd: null,
            liquidityUsd: 0,
            volume24hUsd: 0,
            holders: 50,
            tags: ["verified", "stocks", "rwa", "ondo"],
          },
        ],
        [
          dustXstockMint,
          {
            ...jupBase,
            mint: dustXstockMint,
            symbol: "DSTx",
            name: "Dust xStock",
            priceUsd: 100.0,
            liquidityUsd: 0.5,
            volume24hUsd: 0,
            holders: 10,
            tags: ["verified", "stocks", "rwa", "xstocks"],
          },
        ],
        [
          liq5kMint,
          {
            ...jupBase,
            mint: liq5kMint,
            symbol: "LIQ5K",
            name: "Liquid 5K Token",
            priceUsd: 0.5,
            liquidityUsd: 8_000,
            volume24hUsd: 10,
            holders: 300,
            tags: ["verified"],
          },
        ],
        [
          dust500Mint,
          {
            ...jupBase,
            mint: dust500Mint,
            symbol: "DUST5",
            name: "Dust 500 Pool",
            priceUsd: 0.5,
            liquidityUsd: 500,
            volume24hUsd: 10,
            holders: 300,
            tags: ["verified"],
          },
        ],
      ]),
    });

    const byMint = new Map(snap.tokens.map((t) => [t.mint, t]));
    // Bucket 1 admitted, non-institutional small-holder meme still pruned
    expect(byMint.has(orcaSolMint)).toBe(true);
    expect(byMint.has(databricksMint)).toBe(true);
    expect(byMint.has(smallMemeMint)).toBe(false);

    // Bucket 2 admitted with Mint/Redeem settlement; unpriced Ondo & dust non-Ondo xStock still pruned
    expect(byMint.get(ivvonMint)?.settlementMode).toBe("mint-redeem");
    expect(byMint.has(unpricedOndoMint)).toBe(false);
    expect(byMint.has(dustXstockMint)).toBe(false);

    // Bucket 3 admitted at >= $5K liquidity; < $1K dust pool still pruned
    expect(byMint.has(liq5kMint)).toBe(true);
    expect(byMint.has(dust500Mint)).toBe(false);
  });

  it("admits weekend-paused tokenized stocks, PreStocks, leveraged equities, and commodities with Weekdays tags and strips tradingHours in private API", async () => {
    const { renderShowcaseHtml } = await import("./showcase.js");
    const { renderTokenDetailHtml } = await import("./token-detail.js");

    const nowMs = Date.UTC(2026, 11, 21, 12, 0, 0);
    const nflxxMint = "NFLXx11111111111111111111111111111111111111";
    const tsl2lMint = "TSL2L11111111111111111111111111111111111111";
    const xaiMint = "XA1P111111111111111111111111111111111111111";
    const slvxMint = "SLVx111111111111111111111111111111111111111";
    const cryptoMint = "CRYP111111111111111111111111111111111111111";

    const jupBase = {
      decimals: 8,
      program: "token-2022" as const,
      logoUrl: "https://example.com/icon.png",
      website: null,
      marketCapUsd: 1_000_000,
      fdvUsd: 1_000_000,
      circulatingSupply: 10_000,
      totalSupply: 10_000,
      organicScore: 50,
      change24hPct: 0,
      mintAuthorityRevoked: false,
      freezeAuthorityRevoked: false,
    };

    const snap = buildRegistrySnapshot({
      seed: [],
      nowMs,
      jupiter: new Map([
        [
          nflxxMint,
          {
            ...jupBase,
            mint: nflxxMint,
            symbol: "NFLXx",
            name: "Netflix xStock",
            priceUsd: 61.31,
            liquidityUsd: 1_800,
            volume24hUsd: 10,
            holders: 3_326,
            tags: ["verified", "stocks", "xstocks", "rwa"],
          },
        ],
        [
          tsl2lMint,
          {
            ...jupBase,
            mint: tsl2lMint,
            symbol: "TSL2L",
            name: "Shift Tesla 2x Long",
            priceUsd: 9.86,
            liquidityUsd: 0,
            volume24hUsd: 0,
            holders: 529,
            tags: ["verified", "stocks", "shift", "rwa"],
          },
        ],
        [
          xaiMint,
          {
            ...jupBase,
            mint: xaiMint,
            symbol: "XAI",
            name: "xAI PreStocks",
            priceUsd: 89.92,
            liquidityUsd: 204,
            volume24hUsd: 2.5,
            holders: 1_384,
            tags: ["verified", "prestocks", "rwa"],
          },
        ],
        [
          slvxMint,
          {
            ...jupBase,
            mint: slvxMint,
            symbol: "SLVx",
            name: "iShares Silver Trust xStock",
            priceUsd: 40.95,
            liquidityUsd: 1_616,
            volume24hUsd: 0,
            holders: 390,
            tags: ["verified", "stocks", "xstocks", "rwa"],
          },
        ],
        [
          cryptoMint,
          {
            ...jupBase,
            mint: cryptoMint,
            symbol: "CRYP",
            name: "Pure Crypto Protocol",
            program: "spl-token",
            priceUsd: 1.5,
            liquidityUsd: 50_000,
            volume24hUsd: 20_000,
            holders: 2_000,
            mintAuthorityRevoked: true,
            freezeAuthorityRevoked: true,
            tags: ["verified", "defi"],
          },
        ],
      ]),
    });

    const byMint = new Map(snap.tokens.map((t) => [t.mint, t]));
    expect(byMint.get(nflxxMint)?.tradingHours).toBe("weekdays");
    expect(byMint.get(nflxxMint)?.issuer).toEqual({
      id: "backed-xstocks",
      name: "Backed / xStocks",
      kind: "issuer",
    });
    expect(byMint.get(tsl2lMint)?.tradingHours).toBe("weekdays");
    expect(byMint.get(tsl2lMint)?.settlementMode).toBe("mint-redeem");
    expect(byMint.get(tsl2lMint)?.issuer).toEqual({
      id: "shift",
      name: "Shift",
      kind: "issuer",
    });
    expect(byMint.get(xaiMint)?.tradingHours).toBe("weekdays");
    expect(byMint.get(xaiMint)?.issuer).toEqual({
      id: "prestocks",
      name: "PreStocks",
      kind: "issuer",
    });
    expect(byMint.get(slvxMint)?.tradingHours).toBe("weekdays");
    expect(byMint.get(cryptoMint)?.tradingHours).toBeUndefined();

    // Private API strips tradingHours
    const privNflx = toPrivateApiSnapshot(snap).tokens.find(
      (t) => t.mint === nflxxMint,
    );
    expect(privNflx).toBeDefined();
    expect("tradingHours" in (privNflx ?? {})).toBe(false);

    // Showcase renders Weekdays pill and th: "wd" with strict CSP
    const showcaseHtml = renderShowcaseHtml({
      tokens: snap.tokens,
      updatedAt: nowMs,
      nonce: "wk-nonce-1",
    });
    const showcaseNoScript = showcaseHtml.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(showcaseHtml).toContain("market-hours-pill");
    expect(showcaseHtml).toContain(">Weekdays<");
    expect(showcaseHtml).toContain('"th":"wd"');
    expect(showcaseNoScript).not.toMatch(/\sstyle\s*=/i);
    expect(showcaseNoScript).not.toMatch(/\son[a-z]+\s*=/i);

    // Token detail renders Weekdays Only pill and Trading Hours metadata row
    const detailHtml = renderTokenDetailHtml({
      token: byMint.get(slvxMint)!,
      updatedAt: nowMs,
      nonce: "wk-nonce-2",
    });
    const detailNoScript = detailHtml.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(detailHtml).toContain("Weekdays Only");
    expect(detailHtml).toContain("Trading Hours");
    expect(detailHtml).toContain("Weekdays (Mon-Fri)");
    expect(detailNoScript).not.toMatch(/\sstyle\s*=/i);
    expect(detailNoScript).not.toMatch(/\son[a-z]+\s*=/i);

    // Pure crypto token detail omits Trading Hours
    const cryptoDetailHtml = renderTokenDetailHtml({
      token: byMint.get(cryptoMint)!,
      updatedAt: nowMs,
      nonce: "wk-nonce-3",
    });
    expect(cryptoDetailHtml).not.toContain("Weekdays Only");
    expect(cryptoDetailHtml).not.toContain("Trading Hours");
  });
});

describe("pre-publication security, UI, contrast, chart & launchpad regressions", () => {
  it("suppresses $1.00 depeg alerts/Peg Status on non-USD & yield-bearing stablecoins and deduplicates secCautionCount", async () => {
    const { renderTokenDetailHtml } = await import("./token-detail.js");
    const makeStableToken = (
      overrides: Partial<RegistryToken>,
    ): RegistryToken => ({
      mint: USDC_MINT,
      symbol: "USDC",
      name: "USD Coin",
      decimals: 6,
      program: "spl-token",
      status: "verified",
      lists: ["stablecoins"],
      sources: ["pennysia"],
      logoUrl: "https://cdn.example.com/tok.png",
      coingeckoId: null,
      website: "https://example.com",
      notes: null,
      advisory: "none",
      risk: {
        mintAuthorityRevoked: false,
        freezeAuthorityRevoked: false,
        organicScore: 95,
        flags: [
          { code: "issuer_mint_authority", label: "Issuer Mint Authority", severity: "warn" },
          { code: "issuer_freeze_authority", label: "Issuer Freeze Authority", severity: "warn" },
        ],
      },
      market: {
        priceUsd: 1.0,
        change1hPct: 0,
        change24hPct: 0,
        change7dPct: 0,
        marketCapUsd: 100_000_000,
        fdvUsd: 100_000_000,
        marketCapRank: 10,
        volume24hUsd: 1_000_000,
        circulatingSupply: 100_000_000,
        totalSupply: 100_000_000,
        maxSupply: null,
        liquidityUsd: 10_000_000,
        holders: 50_000,
        sparkline7d: null,
      },
      ...overrides,
    });

    const usdcHtml = renderTokenDetailHtml({
      token: makeStableToken({}),
      updatedAt: 1_800_000_000_000,
      nonce: "reg-nonce-usdc",
    });
    expect(usdcHtml).toContain("Peg Status");
    expect(usdcHtml).toContain(">2 caution</span>");
    expect(usdcHtml).not.toContain(">4 caution</span>");

    const eurcHtml = renderTokenDetailHtml({
      token: makeStableToken({
        mint: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
        symbol: "EURC",
        name: "Euro Coin",
        market: { ...makeStableToken({}).market, priceUsd: 1.07 },
      }),
      updatedAt: 1_800_000_000_000,
      nonce: "reg-nonce-eurc",
    });
    expect(eurcHtml).not.toContain("Peg Status");
    expect(eurcHtml).not.toContain('<div class="caution-banner"');
    expect(eurcHtml).not.toContain("off $1.00 peg");

    const usdyHtml = renderTokenDetailHtml({
      token: makeStableToken({
        mint: "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6",
        symbol: "USDY",
        name: "Ondo US Dollar Yield",
        market: { ...makeStableToken({}).market, priceUsd: 1.16 },
      }),
      updatedAt: 1_800_000_000_000,
      nonce: "reg-nonce-usdy",
    });
    expect(usdyHtml).not.toContain("Peg Status");
    expect(usdyHtml).not.toContain('<div class="caution-banner"');

    const buidlHtml = renderTokenDetailHtml({
      token: makeStableToken({
        mint: "GyWgeqpy5GueU2YbkE8xqUeVEokCMMCEeUrfMJpgYqMr",
        symbol: "BUIDL",
        name: "BlackRock USD Institutional Digital Liquidity Fund",
        settlementMode: "mint-redeem",
        market: { ...makeStableToken({}).market, priceUsd: 1.0 },
      }),
      updatedAt: 1_800_000_000_000,
      nonce: "reg-nonce-buidl",
    });
    expect(buidlHtml).not.toContain("Peg Status");
    expect(buidlHtml).not.toContain('<div class="caution-banner"');
  });

  it("emits valid micro-price regex, strict headers/CSP, HSTS, HTTPS proxy origin, UI a11y, and CoinGecko footer link", async () => {
    const env = makeEnv({ TOKENS_XYZ_API_KEY: TEST_TXYZ_KEY });
    const fixtureFetch = createMultiSourceFixtureFetch();

    const homeRes = await handleRequest(
      new Request("http://tokens.example.com/", {
        headers: { "x-forwarded-proto": "https" },
      }),
      env,
      { fetchImpl: fixtureFetch },
    );
    const methRes = await handleRequest(
      new Request("http://tokens.example.com/methodology", {
        headers: { "x-forwarded-proto": "https" },
      }),
      env,
      { fetchImpl: fixtureFetch },
    );
    const detailRes = await handleRequest(
      new Request(`http://tokens.example.com/token/${SOL_MINT}`, {
        headers: { "x-forwarded-proto": "https" },
      }),
      env,
      { fetchImpl: fixtureFetch },
    );
    const sitemapRes = await handleRequest(
      new Request("http://tokens.example.com/sitemap.xml", {
        headers: { "x-forwarded-proto": "https" },
      }),
      env,
      { fetchImpl: fixtureFetch },
    );

    for (const res of [homeRes, methRes, detailRes]) {
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(res.headers.get("strict-transport-security")).toBe(
        "max-age=31536000; includeSubDomains",
      );
      const csp = res.headers.get("content-security-policy") ?? "";
      expect(csp).not.toContain("unsafe-inline");
      expect(csp).toContain("img-src 'self' https:");
      expect(csp).not.toContain("data:");
    }

    const homeHtml = await homeRes.text();
    const methHtml = await methRes.text();
    const detailHtml = await detailRes.text();
    const sitemapXml = await sitemapRes.text();

    // Exact escaped regex emitted verbatim in client JS across all 3 pages
    for (const [label, html] of [
      ["/", homeHtml],
      ["/methodology", methHtml],
      ["/token/:mint", detailHtml],
    ] as const) {
      expect(html, label).toContain("/^(\\d)\\.(\\d+)e-(\\d+)$/");
      expect(html, label).not.toContain("/^(d).(d+)e-(d+)$/");
      expect(html, label).toContain("https://www.coingecko.com");
      expect(html, label).not.toContain("innerHTML");
    }

    // HTTPS proxy origin preserved in canonical, og:image, and sitemap.xml
    expect(homeHtml).toContain('rel="canonical" href="https://tokens.example.com/"');
    expect(homeHtml).toContain(
      'property="og:image" content="https://tokens.example.com/social-banner.jpg?v=2"',
    );
    expect(sitemapXml).toContain("<loc>https://tokens.example.com/</loc>");

    // Directory table sticky header with overflow-x: clip + .is-hscroll fallback, sr-only h1, and aria-sort
    const theadMatch = /thead th\s*\{[^}]*\}/.exec(homeHtml);
    expect(theadMatch).not.toBeNull();
    expect(theadMatch![0]).toContain("position: sticky;");
    expect(theadMatch![0]).toContain("top: 64px;");
    const tableScrollMatch = /\.table-scroll\s*\{[^}]*\}/.exec(homeHtml);
    expect(tableScrollMatch).not.toBeNull();
    expect(tableScrollMatch![0]).toContain("overflow-x: clip;");
    const tableHScrollMatch = /\.table-scroll\.is-hscroll\s*\{[^}]*\}/.exec(homeHtml);
    expect(tableHScrollMatch).not.toBeNull();
    expect(tableHScrollMatch![0]).toContain("overflow-x: auto;");
    const theadHScrollMatch = /\.table-scroll\.is-hscroll thead th\s*\{[^}]*\}/.exec(homeHtml);
    expect(theadHScrollMatch).not.toBeNull();
    expect(theadHScrollMatch![0]).toContain("position: static;");
    expect(homeHtml).toContain("thead th { top: 58px; }");
    expect(homeHtml).toContain('<h1 class="sr-only">');
    expect(homeHtml).toContain("aria-sort=");

    // Methodology polish: .doc-link style, responsive sticky offset, color-scheme meta
    expect(methHtml).toContain(".doc-link");
    expect(methHtml).toContain("top: 64px;");
    expect(methHtml).toContain("top: 58px;");
    expect(methHtml).toContain('<meta name="color-scheme" content="light dark" />');
  });

  it("streams and rejects oversized chunked POST /private/v1/overrides with 413", async () => {
    const { kv } = createMemoryKv();
    const bigPayload = new TextEncoder().encode("x".repeat(20_000));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bigPayload.slice(0, 10_000));
        controller.enqueue(bigPayload.slice(10_000));
        controller.close();
      },
    });
    const req = new Request("https://tokens.pennysia.com/private/v1/overrides", {
      method: "POST",
      headers: {
        authorization: `Bearer ${TEST_ADMIN_TOKEN}`,
        "content-type": "application/json",
      },
      body: stream,
      duplex: "half",
    } as RequestInit);

    const res = await handleRequest(req, makeEnv({ OVERRIDES_KV: kv }));
    expect(res.status).toBe(413);
  });

  it("fetches Jupiter Datapi 1m/1y chart series with downsampling, fail-closed null, and disabled buttons when absent", async () => {
    const urls: string[] = [];
    const chartFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      urls.push(url);
      if (url.includes("interval=4_HOUR")) {
        return Response.json({
          candles: Array.from({ length: 180 }, (_, i) => ({
            time: 1_797_000_000 + i * 14_400,
            close: 100 + i * 0.1,
          })),
        });
      }
      if (url.includes("interval=1_DAY")) {
        return Response.json({
          candles: Array.from({ length: 365 }, (_, i) => ({
            time: 1_765_000_000 + i * 86_400,
            close: 50 + i * 0.25,
          })),
        });
      }
      return new Response("Unavailable", { status: 503 });
    };

    const s1m = await fetchJupiterChartSeries(SOL_MINT, "1m", {
      fetchImpl: chartFetch,
      nowMs: 1_800_000_000_000,
    });
    const s1y = await fetchJupiterChartSeries(SOL_MINT, "1y", {
      fetchImpl: chartFetch,
      nowMs: 1_800_000_000_000,
    });
    expect(urls[0]).toContain("interval=4_HOUR");
    expect(urls[0]).toContain("candles=180");
    expect(urls[1]).toContain("interval=1_DAY");
    expect(urls[1]).toContain("candles=365");
    expect(s1m && s1m.length > 2 && s1m.length <= 168).toBe(true);
    expect(s1y && s1y.length > 2 && s1y.length <= 168).toBe(true);

    expect(
      await fetchJupiterChartSeries("invalid-mint", "1m", { fetchImpl: chartFetch }),
    ).toBeNull();
    expect(
      await fetchJupiterChartSeries(SOL_MINT, "1m", { fetchImpl: offlineFetch }),
    ).toBeNull();

    const { renderTokenDetailHtml } = await import("./token-detail.js");
    const html = renderTokenDetailHtml({
      token: {
        mint: SOL_MINT,
        symbol: "SOL",
        name: "Solana",
        decimals: 9,
        program: "spl-token",
        status: "verified",
        lists: ["majors"],
        sources: ["pennysia"],
        logoUrl: "https://cdn.example.com/sol.png",
        coingeckoId: "solana",
        website: "https://solana.com",
        notes: null,
        advisory: "none",
        risk: { mintAuthorityRevoked: true, freezeAuthorityRevoked: true, organicScore: 98 },
        market: {
          priceUsd: 150,
          change1hPct: 0.1,
          change24hPct: 1.2,
          change7dPct: 3.4,
          marketCapUsd: 70_000_000_000,
          fdvUsd: 80_000_000_000,
          marketCapRank: 5,
          volume24hUsd: 2_000_000_000,
          circulatingSupply: 460_000_000,
          totalSupply: 580_000_000,
          maxSupply: null,
          liquidityUsd: 500_000_000,
          holders: 3_000_000,
          sparkline7d: Array.from({ length: 24 }, (_, i) => 145 + i * 0.2),
        },
      },
      sparkline1m: null,
      sparkline1y: null,
      updatedAt: 1_800_000_000_000,
      nonce: "chart-disabled-nonce",
    });
    expect(html).toContain('data-chart-range="1m" aria-pressed="false" disabled');
    expect(html).toContain('data-chart-range="1y" aria-pressed="false" disabled');
  });

  it("enforces Token-2022 criticalFlags from RPC and blocks lp_not_locked bypass when launchpadInferred is true", () => {
    const nowMs = 1_800_000_000_000;
    const baseCandidate: RawLaunchpadCandidate = {
      mint: LIVE_NEW_MINT,
      symbol: "TESTLP",
      name: "Test Launchpad Token",
      decimals: 6,
      program: "spl-token", // caller initially assumed SPL
      logoUrl: "https://cdn.example.com/testlp.png",
      website: "https://example.com",
      twitter: null,
      telegram: null,
      launchpad: "pump.fun",
      launchpadInferred: true,
      graduatedPool: "pool-1",
      createdAtMs: nowMs - 48 * 60 * 60 * 1000,
      priceUsd: 0.05,
      change1hPct: 1,
      change24hPct: 5,
      marketCapUsd: 1_000_000,
      fdvUsd: 1_000_000,
      liquidityUsd: 60_000,
      volume24hUsd: 80_000,
      organicVolume24hUsd: null,
      sellVolume24hUsd: null,
      numBuys24h: 120,
      numSells24h: 110,
      volume1hUsd: null,
      trades1h: null,
      traders1h: null,
      trades24h: 230,
      traders24h: 140,
      holders: 600,
      circulatingSupply: null,
      totalSupply: null,
      organicScore: null,
      mintAuthorityDisabled: true,
      freezeAuthorityDisabled: true,
      topHoldersPct: 18,
      devBalancePct: 1,
      listedVenues: ["pumpswap"],
      tags: [],
    };

    const t22Rpc: OnChainMintInspection = {
      mint: LIVE_NEW_MINT,
      exists: true,
      isInitialized: true,
      program: "token-2022",
      decimals: 6,
      mintAuthority: null,
      freezeAuthority: null,
      extensions: {
        hasPermanentDelegate: true,
        hasTransferHookProgram: false,
        hasTransferHookAuthority: false,
        hasNonTransferable: false,
        hasPausable: false,
        hasDefaultFrozenState: false,
        hasMintCloseAuthority: false,
        transferFeeBps: null,
        hasTransferFeeAuthority: false,
        metadataMutable: false,
        extensionNames: ["permanentDelegate"],
      },
      criticalFlags: ["token2022_permanent_delegate"],
    };

    const rugCheckUnlocked = {
      mint: LIVE_NEW_MINT,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      rawScore: 5,
      riskScoreNormalized: 5,
      lpLockedPct: 10,
      hasDangerRisk: false,
      dangerFlags: [] as string[],
      warnFlags: [] as string[],
      hardRejectReasons: [] as string[],
    };

    const verdict = evaluateLaunchpadCandidate(
      baseCandidate,
      t22Rpc,
      nowMs,
      rugCheckUnlocked,
    );
    expect(verdict.admitted).toBe(false);
    expect(verdict.reasons).toContain("token2022_permanent_delegate");
    expect(verdict.reasons).toContain("lp_not_locked");
  });

  it("pickBestLogoUrl rejects .json metadata URLs and prefers reliable CDNs over fragile hosts", () => {
    expect(
      pickBestLogoUrl([
        "https://metadata.solayer.org/lrt/LP-SOLAYER.json",
        "https://metadata.solayer.org/lrt/LP-SOLAYER.json?v=1",
        "http://insecure.example.com/logo.png",
        "",
        null,
      ]),
    ).toBeNull();

    // Fragile arweave.net yields to CoinGecko / Jupiter CDN in memory
    expect(
      pickBestLogoUrl([
        "https://arweave.net/iY7Aj5iwHKDIDL0m7QxeQN2URRrphWRpdKPJjE8fcaQ",
        "https://coin-images.coingecko.com/coins/images/33669/large/sUSDe-Symbol-Color.png?1716307680",
      ]),
    ).toBe(
      "https://coin-images.coingecko.com/coins/images/33669/large/sUSDe-Symbol-Color.png?1716307680",
    );

    expect(
      pickBestLogoUrl([
        "https://ipfs.io/ipfs/QmFoo",
        "https://shdw-drive.genesysgo.net/abc/logo.png",
        "https://static.datapi.jup.ag/token-icons/d16437.webp",
      ]),
    ).toBe("https://static.datapi.jup.ag/token-icons/d16437.webp");

    expect(
      pickBestLogoUrl([
        "https://storage.googleapis.com/static-marginfi/lst.png",
        "https://storage.googleapis.com/tokens-xyz/lst.png",
      ]),
    ).toBe("https://storage.googleapis.com/tokens-xyz/lst.png");

    // First reliable CDN wins on ties
    expect(
      pickBestLogoUrl([
        "https://static.datapi.jup.ag/token-icons/first.webp",
        "https://coin-images.coingecko.com/coins/images/1/large/second.png",
      ]),
    ).toBe("https://static.datapi.jup.ag/token-icons/first.webp");
  });

  it("renders clean token-detail sidebar (no origin detail or Notes row), gradient Stats headers, balanced grid, and smooth Variants jump", async () => {
    const { renderTokenDetailHtml } = await import("./token-detail.js");
    const html = renderTokenDetailHtml({
      token: {
        mint: SOL_MINT,
        symbol: "SOL",
        name: "Solana",
        decimals: 9,
        program: "spl-token",
        status: "verified",
        lists: ["majors"],
        sources: ["pennysia"],
        logoUrl: "https://cdn.example.com/sol.png",
        coingeckoId: "solana",
        website: "https://solana.com",
        notes: "Internal curation note that should stay hidden",
        advisory: "none",
        origin: {
          category: "native",
          label: "Native Solana",
          detail: "Native Layer 1 gas and staking token of the Solana network",
        },
        risk: { mintAuthorityRevoked: true, freezeAuthorityRevoked: true, organicScore: 98 },
        market: {
          priceUsd: 150,
          change1hPct: 0.1,
          change24hPct: 1.2,
          change7dPct: 3.4,
          marketCapUsd: 70_000_000_000,
          fdvUsd: 80_000_000_000,
          marketCapRank: 5,
          volume24hUsd: 2_000_000_000,
          volume1hUsd: 80_000_000,
          circulatingSupply: 460_000_000,
          totalSupply: 580_000_000,
          maxSupply: null,
          liquidityUsd: 500_000_000,
          holders: 3_000_000,
          trades24h: 25_000_000,
          traders24h: 600_000,
          trades1h: 1_000_000,
          sparkline7d: Array.from({ length: 24 }, (_, i) => 145 + i * 0.2),
        },
      },
      updatedAt: 1_800_000_000_000,
      nonce: "polish-detail-nonce",
    });

    // Origin shows only the label pill, never the description text
    expect(html).toContain('<span class="meta-pill">Native Solana</span>');
    expect(html).not.toContain("Native Layer 1 gas and staking token of the Solana network");

    // Notes row is completely removed when no override is active
    expect(html).not.toContain('<div class="meta-key">Notes</div>');
    expect(html).not.toContain("Internal curation note that should stay hidden");

    // Gradient Stats group headers & balanced column classes (4, 5, 7)
    expect(html).toContain("stats-group-title stats-tone-violet");
    expect(html).toContain("stats-group-title stats-tone-blue");
    expect(html).toContain("stats-group-title stats-tone-green");
    expect(html).toContain("stats-row-grid cols-4");
    expect(html).toContain("stats-row-grid cols-5");
    expect(html).toContain("stats-row-grid cols-7");

    // Smooth scrolling for #variants-section
    expect(html).toContain("scroll-behavior: smooth;");
    expect(html).toContain("scroll-margin-top: 84px;");
    expect(html).toContain(".variants-jump-pill");
    expect(html).toContain("is-scroll-target");
  });

  it("ensures every BRAND_ICON_SVGS has xmlns, brand icons load eagerly, venues deduplicate & resolve logos, and lazy images are guarded", async () => {
    for (const [id, svg] of Object.entries(BRAND_ICON_SVGS)) {
      expect(svg, `BRAND_ICON_SVGS[${id}]`).toContain(
        'xmlns="http://www.w3.org/2000/svg"',
      );
    }

    const rendered = renderBrandLogoHtml(
      "jupiter",
      "Jupiter",
      "https://cdn.example.com/jup.png",
      18,
    );
    expect(rendered).not.toContain('loading="lazy"');
    expect(rendered).toContain('src="https://cdn.example.com/jup.png"');

    const baseTok = (
      mint: string,
      symbol: string,
      logoUrl: string | null,
      issuer?: { id: string; name: string },
    ): RegistryToken => ({
      mint,
      symbol,
      name: symbol,
      decimals: 6,
      program: "spl-token",
      status: "verified",
      lists: ["defi"],
      sources: ["pennysia"],
      logoUrl,
      coingeckoId: null,
      website: null,
      notes: null,
      advisory: "none",
      ...(issuer
        ? { issuer: { id: issuer.id, name: issuer.name, kind: "protocol" as const } }
        : {}),
      risk: { mintAuthorityRevoked: true, freezeAuthorityRevoked: true, organicScore: 80 },
      market: {
        priceUsd: 1,
        change1hPct: 0,
        change24hPct: 0,
        change7dPct: 0,
        marketCapUsd: 1_000_000,
        fdvUsd: 1_000_000,
        marketCapRank: 1,
        volume24hUsd: 100_000,
        circulatingSupply: 1_000_000,
        totalSupply: 1_000_000,
        maxSupply: null,
        liquidityUsd: 500_000,
        holders: 1_000,
        sparkline7d: null,
      },
    });

    const catalog: RegistryToken[] = [
      baseTok("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "JUP", "https://cdn.example.com/jup.png"),
      baseTok("5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", "INF", "https://cdn.example.com/inf.png"),
      baseTok("4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", "RAY", "https://cdn.example.com/ray.png"),
      baseTok("orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", "ORCA", "https://cdn.example.com/orca.png"),
      baseTok("METvsvVRapdj9cFLzq4Tr43xK4tAjQfwX76z3n6mWQL", "MET", "https://cdn.example.com/met.png", { id: "met-dbc", name: "Meteora DBC" }),
      baseTok("pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn", "PUMP", "https://cdn.example.com/pump.png", { id: "pump-fun", name: "Pump.fun" }),
      baseTok("9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", "DAOTOK", "https://cdn.example.com/daos.png", { id: "daos-fun", name: "daos.fun" }),
      baseTok("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "INDIE", "https://cache.modd.io/tokens/broken.png", { id: "indie-fun", name: "indie.fun" }),
    ];

    const idx = buildBrandLogoIndex(catalog);
    expect(idx.resolveLogo("meteora")).toBe("https://cdn.example.com/met.png");
    expect(idx.resolveLogo("pumpswap")).toBe("https://cdn.example.com/pump.png");
    expect(idx.resolveLogo("pump.fun")).toBe("https://cdn.example.com/pump.png");
    expect(idx.resolveLogo("daos.fun")).toBe("https://cdn.example.com/daos.png");
    expect(idx.resolveLogo("jupiter")).toBe("https://cdn.example.com/jup.png");
    expect(idx.resolveLogo("sanctum")).toBe("https://cdn.example.com/inf.png");
    expect(idx.resolveLogo("raydium")).toBe("https://cdn.example.com/ray.png");
    expect(idx.resolveLogo("orca")).toBe("https://cdn.example.com/orca.png");
    // Broken cache.modd.io URL is skipped, and indie-fun / moonshot have SVG marks
    expect(idx.resolveLogo("indie-fun")).toBeNull();
    expect(BRAND_ICON_SVGS["indie-fun"]).toBeDefined();
    expect(BRAND_ICON_SVGS.moonshot).toBeDefined();
    expect(BRAND_ICON_SVGS.bridge).toBeDefined();
    expect(BRAND_ICON_SVGS.dexscreener).toBeDefined();

    // Token detail deduplicates meteora + met-dbc and renders real logos for Pump.fun & Meteora
    const { renderTokenDetailHtml } = await import("./token-detail.js");
    const detailHtml = renderTokenDetailHtml({
      token: {
        ...catalog[4]!,
        listedOn: ["pennysia", "jupiter", "pump.fun", "meteora", "met-dbc"],
      },
      searchTokens: catalog,
      updatedAt: 1_800_000_000_000,
      nonce: "logo-dedup-nonce",
    });
    const meteoraMatches = detailHtml.match(/title="Meteora"/g) ?? [];
    expect(meteoraMatches.length).toBe(1);
    expect(detailHtml).toContain('title="Pump.fun"');
    expect(detailHtml).toContain('src="https://cdn.example.com/pump.png"');
    expect(detailHtml).toContain('src="https://cdn.example.com/met.png"');
    expect(detailHtml).toContain('img.loading !== "lazy" && img.complete && img.naturalWidth === 0 && img.currentSrc');

    // Home & methodology also guard lazy images before hiding on naturalWidth === 0
    const env = makeEnv();
    const [homeRes, methRes] = await Promise.all([
      handleRequest(new Request("https://tokens.pennysia.com/"), env),
      handleRequest(new Request("https://tokens.pennysia.com/methodology"), env),
    ]);
    const [homeHtml, methHtml] = await Promise.all([homeRes.text(), methRes.text()]);
    expect(homeHtml).toContain('img.loading !== "lazy" && img.complete && img.naturalWidth === 0 && img.currentSrc');
    expect(homeHtml).toContain("svgNode.namespaceURI === SVG_NS");
    expect(methHtml).toContain('img.loading !== "lazy" && img.complete && img.naturalWidth === 0 && img.currentSrc');
  });

  it("classifies stock/Pre-IPO/commodity/RWA issuers, detects commodities cleanly, expands safe admission, and renders Commodities tab", async () => {
    const cases: Array<{
      mint: string;
      symbol: string;
      name: string;
      lists: Array<"rwas" | "stocks" | "stablecoins">;
      expectedId: string;
      expectedName: string;
    }> = [
      { mint: "ACRED11111111111111111111111111111111111111", symbol: "ACRED", name: "Apollo Diversified Credit Securitize Fund", lists: ["rwas"], expectedId: "apollo", expectedName: "Apollo" },
      { mint: "HINC111111111111111111111111111111111111111", symbol: "HINC", name: "Neuberger Securitize High Income", lists: ["rwas"], expectedId: "neuberger-berman", expectedName: "Neuberger Berman" },
      { mint: "BUIDL11111111111111111111111111111111111111", symbol: "BUIDL", name: "BlackRock USD Institutional Digital Liquidity Fund", lists: ["rwas"], expectedId: "blackrock", expectedName: "BlackRock" },
      { mint: "SECZ111111111111111111111111111111111111111", symbol: "SECZ", name: "Securitize Corp.", lists: ["rwas", "stocks"], expectedId: "securitize", expectedName: "Securitize" },
      { mint: "XAUM111111111111111111111111111111111111111", symbol: "XAUM", name: "Matrixdock Gold", lists: ["rwas"], expectedId: "matrixdock", expectedName: "Matrixdock" },
      { mint: "GoLDppdjB1vDTPSGxyMJFqdnj134yH6Prg9eqsGDiw6A", symbol: "GOLD", name: "GOLD", lists: ["rwas"], expectedId: "oro", expectedName: "Oro" },
      { mint: "VNXAU11111111111111111111111111111111111111", symbol: "VNXAU", name: "VNX Gold", lists: ["rwas"], expectedId: "vnx", expectedName: "VNX" },
      { mint: "DGLD111111111111111111111111111111111111111", symbol: "DGLD", name: "Digital Gold", lists: ["rwas"], expectedId: "digital-gold", expectedName: "Digital Gold" },
      { mint: "TSPXcLV76s6V2zDiZQ18kBfcbnjaE2ZzNT3ga2Pd99v", symbol: "tSpaceX", name: "T-SpaceX", lists: ["rwas", "stocks"], expectedId: "tessera", expectedName: "Tessera" },
      { mint: "8jo8yuaQj2t48rKKUy5V7txxVihDo1Ayb2HvuBwSisS3", symbol: "PREOPAI", name: "OpenAI (Republic Pre-IPO)", lists: ["rwas", "stocks"], expectedId: "republic", expectedName: "Republic" },
      { mint: "mzeroXDoBpRVhnEXBra27qzAMdxgpWVY3DzQW7xMVJp", symbol: "WM", name: "WrappedM by M0", lists: ["stablecoins", "rwas"], expectedId: "m0", expectedName: "M0" },
      { mint: "GArhnnDj3GYhmQeApKVXaRv4TQFwhPcs3SNF6FXsTeXq", symbol: "nOPAL", name: "Nest BlackOpal LiquidStone II", lists: ["rwas"], expectedId: "nest", expectedName: "Nest" },
      { mint: "BwB3tNH92jKw6naNGDYDbDwRo8bvYxZVvZjRZRcoWR2h", symbol: "OTFY", name: "Obligate Trade Finance Yield", lists: ["rwas"], expectedId: "obligate", expectedName: "Obligate" },
    ];
    for (const c of cases) {
      const origin = classifyTokenOrigin({
        mint: c.mint,
        symbol: c.symbol,
        name: c.name,
        lists: c.lists,
        sources: ["jupiter"],
        launchpad: null,
      });
      expect(origin.issuer, c.symbol).toEqual({
        id: c.expectedId,
        name: c.expectedName,
        kind: "issuer",
      });
    }

    // isCommodityAsset matches metals/commodity ETFs while rejecting memes
    expect(isCommodityAsset({ symbol: "PAXG", name: "PAX Gold", lists: ["rwas"] })).toBe(true);
    expect(isCommodityAsset({ symbol: "USOx", name: "United States Oil Fund xStock", lists: ["rwas", "stocks"] })).toBe(true);
    expect(isCommodityAsset({ symbol: "PALLx", name: "abrdn Physical Palladium Shares xStock", lists: ["rwas", "stocks"] })).toBe(true);
    expect(isCommodityAsset({ symbol: "URAx", name: "Global X Uranium ETF xStock", lists: ["rwas", "stocks"] })).toBe(true);
    expect(isCommodityAsset({ symbol: "COPPERINU", name: "Copper (inu)", lists: ["memes"] })).toBe(false);
    expect(isCommodityAsset({ symbol: "OIL", name: "OLIO", lists: [] })).toBe(false);

    // Admission gate: admits clean RFQ/pool/Shift equities & commodities, blocks distorted dust pools
    const baseJup = {
      decimals: 8,
      program: "token-2022" as const,
      logoUrl: "https://cdn.example.com/tok.png",
      website: null,
      marketCapUsd: null,
      fdvUsd: null,
      circulatingSupply: 1000,
      totalSupply: 1000,
      organicScore: 50,
      change24hPct: 0,
      mintAuthorityRevoked: false,
      freezeAuthorityRevoked: false,
    };
    const snap = buildRegistrySnapshot({
      seed: [],
      nowMs: Date.UTC(2026, 11, 21, 12, 0, 0),
      jupiter: new Map([
        ["ASMLx11111111111111111111111111111111111111", { ...baseJup, mint: "ASMLx11111111111111111111111111111111111111", symbol: "ASMLx", name: "ASML xStock", priceUsd: 1373.14, liquidityUsd: 31.88, volume24hUsd: 0, holders: 118, tags: ["verified", "stocks", "xstocks", "rwa"] }],
        ["USOx111111111111111111111111111111111111111", { ...baseJup, mint: "USOx111111111111111111111111111111111111111", symbol: "USOx", name: "United States Oil Fund xStock", priceUsd: 154.92, liquidityUsd: 0, volume24hUsd: 0, holders: 13, tags: ["verified", "stocks", "xstocks", "rwa"] }],
        ["PALLx11111111111111111111111111111111111111", { ...baseJup, mint: "PALLx11111111111111111111111111111111111111", symbol: "PALLx", name: "abrdn Physical Palladium Shares xStock", priceUsd: 16.64, liquidityUsd: 0, volume24hUsd: 0, holders: 13, tags: ["verified", "stocks", "xstocks", "rwa"] }],
        ["TSL1S11111111111111111111111111111111111111", { ...baseJup, mint: "TSL1S11111111111111111111111111111111111111", symbol: "TSL1S", name: "Shift Tesla 1x Short", priceUsd: 49.0, liquidityUsd: 6.68, volume24hUsd: 0, holders: 157, tags: ["verified", "stocks", "shift", "rwa"] }],
        ["SOX3L11111111111111111111111111111111111111", { ...baseJup, mint: "SOX3L11111111111111111111111111111111111111", symbol: "SOX3L", name: "Shift Semiconductor 3x Long", priceUsd: 44.69, liquidityUsd: 5.53, volume24hUsd: 0, holders: 283, tags: ["verified", "stocks", "shift", "rwa"] }],
        ["SECZ111111111111111111111111111111111111111", { ...baseJup, mint: "SECZ111111111111111111111111111111111111111", symbol: "SECZ", name: "Securitize Corp.", priceUsd: 5.24, liquidityUsd: 0, volume24hUsd: 0, holders: 79, tags: ["verified", "token-2022"] }],
        ["PANWx11111111111111111111111111111111111111", { ...baseJup, mint: "PANWx11111111111111111111111111111111111111", symbol: "PANWx", name: "Palo Alto Networks xStock", priceUsd: 2594.19, liquidityUsd: 0.69, volume24hUsd: 5, holders: 117, tags: ["verified", "stocks", "xstocks", "rwa"] }],
        ["RTXx111111111111111111111111111111111111111", { ...baseJup, mint: "RTXx111111111111111111111111111111111111111", symbol: "RTXx", name: "RTX xStock", priceUsd: 1_944_649.19, liquidityUsd: 0, volume24hUsd: 0, holders: 13, tags: ["verified", "stocks", "xstocks", "rwa"] }],
      ]),
    });
    const syms = new Set(snap.tokens.map((t) => t.symbol));
    expect(syms.has("ASMLx")).toBe(true);
    expect(syms.has("USOx")).toBe(true);
    expect(syms.has("PALLx")).toBe(true);
    expect(syms.has("TSL1S")).toBe(true);
    expect(syms.has("SOX3L")).toBe(true);
    expect(syms.has("SECZ")).toBe(true);
    expect(syms.has("PANWx")).toBe(false);
    expect(syms.has("RTXx")).toBe(false);

    // /private/v1/tokens schema unchanged & / renders Commodities tab
    const priv = toPrivateApiSnapshot(snap);
    expect(priv.tokens.every((t) => !("issuer" in t) && !("tradingHours" in t))).toBe(true);

    const homeRes = await handleRequest(new Request("https://tokens.pennysia.com/"), makeEnv());
    const homeHtml = await homeRes.text();
    expect(homeHtml).toContain('data-tab="commodities"');
    expect(homeHtml).toContain(">Commodities</button>");
  });

  it("recovers cleanly when an in-flight cross-request registry promise rejects and calls waitUntil on cold refresh", async () => {
    clearAllRegistryCaches();
    const { kv } = createMemoryKv();
    const env = makeEnv({ OVERRIDES_KV: kv });

    let callCount = 0;
    let rejectFirst!: (err: Error) => void;
    const origFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
      const url = typeof args[0] === "string" ? args[0] : args[0].toString();
      if (callCount === 0 && url.includes("jup.ag")) {
        callCount += 1;
        return new Promise<Response>((_res, rej) => {
          rejectFirst = rej;
        });
      }
      return new Response("Offline", { status: 503 });
    });

    try {
      const waitUntilPromises: Array<Promise<unknown>> = [];
      const first = getPrivateRegistry(env, {
        waitUntil: (p) => waitUntilPromises.push(p),
      });
      expect(waitUntilPromises.length).toBeGreaterThanOrEqual(1);

      // Start second caller while first is in flight
      const second = getPrivateRegistry(env);

      // Simulate Cloudflare aborting the first request's promise
      rejectFirst(new Error("This promise was created by a request that has since ended"));

      const [r1, r2] = await Promise.all([first, second]);
      expect(r1.tokens.length).toBeGreaterThan(0);
      expect(r2.tokens.length).toBeGreaterThan(0);
      // Confirm cached & healthy on subsequent call
      const r3 = await getPrivateRegistry(env);
      expect(r3.tokens.length).toBeGreaterThan(0);
    } finally {
      vi.stubGlobal("fetch", origFetch);
      clearAllRegistryCaches();
    }
  });

  it("renders staggered hero entrance animations, sliding-dot chart reveals, IntersectionObserver, and keeps strict CSP", async () => {
    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).not.toContain("unsafe-inline");
    const html = await res.text();

    // Staggered hero stat and highlight card pop-in keyframes using backwards fill mode
    expect(html).toContain("@keyframes heroPopIn");
    expect(html).toContain("animation: heroPopIn 520ms cubic-bezier(0.22, 1, 0.36, 1) backwards;");
    expect(html).toContain(".hero-stat:nth-child(1) { animation-delay: 40ms; }");
    expect(html).toContain(".hero-stat:nth-child(2) { animation-delay: 140ms; }");
    expect(html).toContain(".hero-stat:nth-child(3) { animation-delay: 240ms; }");
    expect(html).toContain("animation: heroPopIn 560ms cubic-bezier(0.22, 1, 0.36, 1) backwards;");
    expect(html).toContain(".hl-shell:nth-child(1) { animation-delay: 320ms; }");
    expect(html).toContain(".hl-shell:nth-child(2) { animation-delay: 410ms; }");
    expect(html).toContain(".hl-shell:nth-child(3) { animation-delay: 500ms; }");
    expect(html).toContain(".hl-shell:nth-child(4) { animation-delay: 590ms; }");
    expect(html).toContain("@media (prefers-reduced-motion: reduce)");

    // Left-to-right sliding-dot chart reveal and scroll-triggered IntersectionObserver wiring
    expect(html).toContain("function prepareSparkRevealDom(");
    expect(html).toContain("function finishSparkReveal(");
    expect(html).toContain("function animateDotSparkReveal(");
    expect(html).toContain("function observeDirectoryRowCharts(");
    expect(html).toContain("new IntersectionObserver(");
    expect(html).toContain("spark-reveal-halo");
    expect(html).toContain("spark-reveal-core");
    expect(html).toContain('svg.querySelector("[data-reveal-group]")');
    expect(html).toContain("slot.clientWidth || svg.clientWidth");
    expect(html).toContain("transition: grid-template-columns 1500ms cubic-bezier(0.37, 0.65, 0.25, 1), gap 1500ms cubic-bezier(0.37, 0.65, 0.25, 1);");
    expect(html).toContain("animateDotSparkReveal(svg, token.sp, resolveSparkColor(token), 60, 16, 0.52, delay, 950);");

    // Strict CSP guarantees: zero inline style/event attributes, zero innerHTML
    const htmlWithoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(htmlWithoutScripts).not.toMatch(/\sstyle\s*=/i);
    expect(htmlWithoutScripts).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toContain("innerHTML");
    expect(html).not.toMatch(/\.style\./);
  });

  it("renders single-wave LED dot-matrix theme transition across /, /token/:mint, and /methodology with strict CSP", async () => {
    const env = makeEnv();
    const routes = ["/", `/token/${SOL_MINT}`, "/methodology"];

    for (const path of routes) {
      const res = await handleRequest(
        new Request(`https://tokens.pennysia.com${path}`),
        env,
      );
      expect(res.status, path).toBe(200);
      const csp = res.headers.get("content-security-policy") ?? "";
      expect(csp, path).not.toContain("unsafe-inline");
      const html = await res.text();

      expect(html, path).not.toContain("@property --vt-r");
      expect(html, path).toContain("@keyframes vtDotWave");
      expect(html, path).toContain("clip-path: circle(");
      expect(html, path).toContain(":root.is-theme-waving::view-transition-new(root)");
      expect(html, path).toContain("animation: vtDotWave 1850ms cubic-bezier(0.35, 0.65, 0.25, 1) forwards;");
      expect(html, path).not.toContain("mask-composite");
      expect(html, path).toContain('id="theme-wave-dyn"');
      expect(html, path).toContain("startViewTransition");
      expect(html, path).toContain("function runSingleDotThemeWave(");
      expect(html, path).toContain("const BAYER4 =");
      expect(html, path).toContain("@keyframes themeIconPop");
      expect(html, path).toContain(".theme-toggle-btn.is-toggling svg");
      expect(html, path).not.toContain("evenodd");

      const htmlWithoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, "");
      expect(htmlWithoutScripts, path).not.toMatch(/\sstyle\s*=/i);
      expect(htmlWithoutScripts, path).not.toMatch(/\son[a-z]+\s*=/i);
      expect(html, path).not.toContain("innerHTML");
      expect(html, path).not.toMatch(/\.style\./);
    }

    // 404 page also keeps strict CSP with single-wave dot theme transition
    const notFoundRes = await handleRequest(
      new Request("https://tokens.pennysia.com/token/not-a-valid-mint"),
      env,
    );
    expect(notFoundRes.status).toBe(404);
    const notFoundHtml = await notFoundRes.text();
    expect(notFoundHtml).toContain("function runSingleDotThemeWave(");
    expect(notFoundHtml).toContain('id="theme-wave-dyn"');
    expect(notFoundHtml).not.toContain("evenodd");
    expect(notFoundHtml).not.toMatch(/\.style\./);

    // Search modal right column and results pane match the root canvas background (--bg)
    const homeRes = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      env,
    );
    const homeHtml = await homeRes.text();
    const browseMainRule = /\.sp-browse-main\s*\{[^}]*\}/.exec(homeHtml);
    const resultsRule = /\.sp-results\s*\{[^}]*\}/.exec(homeHtml);
    expect(browseMainRule).not.toBeNull();
    expect(browseMainRule![0]).toContain("background: var(--bg);");
    expect(resultsRule).not.toBeNull();
    expect(resultsRule![0]).toContain("background: var(--bg);");
  });

  it("includes the 7 DefiLlama institutional Solana stablecoins with issuer classification and keeps Tracked Liquidity label with clarified tooltip", async () => {
    const seedBySym = new Map(getCuratedSeed().map((t) => [t.symbol, t]));
    const expected: Array<{
      symbol: string;
      mint: string;
      issuerId: string;
    }> = [
      { symbol: "SOFID", mint: "APhcqtzE73es3KAGiVksZFMLGwJDiAey5qZKUrQHEHfS", issuerId: "sofi" },
      { symbol: "M", mint: "mzerojk9tg56ebsrEAhfkyc9VgKjTW2zDqp6C5mhjzH", issuerId: "m0" },
      { symbol: "SQUSD", mint: "8D9XrAWLNHYY3skSrpgkcwrr3zTp7Jr5pkiQyjfsiv7t", issuerId: "bridge-xyz" },
      { symbol: "cfUSD", mint: "9Qh5igeYVb9ZC6s6BfNaffycTiNTqv9KhL432LdqyT4Y", issuerId: "brale" },
      { symbol: "USDB", mint: "ENL66PGy8d8j5KNqLtCcg4uidDUac5ibt45wbjH9REzB", issuerId: "bridge-xyz" },
      { symbol: "USDK", mint: "usdkbee86pkLyRmxfFCdkyySpxRb5ndCxVsK2BkRXwX", issuerId: "m0" },
      { symbol: "TAKO", mint: "He1ZD1o5WTUCHz5QoVMSdfhZjyqecVgYK75TUg95rnhL", issuerId: "bridge-xyz" },
    ];

    for (const item of expected) {
      const tok = seedBySym.get(item.symbol);
      expect(tok, item.symbol).toBeDefined();
      expect(tok!.mint, item.symbol).toBe(item.mint);
      expect(tok!.lists, item.symbol).toContain("stablecoins");
      const origin = classifyTokenOrigin({
        mint: tok!.mint,
        symbol: tok!.symbol,
        name: tok!.name,
        lists: tok!.lists,
        sources: ["pennysia"],
        launchpad: null,
      });
      expect(origin.issuer?.id, item.symbol).toBe(item.issuerId);
    }

    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<span>Tracked Liquidity</span>");
    expect(html).not.toContain("Tracked DEX Liquidity");
    expect(html).toContain("Live on-chain pool &amp; venue liquidity");

    // Ensure issuer logos map cleanly for all 4 issuers when tokens are present
    const seededTokens = buildRegistrySnapshot({
      seed: getCuratedSeed(),
      nowMs: 1797852480000,
    }).tokens;
    const brandLogos = buildBrandLogoIndex(seededTokens);
    for (const id of ["sofi", "m0", "bridge-xyz", "brale"]) {
      expect(brandLogos.issuerLogos[id], id).toBeDefined();
    }
    const withLiq = renderShowcaseHtml({
      tokens: seededTokens.map((t, i) =>
        i === 0 ? { ...t, market: { ...t.market, liquidityUsd: 1000 } } : t,
      ),
      nonce: "testnonce",
      updatedAt: 1797852480000,
    });
    expect(withLiq).toContain("excludes idle wallet &amp; exchange supply");
    expect(withLiq).not.toContain("Tracked DEX Liquidity");
  });

  it("caches paid API calls (Jupiter search hits/misses 10m, tokens.xyz 15m, CoinGecko /coins/list 6h & attemptedIds)", async () => {
    clearAllRegistryCaches();
    clearTokensXyzCache();
    clearJupiterVerifiedCache();
    const origFetch = globalThis.fetch;

    try {
      // 1) Jupiter /search hit + negative caching (10m)
      let jupSearchCalls = 0;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("/tokens/v2/search")) {
          jupSearchCalls += 1;
          return new Response(
            JSON.stringify([
              {
                id: SOL_MINT,
                symbol: "SOL",
                name: "Solana",
                decimals: 9,
                usdPrice: 100,
                tags: ["verified"],
              },
            ]),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("[]", { status: 200 });
      });

      const r1 = await fetchJupiterTokensByMints([SOL_MINT, USDC_MINT], {
        apiKey: "jup-test-key",
        nowMs: 1_800_000_000_000,
      });
      expect(r1.has(SOL_MINT)).toBe(true);
      expect(r1.has(USDC_MINT)).toBe(false);
      expect(jupSearchCalls).toBe(1);

      // Second call within 10m hits both positive cache (SOL) and negative cache (USDC)
      const r2 = await fetchJupiterTokensByMints([SOL_MINT, USDC_MINT], {
        apiKey: "jup-test-key",
        nowMs: 1_800_000_300_000,
      });
      expect(r2.has(SOL_MINT)).toBe(true);
      expect(r2.has(USDC_MINT)).toBe(false);
      expect(jupSearchCalls).toBe(1);

      // 2) tokens.xyz 15m cache
      let txyzCalls = 0;
      vi.stubGlobal("fetch", async () => {
        txyzCalls += 1;
        return new Response(
          JSON.stringify({
            tokens: [
              {
                mint: SOL_MINT,
                symbol: "SOL",
                name: "Solana",
                decimals: 9,
                lists: ["majors"],
                priceUsd: 100,
              },
            ],
            hasMore: false,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      });
      const tx1 = await fetchTokensXyzSource({
        apiKey: "txyz-test-key",
        nowMs: 1_800_000_000_000,
      });
      expect(tx1.size).toBe(1);
      expect(txyzCalls).toBe(1);
      const tx2 = await fetchTokensXyzSource({
        apiKey: "txyz-test-key",
        nowMs: 1_800_000_300_000,
      });
      expect(tx2.size).toBe(1);
      expect(txyzCalls).toBe(1);

      // 3) CoinGecko 6h /coins/list cache + stage-2 attemptedIds negative cache
      let cgListCalls = 0;
      let cgStage2Calls = 0;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("/coins/list")) {
          cgListCalls += 1;
          return new Response(
            JSON.stringify([{ id: "solana", platforms: { solana: SOL_MINT } }]),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (u.includes("&ids=")) {
          cgStage2Calls += 1;
          return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
        }
        if (u.includes("/coins/markets")) {
          return new Response(
            JSON.stringify([{ id: "solana", symbol: "sol", name: "Solana", current_price: 100 }]),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("[]", { status: 200 });
      });
      const cg1 = await fetchCoinGeckoSource({ nowMs: 1_800_000_000_000 });
      expect(cgListCalls).toBe(1);
      // 6 minutes later (> 5m markets TTL, < 6h coins/list TTL)
      await fetchCoinGeckoSource({ nowMs: 1_800_000_360_000 });
      expect(cgListCalls).toBe(1);

      const { enrichCoinGeckoMarketsByIds } = await import("./sources/coingecko.js");
      await enrichCoinGeckoMarketsByIds(cg1, ["missing-coin-id"], {
        nowMs: 1_800_000_000_000,
        fetchImpl: globalThis.fetch,
      });
      expect(cgStage2Calls).toBe(1);
      await enrichCoinGeckoMarketsByIds(cg1, ["missing-coin-id"], {
        nowMs: 1_800_000_060_000,
        fetchImpl: globalThis.fetch,
      });
      expect(cgStage2Calls).toBe(1);

      // 4) Jupiter Price v3 batch helper
      let priceCalls = 0;
      const ticks = await fetchJupiterLivePrices([SOL_MINT, USDC_MINT], {
        fetchImpl: async (input) => {
          priceCalls += 1;
          expect(String(input)).toContain("lite-api.jup.ag/price/v3");
          return new Response(
            JSON.stringify({
              [SOL_MINT]: { usdPrice: 123.45, priceChange24h: 2.5 },
              [USDC_MINT]: { usdPrice: 0.9998, priceChange24h: 0.01 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      });
      expect(priceCalls).toBe(1);
      expect(ticks.get(SOL_MINT)).toEqual({ priceUsd: 123.45, change24hPct: 2.5 });
      expect(ticks.get(USDC_MINT)).toEqual({ priceUsd: 0.9998, change24hPct: 0.01 });
    } finally {
      vi.stubGlobal("fetch", origFetch);
      clearAllRegistryCaches();
    }
  });

  it("enforces same-origin HMAC gating on GET /_live/ticks, deduplicates DATA SOURCE filters, and updates /methodology", async () => {
    const env = makeEnv();
    const nowMs = 1_800_000_000_000;
    const validToken = await createLiveTickToken(env.PENNYSIA_TOKENS_API_KEY, nowMs);
    const mockFetch: typeof fetch = async (input) => {
      if (String(input).includes("/price/v3")) {
        return new Response(
          JSON.stringify({
            [SOL_MINT]: { usdPrice: 142.5, priceChange24h: 3.21 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("[]", { status: 200 });
    };

    // Unauth / missing token -> opaque 404
    const noTokenRes = await handleRequest(
      new Request("https://tokens.pennysia.com/_live/ticks", {
        headers: { origin: "https://tokens.pennysia.com", "sec-fetch-site": "same-origin" },
      }),
      env,
      { fetchImpl: mockFetch, nowMs },
    );
    expect(noTokenRes.status).toBe(404);
    expect(noTokenRes.headers.get("access-control-allow-origin")).toBeNull();

    // Cross-site request -> opaque 404 even with valid token
    const crossSiteRes = await handleRequest(
      new Request("https://tokens.pennysia.com/_live/ticks", {
        headers: {
          origin: "https://evil.example.com",
          "sec-fetch-site": "cross-site",
          "x-pennysia-tick-token": validToken,
        },
      }),
      env,
      { fetchImpl: mockFetch, nowMs },
    );
    expect(crossSiteRes.status).toBe(404);

    // Valid same-origin request -> 200 compact ticks, zero CORS headers
    const okRes = await handleRequest(
      new Request(`https://tokens.pennysia.com/_live/ticks?mint=${SOL_MINT}`, {
        headers: {
          referer: "https://tokens.pennysia.com/",
          "sec-fetch-site": "same-origin",
          "x-pennysia-tick-token": validToken,
        },
      }),
      env,
      { fetchImpl: mockFetch, nowMs },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("access-control-allow-origin")).toBeNull();
    const tickBody = (await okRes.json()) as { ticks: Record<string, [number, number | null]> };
    expect(tickBody.ticks[SOL_MINT]).toEqual([142.5, 3.21]);

    // Homepage DATA SOURCE sidebar deduplicated (CoinGecko in, issuer-native Sanctum/Sunrise/Backpack out)
    const homeRes = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      env,
      { fetchImpl: mockFetch, nowMs },
    );
    expect(homeRes.status).toBe(200);
    const homeHtml = await homeRes.text();
    expect(homeHtml).toContain('data-source="coingecko"');
    expect(homeHtml).not.toContain('data-source="sanctum"');
    expect(homeHtml).not.toContain('data-source="sunrise"');
    expect(homeHtml).not.toContain('data-source="backpack"');
    expect(homeHtml).toContain("pollDirectoryTicks");

    // /methodology updated with 15s live price ticks, caching details, and strict CSP
    const methRes = await handleRequest(
      new Request("https://tokens.pennysia.com/methodology"),
      env,
      { fetchImpl: mockFetch, nowMs },
    );
    expect(methRes.status).toBe(200);
    const methCsp = methRes.headers.get("content-security-policy") ?? "";
    expect(methCsp).toContain("connect-src 'self'");
    const methHtml = await methRes.text();
    expect(methHtml).toContain("Every 15 seconds");
    expect(methHtml).toContain("Live Price Ticks");
    expect(methHtml).toContain("/_live/ticks");
    expect(methHtml).toContain("href=\"/?issuer=sanctum\"");
    expect(methHtml).toContain("href=\"/?issuer=sunrise\"");
    expect(methHtml).toContain("href=\"/?issuer=backpack-securities\"");
    expect(methHtml).toContain("href=\"/?source=coingecko\"");
    expect(methHtml).not.toContain("innerHTML");
    expect(methHtml).not.toMatch(/\.style\./);
  });

  it("enforces official-only social links, CoinGecko profile extraction, and token detail icon buttons", async () => {
    // 1. Official URL validators
    expect(isSafeWebsiteUrl("https://solana.com/")).toBe(true);
    expect(isSafeWebsiteUrl("https://pump.fun/board")).toBe(true);
    expect(isSafeWebsiteUrl("https://x.com/i/communities/123")).toBe(false);
    expect(isSafeWebsiteUrl("https://twitter.com/solana")).toBe(false);
    expect(isSafeWebsiteUrl("https://t.me/solana")).toBe(false);
    expect(isSafeWebsiteUrl("https://discord.gg/solana")).toBe(false);
    expect(isSafeWebsiteUrl("https://dexscreener.com/solana/abc")).toBe(false);
    expect(isSafeWebsiteUrl("https://solscan.io/token/abc")).toBe(false);
    expect(isSafeWebsiteUrl("https://pump.fun/coin/abc")).toBe(false);

    expect(normalizeOfficialTwitterUrl("solana")).toBe("https://x.com/solana");
    expect(normalizeOfficialTwitterUrl("@JupiterExchange")).toBe("https://x.com/JupiterExchange");
    expect(normalizeOfficialTwitterUrl("https://twitter.com/circle/")).toBe("https://x.com/circle");
    expect(normalizeOfficialTwitterUrl("https://x.com/foo/status/123")).toBeNull();
    expect(normalizeOfficialTwitterUrl("https://x.com/i/communities/123")).toBeNull();
    expect(normalizeOfficialTwitterUrl("https://x.com/search?q=sol")).toBeNull();
    expect(normalizeOfficialTwitterUrl("https://evil.example/solana")).toBeNull();

    expect(normalizeOfficialTelegramUrl("maplefinance")).toBe("https://t.me/maplefinance");
    expect(normalizeOfficialTelegramUrl("https://telegram.me/raydiumprotocol")).toBe("https://t.me/raydiumprotocol");
    expect(normalizeOfficialTelegramUrl("https://t.me/+invitehash")).toBeNull();
    expect(normalizeOfficialTelegramUrl("https://t.me/s/channel")).toBeNull();
    expect(normalizeOfficialTelegramUrl("https://t.me/joinchat/abc")).toBeNull();

    expect(normalizeOfficialDiscordUrl("https://discord.gg/jup")).toBe("https://discord.gg/jup");
    expect(normalizeOfficialDiscordUrl("https://www.discord.com/invite/solana/")).toBe("https://discord.com/invite/solana");
    expect(normalizeOfficialDiscordUrl("https://discord.com/channels/123/456")).toBeNull();
    expect(normalizeOfficialDiscordUrl("https://evil.example/invite/solana")).toBeNull();

    expect(normalizeOfficialGithubUrl("https://github.com/solana-labs/solana")).toBe("https://github.com/solana-labs/solana");
    expect(normalizeOfficialGithubUrl("https://www.github.com/jup-ag/")).toBe("https://github.com/jup-ag");
    expect(normalizeOfficialGithubUrl("https://github.com/org/repo/issues")).toBeNull();
    expect(normalizeOfficialGithubUrl("https://github.com/org/repo?tab=readme")).toBeNull();

    // 2. CoinGecko profile extraction skips social homepage & pulls Discord/GitHub
    const profile = await fetchCoinGeckoTokenProfile("jupiter-exchange-solana", {
      bypassCache: true,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            description: { en: "<p>Jupiter DEX aggregator.</p>" },
            links: {
              homepage: ["https://x.com/JupiterExchange", "https://jup.ag/"],
              twitter_screen_name: "JupiterExchange",
              telegram_channel_identifier: "jup_marketing",
              chat_url: ["https://station.jup.ag/blog/", "https://discord.com/invite/jup"],
              repos_url: {
                github: ["https://github.com/jup-ag"],
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as typeof fetch,
    });
    expect(profile).toEqual({
      description: "Jupiter DEX aggregator.",
      website: "https://jup.ag/",
      twitter: "https://x.com/JupiterExchange",
      telegram: "https://t.me/jup_marketing",
      discord: "https://discord.com/invite/jup",
      github: "https://github.com/jup-ag",
    });

    // 3. Registry & token detail never surface untrusted Jupiter/Launchpad socials or spoofed websites
    const spoofMint = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
    const jupMap = new Map([
      [
        spoofMint,
        {
          mint: spoofMint,
          symbol: "BONK",
          name: "Bonk",
          decimals: 5,
          program: "spl-token" as const,
          logoUrl: "https://coin-images.coingecko.com/coins/images/28600/large/bonk.jpg",
          website: "https://x.com/i/communities/999",
          twitter: "https://x.com/spoofed_bonk_scam",
          telegram: "https://t.me/spoofed_bonk_scam",
          priceUsd: 0.00002,
          change24hPct: null,
          volume24hUsd: null,
          marketCapUsd: 1_000_000_000,
          fdvUsd: 1_000_000_000,
          liquidityUsd: 5_000_000,
          circulatingSupply: null,
          totalSupply: null,
          holders: 500_000,
          organicScore: 90,
          mintAuthorityRevoked: true,
          freezeAuthorityRevoked: true,
          tags: ["verified"],
        },
      ],
    ]);
    const snap = buildRegistrySnapshot({
      seed: getCuratedSeed(),
      jupiter: jupMap,
      nowMs: 1_797_800_000_000,
    });
    const bonk = snap.tokens.find((t) => t.mint === spoofMint)!;
    expect(bonk.socials).toBeNull();
    expect(bonk.website).not.toContain("x.com");

    const sol = snap.tokens.find((t) => t.mint === SOL_MINT)!;
    expect(sol.socials?.twitter).toBe("https://x.com/solana");
    expect(sol.socials?.discord).toBe("https://discord.com/invite/solana");
    expect(sol.socials?.github).toBe("https://github.com/solana-labs/solana");

    // 4. Token detail renders Solscan + CoinGecko + Website + X + Telegram + Discord + GitHub
    const jupToken = snap.tokens.find(
      (t) => t.mint === "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    )!;
    const jupHtml = renderTokenDetailHtml({
      token: jupToken,
      profile,
      updatedAt: 1_797_800_000_000,
      nonce: "testnonce123",
    });
    expect(jupHtml).toContain('href="https://www.coingecko.com/en/coins/jupiter-exchange-solana"');
    expect(jupHtml).toContain('title="View on CoinGecko"');
    expect(jupHtml).toContain('href="https://jup.ag/"');
    expect(jupHtml).toContain('href="https://x.com/JupiterExchange"');
    expect(jupHtml).toContain('href="https://t.me/jup_marketing"');
    expect(jupHtml).toContain('href="https://discord.com/invite/jup"');
    expect(jupHtml).toContain('href="https://github.com/jup-ag"');
    expect(jupHtml).toContain('title="Official website"');

    // 5. Omits CoinGecko icon when coingeckoId is null and rejects spoofed socials passed on token
    const noCgHtml = renderTokenDetailHtml({
      token: {
        ...bonk,
        coingeckoId: null,
        website: "https://x.com/i/communities/999",
        socials: {
          twitter: "https://x.com/foo/status/123",
          telegram: "https://t.me/+badinvite",
          discord: "https://evil.example/invite/abc",
          github: "https://github.com/org/repo/issues",
        },
      },
      profile: null,
      updatedAt: 1_797_800_000_000,
      nonce: "testnonce456",
    });
    expect(noCgHtml).not.toContain('title="View on CoinGecko"');
    expect(noCgHtml).not.toContain("coingecko.com/en/coins/");
    expect(noCgHtml).not.toContain("communities/999");
    expect(noCgHtml).not.toContain("/status/123");
    expect(noCgHtml).not.toContain("+badinvite");
    expect(noCgHtml).not.toContain("evil.example");
    expect(noCgHtml).not.toContain("/issues");
  });

  it("renders circular Pennysia brand icon, slower wave/sidebar transitions, synced live dot & volume bars", async () => {
    // 1. Smooth circular Pennysia brand icon everywhere (no squircle favicon.svg)
    expect(BRAND_ICON_SVGS.pennysia).toContain('<circle cx="9" cy="9" r="8.6"');
    const pennysiaHtml = renderBrandLogoHtml("pennysia", "Pennysia Curated", null, 18);
    expect(pennysiaHtml).toContain('<circle cx="9" cy="9" r="8.6"');
    expect(pennysiaHtml).not.toContain("/favicon.svg");

    const env = makeEnv();
    const homeRes = await handleRequest(new Request("https://tokens.pennysia.com/"), env);
    expect(homeRes.status).toBe(200);
    const homeHtml = await homeRes.text();
    expect(homeHtml).toContain("animation: vtDotWave 1850ms cubic-bezier(0.35, 0.65, 0.25, 1) forwards;");
    expect(homeHtml).toContain("1500ms cubic-bezier(0.37, 0.65, 0.25, 1)");
    expect(homeHtml).toContain('data-source="pennysia"');
    expect(homeHtml).not.toContain('fav.src = "/favicon.svg"');

    // 2. fetchJupiterChartWithVolume parses real closes, volume, and dirs
    const jupVolSeries = await fetchJupiterChartWithVolume(SOL_MINT, "7d", {
      bypassCache: true,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            candles: [
              { open: 140, close: 142, volume: 100000 },
              { open: 142, close: 141, volume: 250000 },
              { open: 141, close: 143, volume: 180000 },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as typeof fetch,
    });
    expect(jupVolSeries).toEqual({
      closes: [142, 141, 143],
      volumes: [100000, 250000, 180000],
      dirs: [1, -1, 1],
    });

    const jupZeroVol = await fetchJupiterChartWithVolume(SOL_MINT, "7d", {
      bypassCache: true,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            candles: [
              { open: 10, close: 11, volume: 0 },
              { open: 11, close: 10.5, volume: 0 },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as typeof fetch,
    });
    expect(jupZeroVol?.volumes).toBeNull();

    // 3. fetchCoinGeckoMarketChartVolume parses total_volumes strictly in-memory
    const cgVol = await fetchCoinGeckoMarketChartVolume("solana", 7, {
      bypassCache: true,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            prices: [
              [1000, 140],
              [2000, 142],
              [3000, 141],
            ],
            total_volumes: [
              [1000, 1000000],
              [2000, 1500000],
              [3000, 1200000],
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as typeof fetch,
    });
    expect(cgVol?.rollingSubDay).toBe(true);
    expect(cgVol?.volumes.length).toBe(3);
    expect(cgVol?.dirs).toEqual([0, 1, -1]);

    // 4. Token detail syncs hero price & chart pill, renders pulsing live dot & volume bars
    const snap = buildRegistrySnapshot({
      seed: getCuratedSeed(),
      nowMs: 1_797_800_000_000,
    });
    const solTok = snap.tokens.find((t) => t.mint === SOL_MINT)!;
    const syncedDetail = renderTokenDetailHtml({
      token: {
        ...solTok,
        market: {
          ...solTok.market,
          priceUsd: 145.25,
          change24hPct: 2.5,
          sparkline7d: [140, 141, 142, 143],
        },
      },
      volume7d: [120000, 240000, 180000, 310000],
      volumeDir7d: [1, -1, 1, 1],
      updatedAt: 1_797_800_000_000,
      nonce: "volnonce1",
    });
    expect(syncedDetail).toContain('id="price-hero-display" class="price-hero tnum">$145.25</span>');
    expect(syncedDetail).toContain('id="chart-pill-text"');
    expect(syncedDetail).toContain(">$145.25</text>");
    expect(syncedDetail).toContain('id="detail-dot-end-ring"');
    expect(syncedDetail).toContain('id="detail-dot-end-halo"');
    expect(syncedDetail).toContain('id="detail-dot-end-core"');
    expect(syncedDetail).toContain("@keyframes liveDotRingPulse");
    expect(syncedDetail).toContain("@keyframes liveDotCoreBlink");
    expect(syncedDetail).toContain("applyLivePriceTick");
    expect(syncedDetail).toContain('id="chart-vol-bars"');
    expect(syncedDetail).toContain('data-vol-idx="0"');
    expect(syncedDetail).not.toContain('id="chart-vol-floor" x1="8" y1="233" x2="636" y2="233" stroke="var(--chart-grid)" stroke-opacity="0.5" stroke-width="1" vector-effect="non-scaling-stroke" hidden');
    expect(syncedDetail).toContain('<circle cx="9" cy="9" r="8.6"');
    const detailNoScripts = syncedDetail.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(detailNoScripts).not.toMatch(/\sstyle\s*=/i);
    expect(syncedDetail).not.toContain("innerHTML");
    expect(syncedDetail).not.toMatch(/\.style\./);

    // 5. Fails closed cleanly (hides volume floor & bars) when volume7d is absent
    const noVolDetail = renderTokenDetailHtml({
      token: {
        ...solTok,
        market: { ...solTok.market, priceUsd: 145.25, sparkline7d: [140, 141, 142] },
      },
      volume7d: null,
      updatedAt: 1_797_800_000_000,
      nonce: "volnonce2",
    });
    expect(noVolDetail).toContain('vector-effect="non-scaling-stroke" hidden/>');
    expect(noVolDetail).not.toContain('data-vol-idx="0"');
  });

  it("keeps SEO meta descriptions and JSON-LD descriptions evergreen without dynamic counts or prices", async () => {
    const { renderMethodologyHtml } = await import("./methodology.js");
    const snap = buildRegistrySnapshot({
      seed: getCuratedSeed(),
      nowMs: 1_797_800_000_000,
    });
    const solTok = snap.tokens.find((t) => t.mint === SOL_MINT)!;

    const pages = [
      {
        route: "/",
        html: renderShowcaseHtml({
          tokens: snap.tokens,
          sourcesActive: snap.sourcesActive,
          updatedAt: 1_797_800_000_000,
          nonce: "seo-nonce-home",
        }),
      },
      {
        route: "/methodology",
        html: renderMethodologyHtml({
          snapshot: {
            ...snap,
            updatedAt: 1_797_800_000_000,
          },
          publicTokens: snap.tokens as unknown as Parameters<
            typeof renderMethodologyHtml
          >[0]["publicTokens"],
          nonce: "seo-nonce-meth",
        }),
      },
      {
        route: `/token/${SOL_MINT}`,
        html: renderTokenDetailHtml({
          token: {
            ...solTok,
            market: {
              ...solTok.market,
              priceUsd: 145.25,
            },
          },
          updatedAt: 1_797_800_000_000,
          nonce: "seo-nonce-sol",
        }),
      },
    ];

    for (const { route, html } of pages) {
      const metaDesc = html.match(/<meta name="description" content="([^"]*)"/i)?.[1] ?? "";
      const ogDesc = html.match(/<meta property="og:description" content="([^"]*)"/i)?.[1] ?? "";
      const twDesc = html.match(/<meta name="twitter:description" content="([^"]*)"/i)?.[1] ?? "";
      const ldMatch = html.match(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i)?.[1] ?? "";
      const ldParsed = JSON.parse(ldMatch) as { description?: string };
      const descriptions = [metaDesc, ogDesc, twDesc];
      if (ldParsed.description) {
        descriptions.push(ldParsed.description);
      }

      expect(metaDesc.length, `${route} meta description`).toBeGreaterThan(20);
      expect(ogDesc, `${route} og:description`).toBe(metaDesc);
      expect(twDesc, `${route} twitter:description`).toBe(metaDesc);

      for (const desc of descriptions) {
        expect(desc, `${route} no asset count`).not.toMatch(/\d+\+?\s*assets/i);
        expect(desc, `${route} no source count`).not.toMatch(/across\s+\d+/i);
        expect(desc, `${route} no N-source`).not.toMatch(/\d+-source/i);
        expect(desc, `${route} no spot price`).not.toMatch(/Spot price \$/i);
        expect(desc, `${route} no dollar figure`).not.toMatch(/\$\d/);
      }
    }
  });

  it("keeps GET / HTML under Signal's 2 MiB preview limit with deferred catalog hydration, og:image:type, and HMAC-gated GET /_live/catalog", async () => {
    const nowMs = 1_797_800_000_000;
    const snap = buildRegistrySnapshot({
      seed: getCuratedSeed(),
      nowMs,
    });
    const baseTok = snap.tokens.find((t) => t.mint === SOL_MINT)!;
    const synthTokens: RegistryToken[] = [];
    for (let i = 0; i < 2500; i += 1) {
      synthTokens.push({
        ...baseTok,
        mint: `SynthMint${String(i).padStart(34, "A")}`,
        symbol: `SYN${i}`,
        name: `Synthetic Token ${i}`,
        market: {
          ...baseTok.market,
          priceUsd: 1.2345678901234 + i * 0.0001,
          change24hPct: (i % 20) - 10 + 0.123456,
          volume24hUsd: 100_000 + i * 10,
          liquidityUsd: 50_000 + i * 5,
          sparkline7d: Array.from({ length: 84 }, (_, j) => 1 + j * 0.0123456789),
        },
      });
    }

    const tickToken = await createLiveTickToken("test-signal-secret-key-123456", nowMs);
    const largeHtml = renderShowcaseHtml({
      tokens: synthTokens,
      sourcesActive: snap.sourcesActive,
      updatedAt: nowMs,
      nonce: "signal-nonce-1",
      tickToken,
    });

    const byteSize = Buffer.byteLength(largeHtml, "utf8");
    expect(byteSize).toBeLessThan(1_200_000);
    expect(largeHtml).toContain('<meta property="og:image:type" content="image/jpeg" />');
    expect(largeHtml).toContain('"catalogDeferred":true');
    expect(largeHtml).toContain('"totalTokens":2500');

    const dataMatch = largeHtml.match(
      /<script type="application\/json" id="directory-data"[^>]*>([\s\S]*?)<\/script>/,
    );
    expect(dataMatch).not.toBeNull();
    const parsedData = JSON.parse(dataMatch![1]!) as {
      tokens: Array<{ m: string; sp: number[] | null; pr: number | null }>;
      catalogDeferred: boolean;
      totalTokens: number;
    };
    expect(parsedData.catalogDeferred).toBe(true);
    expect(parsedData.totalTokens).toBe(2500);
    // Only top 50 rows + up to 4 highlight cards are inlined
    expect(parsedData.tokens.length).toBeLessThanOrEqual(54);
    expect(parsedData.tokens.length).toBeGreaterThanOrEqual(50);

    // Inline script compiles cleanly with zero innerHTML / .style. / inline style=
    const execScript = largeHtml.match(/<script nonce="signal-nonce-1">([\s\S]*?)<\/script>/);
    expect(execScript).not.toBeNull();
    expect(() => new Function(execScript![1]!)).not.toThrow();
    const noScripts = largeHtml.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(noScripts).not.toMatch(/\sstyle\s*=/i);
    expect(largeHtml).not.toContain("innerHTML");
    expect(largeHtml).not.toMatch(/\.style\./);

    // GET /_live/catalog enforces exact same-origin + HMAC gating
    const env = makeEnv({ PENNYSIA_TOKENS_API_KEY: "test-signal-secret-key-123456" });
    const reqNoToken = new Request("https://tokens.pennysia.com/_live/catalog", {
      headers: {
        referer: "https://tokens.pennysia.com/",
        "sec-fetch-site": "same-origin",
      },
    });
    expect((await handleRequest(reqNoToken, env, { nowMs })).status).toBe(404);

    const reqCrossOrigin = new Request("https://tokens.pennysia.com/_live/catalog", {
      headers: {
        referer: "https://evil.example/",
        "sec-fetch-site": "cross-site",
        "x-pennysia-tick-token": tickToken,
      },
    });
    expect((await handleRequest(reqCrossOrigin, env, { nowMs })).status).toBe(404);

    const reqValid = new Request("https://tokens.pennysia.com/_live/catalog", {
      headers: {
        referer: "https://tokens.pennysia.com/",
        "sec-fetch-site": "same-origin",
        "x-pennysia-tick-token": tickToken,
      },
    });
    const resValid = await handleRequest(reqValid, env, {
      nowMs,
      fetchImpl: createMultiSourceFixtureFetch(),
    });
    expect(resValid.status).toBe(200);
    expect(resValid.headers.get("access-control-allow-origin")).toBeNull();
    const catBody = (await resValid.json()) as {
      tokens: Array<{ m: string; s: string; sp: number[] | null }>;
    };
    expect(Array.isArray(catBody.tokens)).toBe(true);
    expect(catBody.tokens.length).toBeGreaterThan(0);
    expect(catBody.tokens.some((t) => t.m === SOL_MINT)).toBe(true);
  });
});
