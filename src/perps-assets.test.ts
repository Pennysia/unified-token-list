import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getPerpsAssetsPayload } from "./perps-assets.js";
import { isValidSolanaMint, type WorkerEnv } from "./types.js";
import { handleRequest } from "./worker.js";

const VALID_CATEGORIES = new Set(["crypto", "stocks", "commodities", "fx", "indices"]);
const VALID_FLAGS = new Set(["eu", "gb", "jp", "ch", "au", "ca", "mx", "nz", "kr", "us"]);
const PUBLIC_PERPS_DIR = resolve(import.meta.dirname, "../public/perps");

describe("Perps Assets SSOT (/private/v1/perps/assets)", () => {
  it("validates every alias target, category, logo host, SVG asset, dual FX flags, and spotMint", () => {
    const payload = getPerpsAssetsPayload();
    expect(payload.schemaVersion).toBe(1);
    expect(payload.count).toBeGreaterThan(220);
    expect(Object.keys(payload.aliases).length).toBeGreaterThan(25);

    for (const [raw, alias] of Object.entries(payload.aliases)) {
      expect(raw).toMatch(/^[A-Z0-9]{1,16}$/);
      expect(alias.key).toMatch(/^[A-Z0-9]{1,16}$/);
      expect([1, 1000]).toContain(alias.mult);
    }

    for (const [sym, entry] of Object.entries(payload.assets)) {
      expect(entry.symbol).toBe(sym);
      expect(entry.name.trim().length).toBeGreaterThan(0);
      expect(VALID_CATEGORIES.has(entry.category)).toBe(true);
      if (entry.logoUrl !== null) {
        const isCg = entry.logoUrl.startsWith("https://coin-images.coingecko.com/");
        const isSelf = entry.logoUrl.startsWith("https://tokens.pennysia.com/perps/");
        expect(isCg || isSelf).toBe(true);
        if (isSelf) {
          const filename = entry.logoUrl.slice("https://tokens.pennysia.com/perps/".length);
          expect(existsSync(resolve(PUBLIC_PERPS_DIR, filename))).toBe(true);
        }
      }
      if (entry.emblem?.flag !== undefined) {
        expect(VALID_FLAGS.has(entry.emblem.flag)).toBe(true);
      }
      if (entry.emblem?.quoteFlag !== undefined) {
        expect(VALID_FLAGS.has(entry.emblem.quoteFlag)).toBe(true);
      }
      if (entry.category === "fx") {
        expect(entry.emblem?.flag).toBeDefined();
        expect(entry.emblem?.quoteFlag).toBeDefined();
      }
      if (entry.spotMint !== undefined) {
        expect(isValidSolanaMint(entry.spotMint)).toBe(true);
      }
    }

    // Key invariants: MetaDAO & canonical Spot mint links, scale-distinct SPY/US500, stacked FX flags
    expect(payload.assets["METADAO"]?.spotMint).toBe(
      "METAwkXcqyXKy1AtsSgJ8JiUHwGCafnZL38n3vYmeta",
    );
    expect(payload.assets["BTC"]?.spotMint).toBe(
      "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",
    );
    expect(payload.assets["ETH"]?.spotMint).toBe(
      "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
    );
    expect(payload.assets["NVDA"]?.spotMint).toBe(
      "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    );
    expect(payload.assets["XAU"]?.spotMint).toBe(
      "AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P",
    );
    expect(payload.assets["JUP"]?.spotMint).toBe(
      "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    );
    const linkedSpotCount = Object.values(payload.assets).filter((a) => a.spotMint !== undefined).length;
    expect(linkedSpotCount).toBeGreaterThanOrEqual(120);
    expect(payload.aliases["SPY"]).toBeUndefined();
    expect(payload.aliases["QQQ"]).toBeUndefined();
    expect(payload.aliases["SKHY"]).toBeUndefined();
    expect(payload.aliases["1000LUNC"]).toEqual({ key: "LUNC", mult: 1000 });
    expect(payload.assets["EURUSD"]?.emblem).toMatchObject({ flag: "eu", quoteFlag: "us" });
    expect(payload.assets["GBPUSD"]?.emblem).toMatchObject({ flag: "gb", quoteFlag: "us" });
    expect(payload.assets["USDJPY"]?.emblem).toMatchObject({ flag: "us", quoteFlag: "jp" });
    expect(payload.assets["XAU"]?.logoUrl).toBe("https://tokens.pennysia.com/perps/xau.svg");
    expect(payload.assets["US500"]?.logoUrl).toBe("https://tokens.pennysia.com/perps/us500.svg");
    expect(payload.assets["HO"]).toMatchObject({
      category: "commodities",
      logoUrl: "https://tokens.pennysia.com/perps/ho.svg",
    });
    expect(payload.assets["NCLD"]).toMatchObject({
      category: "indices",
      logoUrl: "https://tokens.pennysia.com/perps/ncld.svg",
    });
    expect(payload.assets["MUU"]?.logoUrl).toBe("https://tokens.pennysia.com/perps/muu.svg");
    expect(payload.assets["YGG"]?.logoUrl).toBe("https://tokens.pennysia.com/perps/ygg.svg");
    expect(payload.assets["BRETT"]?.logoUrl).toBe("https://tokens.pennysia.com/perps/brett.svg");
    expect(payload.assets["NEO"]?.logoUrl).toContain("coin-images.coingecko.com");
    expect(payload.assets["NXPC"]?.logoUrl).toContain("coin-images.coingecko.com");
  });

  it("gates GET /private/v1/perps/assets with Bearer auth and supports 304 ETag caching", async () => {
    const env: WorkerEnv = { PENNYSIA_TOKENS_API_KEY: "test-secret-key-123" };

    const unauth = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/perps/assets"),
      env,
    );
    expect(unauth.status).toBe(404);

    const okRes = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/perps/assets", {
        headers: { authorization: "Bearer test-secret-key-123" },
      }),
      env,
    );
    expect(okRes.status).toBe(200);
    const etag = okRes.headers.get("etag");
    expect(etag).toBeTruthy();
    const body = (await okRes.json()) as { count: number; assets: Record<string, unknown> };
    expect(body.count).toBeGreaterThan(200);
    expect(body.assets["XAU"]).toBeDefined();

    const notMod = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/perps/assets", {
        headers: {
          authorization: "Bearer test-secret-key-123",
          "if-none-match": etag ?? "",
        },
      }),
      env,
    );
    expect(notMod.status).toBe(304);
  });
});
