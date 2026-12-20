import { describe, expect, it } from "vitest";
import rawCuratedData from "../data/curated.json";
import {
  buildRegistrySnapshot,
  fetchJupiterVerifiedMints,
  getCuratedSeed,
} from "./registry.js";
import {
  isSafeHttpsUrl,
  isValidSolanaMint,
  type PrivateRegistryResponse,
  type RegistryToken,
  validateCuratedSeedToken,
  type WorkerEnv,
} from "./types.js";
import PennysiaTokensWorker, { handleRequest } from "./worker.js";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
// Valid 32-byte Base58 Solana addresses not in data/curated.json:
const LIVE_NEW_MINT = "11111111111111111111111111111112";
const SCAM_MINT = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

const TEST_API_KEY = "test-pennysia-tokens-api-key-9f4c2b8a";
const TEST_ADMIN_TOKEN = "test-pennysia-admin-token-4d7e1c3f";

function createMemoryKv(): KVNamespace {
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

  return kv as unknown as KVNamespace;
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

describe("data/curated.json integrity", () => {
  it("contains 69 unique, strictly valid canonical Solana mainnet mints", () => {
    expect(Array.isArray(rawCuratedData)).toBe(true);
    expect(rawCuratedData.length).toBe(69);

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

    expect(getCuratedSeed().length).toBe(69);
  });

  it("rejects non-Solana addresses and unsafe URLs", () => {
    expect(isValidSolanaMint("not-a-mint")).toBe(false);
    expect(isValidSolanaMint("0x1234567890abcdef")).toBe(false);
    expect(isValidSolanaMint("0OIl".repeat(10))).toBe(false);
    expect(isValidSolanaMint(SOL_MINT)).toBe(true);
    expect(isValidSolanaMint(LIVE_NEW_MINT)).toBe(true);

    expect(isSafeHttpsUrl("http://example.com/logo.png")).toBe(false);
    expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsUrl("https://user:pass@example.com/logo.png")).toBe(false);
    expect(isSafeHttpsUrl("https://cdn.example.com/logo.png")).toBe(true);
  });
});

describe("strictly private API authentication & fail-closed 404s", () => {
  it("returns opaque 404 when PENNYSIA_TOKENS_API_KEY is unconfigured", async () => {
    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
      makeEnv({ PENNYSIA_TOKENS_API_KEY: undefined }),
    );
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Not Found");
  });

  it("returns opaque 404 when PENNYSIA_TOKENS_API_KEY is blank", async () => {
    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: "Bearer   " },
      }),
      makeEnv({ PENNYSIA_TOKENS_API_KEY: "   " }),
    );
    expect(res.status).toBe(404);
  });

  it("returns opaque 404 when Authorization header is missing or invalid", async () => {
    const env = makeEnv();

    const missing = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens"),
      env,
    );
    expect(missing.status).toBe(404);

    const wrongToken = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: "Bearer wrong-token" },
      }),
      env,
    );
    expect(wrongToken.status).toBe(404);

    const wrongScheme = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Basic ${TEST_API_KEY}` },
      }),
      env,
    );
    expect(wrongScheme.status).toBe(404);

    // Admin token cannot access the private tokens endpoint
    const crossSecret = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_ADMIN_TOKEN}` },
      }),
      env,
    );
    expect(crossSecret.status).toBe(404);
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
    const kv = createMemoryKv();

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

describe("private registry API contract & WorkerEntrypoint RPC", () => {
  it("returns the exact PrivateRegistryResponse contract with a valid Bearer token", async () => {
    const env = makeEnv();
    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    const body = (await res.json()) as PrivateRegistryResponse;
    expect(Object.keys(body).sort()).toEqual([
      "blockedMints",
      "tokens",
      "updatedAt",
      "verifiedMints",
    ]);
    expect(body.updatedAt).toBe(1797724800000);
    expect(body.tokens).toHaveLength(69);
    expect(body.verifiedMints).toHaveLength(69);
    expect(body.blockedMints).toEqual([]);

    const sol = body.tokens.find((t) => t.mint === SOL_MINT);
    expect(sol).toBeDefined();
    expect(Object.keys(sol as RegistryToken).sort()).toEqual([
      "coingeckoId",
      "decimals",
      "lists",
      "logoUrl",
      "mint",
      "name",
      "notes",
      "program",
      "sources",
      "status",
      "symbol",
      "website",
    ]);
    expect(sol).toMatchObject({
      mint: SOL_MINT,
      symbol: "SOL",
      name: "Solana",
      decimals: 9,
      program: "spl-token",
      status: "verified",
      lists: ["majors", "perps"],
      sources: ["pennysia"],
      coingeckoId: "solana",
      website: null,
      notes: null,
    });
  });

  it("exposes getPrivateRegistry() RPC on WorkerEntrypoint matching the HTTP payload", async () => {
    const env = makeEnv();
    const worker = new PennysiaTokensWorker(createFakeExecutionContext(), env);

    const rpcPayload = await worker.getPrivateRegistry();
    expect(rpcPayload.tokens).toHaveLength(69);
    expect(rpcPayload.verifiedMints).toContain(SOL_MINT);
    expect(rpcPayload.blockedMints).toEqual([]);

    const httpRes = await worker.fetch(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
    );
    expect(httpRes.status).toBe(200);
    expect(await httpRes.json()).toEqual(rpcPayload);
  });

  it("serves minimal /health check without leaking tokens or secrets", async () => {
    const env = makeEnv();
    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/health"),
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({ ok: true, count: 69 });
  });
});

describe("admin KV overrides & strict precedence (blocked > override > curated.json)", () => {
  it("supports live add, recategorize, block, and delete via /private/v1/overrides", async () => {
    const kv = createMemoryKv();
    const env = makeEnv({ OVERRIDES_KV: kv });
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
          notes: "Added via live KV override",
        }),
      }),
      env,
    );
    expect(addRes.status).toBe(200);

    // 2. Recategorize an existing curated token (USDC)
    const recatRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          mint: USDC_MINT,
          status: "verified",
          lists: ["majors", "stablecoins", "defi"],
          notes: "Expanded into DeFi list",
        }),
      }),
      env,
    );
    expect(recatRes.status).toBe(200);

    // 3. Block an existing curated token (SOL) and an unknown scam mint
    const blockSolRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          mint: SOL_MINT,
          status: "blocked",
          notes: "Emergency test block",
        }),
      }),
      env,
    );
    expect(blockSolRes.status).toBe(200);

    const blockScamRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          mint: SCAM_MINT,
          status: "blocked",
        }),
      }),
      env,
    );
    expect(blockScamRes.status).toBe(200);

    // Verify GET /private/v1/overrides lists all 4 overrides
    const listRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        headers: { authorization: `Bearer ${TEST_ADMIN_TOKEN}` },
      }),
      env,
    );
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as { count: number };
    expect(listed.count).toBe(4);

    // Verify private API reflects all overrides with strict precedence
    const privateRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
      env,
    );
    const snapshot = (await privateRes.json()) as PrivateRegistryResponse;

    // 69 curated + 1 new live token (unknown scam mint has no metadata so only in blockedMints)
    expect(snapshot.tokens).toHaveLength(70);
    expect(snapshot.blockedMints).toEqual([SCAM_MINT, SOL_MINT].sort());
    expect(snapshot.verifiedMints).not.toContain(SOL_MINT);
    expect(snapshot.verifiedMints).not.toContain(SCAM_MINT);
    expect(snapshot.verifiedMints).toContain(LIVE_NEW_MINT);
    expect(snapshot.verifiedMints).toHaveLength(69); // 69 - 1 blocked SOL + 1 added PENNY

    const solToken = snapshot.tokens.find((t) => t.mint === SOL_MINT);
    expect(solToken?.status).toBe("blocked");
    expect(solToken?.sources).toEqual(["pennysia", "kv-override"]);

    const usdcToken = snapshot.tokens.find((t) => t.mint === USDC_MINT);
    expect(usdcToken?.lists).toEqual(["majors", "stablecoins", "defi"]);
    expect(usdcToken?.sources).toEqual(["pennysia", "kv-override"]);

    const liveToken = snapshot.tokens.find((t) => t.mint === LIVE_NEW_MINT);
    expect(liveToken?.sources).toEqual(["kv-override"]);
    expect(liveToken?.program).toBe("token-2022");

    // Verify blocked SOL is hidden from public showcase
    const showcaseRes = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      env,
    );
    const showcaseHtml = await showcaseRes.text();
    expect(showcaseHtml).not.toContain(SOL_MINT);
    expect(showcaseHtml).toContain(LIVE_NEW_MINT);

    // 4. Delete SOL block override -> restores SOL back to verified curated.json state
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
    expect(await delRes.json()).toEqual({
      ok: true,
      mint: SOL_MINT,
      deleted: true,
    });

    const restoredRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/tokens", {
        headers: { authorization: `Bearer ${TEST_API_KEY}` },
      }),
      env,
    );
    const restored = (await restoredRes.json()) as PrivateRegistryResponse;
    expect(restored.verifiedMints).toContain(SOL_MINT);
    expect(restored.blockedMints).toEqual([SCAM_MINT]);
  });

  it("enforces blocked > Jupiter Verified enrichment and fails closed on upstream error", async () => {
    const snapshot = buildRegistrySnapshot({
      overrides: [
        {
          mint: SOL_MINT,
          status: "blocked",
          updatedAt: 1797729999000,
        },
      ],
      jupiterVerifiedMints: new Set([SOL_MINT, USDC_MINT, LIVE_NEW_MINT]),
    });

    // SOL remains blocked and does not gain jupiter-verified provenance
    const sol = snapshot.tokens.find((t) => t.mint === SOL_MINT);
    expect(sol?.status).toBe("blocked");
    expect(sol?.sources).not.toContain("jupiter-verified");
    expect(snapshot.blockedMints).toContain(SOL_MINT);
    expect(snapshot.verifiedMints).not.toContain(SOL_MINT);

    // USDC gains jupiter-verified provenance
    const usdc = snapshot.tokens.find((t) => t.mint === USDC_MINT);
    expect(usdc?.sources).toEqual(["pennysia", "jupiter-verified"]);

    // Upstream unknown mint is never auto-added
    expect(snapshot.tokens.find((t) => t.mint === LIVE_NEW_MINT)).toBeUndefined();

    // Upstream fetch failure returns explicit error result (never synthesizes)
    const failedFetch: typeof fetch = async () =>
      new Response("Upstream down", { status: 503 });
    const jupResult = await fetchJupiterVerifiedMints(failedFetch);
    expect(jupResult.ok).toBe(false);
  });

  it("returns 503 when admin KV is unbound and 400 on invalid override payloads", async () => {
    const unboundRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        headers: { authorization: `Bearer ${TEST_ADMIN_TOKEN}` },
      }),
      makeEnv({ OVERRIDES_KV: undefined }),
    );
    expect(unboundRes.status).toBe(503);

    const kv = createMemoryKv();
    const badRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: {
          authorization: `Bearer ${TEST_ADMIN_TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ mint: "not-base58", status: "verified" }),
      }),
      makeEnv({ OVERRIDES_KV: kv }),
    );
    expect(badRes.status).toBe(400);
  });
});

describe("public SSR showcase (GET /)", () => {
  it("renders clean HTML with strict rotating nonce CSP and never leaks secrets or private routes", async () => {
    const env = makeEnv();

    const res1 = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      env,
    );
    const res2 = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      env,
    );

    expect(res1.status).toBe(200);
    expect(res1.headers.get("content-type")).toBe("text/html; charset=utf-8");

    const csp1 = res1.headers.get("content-security-policy") ?? "";
    const csp2 = res2.headers.get("content-security-policy") ?? "";

    const nonceMatch1 = /script-src 'nonce-([^']+)'/.exec(csp1);
    const nonceMatch2 = /script-src 'nonce-([^']+)'/.exec(csp2);
    expect(nonceMatch1?.[1]).toBeTruthy();
    expect(nonceMatch2?.[1]).toBeTruthy();
    expect(nonceMatch1?.[1]).not.toBe(nonceMatch2?.[1]);

    // Strict CSP: zero unsafe-inline, zero outbound connect
    expect(csp1).not.toContain("unsafe-inline");
    expect(csp1).not.toContain("unsafe-eval");
    expect(csp1).toContain("connect-src 'none'");
    expect(csp1).toContain(`style-src 'nonce-${nonceMatch1?.[1]}'`);

    const html = await res1.text();
    const nonce = nonceMatch1?.[1] ?? "";
    expect(html).toContain(`<script nonce="${nonce}">`);
    expect(html).toContain(`<style nonce="${nonce}">`);

    // Renders curated tokens, categories, copyable mints, and Pennysia trade links
    expect(html).toContain("Curated Solana Token Registry");
    expect(html).toContain(`data-copy-mint="${SOL_MINT}"`);
    expect(html).toContain("https://upb.pennysia.com/t/SOL");
    expect(html).toContain("https://upb.pennysia.com/t/USDC");
    expect(html).toContain("Trade on Pennysia");

    // Never leaks secrets or private routes
    expect(html).not.toContain(TEST_API_KEY);
    expect(html).not.toContain(TEST_ADMIN_TOKEN);
    expect(html).not.toContain("/private/v1/");
    expect(html).not.toContain("PENNYSIA_TOKENS_API_KEY");
    expect(html).not.toContain("ADMIN_TOKEN");
  });

  it("HTML-escapes untrusted characters from live overrides cleanly", async () => {
    const kv = createMemoryKv();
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

    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/"),
      env,
    );
    const html = await res.text();
    expect(html).not.toContain('<img src=x onerror="alert(1)">');
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});
