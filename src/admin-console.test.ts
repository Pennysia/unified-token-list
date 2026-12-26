import { describe, expect, it } from "vitest";
import { clearAllRegistryCaches } from "./registry.js";
import { SOL_NATIVE_MINT, type WorkerEnv } from "./types.js";
import { handleRequest } from "./worker.js";

const ADMIN_SECRET = "test-admin-console-secret-9876543210";
const API_SECRET = "test-ssot-api-secret-0123456789";

function createFakeD1(): D1Database {
  const rows = new Map<string, { mint: string; payload_json: string; updated_at: number }>();

  const makeStmt = (sql: string, bound: unknown[] = []) => ({
    bind: (...args: unknown[]) => makeStmt(sql, args),
    all: async <T>() => {
      if (sql.includes("FROM token_overrides")) {
        const list = Array.from(rows.values()).sort((a, b) => a.mint.localeCompare(b.mint));
        return { results: list as T[], success: true, meta: {} };
      }
      return { results: [] as T[], success: true, meta: {} };
    },
    run: async () => {
      if (sql.includes("INSERT INTO token_overrides")) {
        const [mint, payload_json, updated_at] = bound as [string, string, number];
        rows.set(mint, { mint, payload_json, updated_at });
        return { success: true, meta: { changes: 1 } };
      }
      if (sql.includes("DELETE FROM token_overrides")) {
        const [mint] = bound as [string];
        const existed = rows.delete(mint);
        return { success: true, meta: { changes: existed ? 1 : 0 } };
      }
      return { success: true, meta: { changes: 0 } };
    },
    first: async () => null,
    raw: async () => [],
  });

  return {
    prepare: (sql: string) => makeStmt(sql),
    batch: async () => [],
    exec: async () => ({ count: 0, duration: 0 }),
    dump: async () => new ArrayBuffer(0),
  } as unknown as D1Database;
}

describe("Pennysia Token Management Console (/admin) & D1 live overrides", () => {
  it("serves strict-CSP /admin shell without leaking data and disallows /admin in robots.txt", async () => {
    clearAllRegistryCaches();
    const env: WorkerEnv = {
      ADMIN_TOKEN: ADMIN_SECRET,
      PENNYSIA_TOKENS_API_KEY: API_SECRET,
    };

    const res = await handleRequest(
      new Request("https://tokens.pennysia.com/admin"),
      env,
      { fetchImpl: async () => new Response("[]", { status: 200 }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("'unsafe-inline'");

    const html = await res.text();
    expect(html).toContain("Pennysia Token Console");
    expect(html).not.toContain(ADMIN_SECRET);
    expect(html).not.toContain(API_SECRET);
    expect(html).not.toMatch(/ style\s*=/);

    const robots = await handleRequest(
      new Request("https://tokens.pennysia.com/robots.txt"),
      env,
    );
    expect(await robots.text()).toContain("Disallow: /admin");
  });

  it("gates /private/v1/admin/* with ADMIN_TOKEN and persists live overrides + genesisAt in D1", async () => {
    clearAllRegistryCaches();
    const db = createFakeD1();
    const env: WorkerEnv = {
      ADMIN_TOKEN: ADMIN_SECRET,
      PENNYSIA_TOKENS_API_KEY: API_SECRET,
      REGISTRY_DB: db,
    };
    const mockFetch: typeof fetch = async () =>
      new Response("[]", { status: 200, headers: { "content-type": "application/json" } });

    // Unauthorized returns opaque 404
    const unauth = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/admin/overview"),
      env,
      { fetchImpl: mockFetch },
    );
    expect(unauth.status).toBe(404);

    // Upsert live override into D1 (even with OVERRIDES_KV unbound!)
    const customGenesis = Date.UTC(2020, 2, 16, 0, 0, 0);
    const save = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/overrides", {
        method: "POST",
        headers: {
          authorization: `Bearer ${ADMIN_SECRET}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          mint: SOL_NATIVE_MINT,
          status: "verified",
          website: "https://solana.com",
          twitter: "https://x.com/solana",
          genesisAt: customGenesis,
          notes: "Verified via Token Console",
        }),
      }),
      env,
      { fetchImpl: mockFetch },
    );
    expect(save.status).toBe(200);

    // Overview reflects D1 Live storage, active override, and field provenance
    const overview = await handleRequest(
      new Request("https://tokens.pennysia.com/private/v1/admin/overview", {
        headers: { authorization: `Bearer ${ADMIN_SECRET}` },
      }),
      env,
      { fetchImpl: mockFetch },
    );
    expect(overview.status).toBe(200);
    const ovBody = (await overview.json()) as {
      storageMode: string;
      overrides: Array<{ mint: string; notes: string | null }>;
      tokens: Array<{ mint: string; hasOverride: boolean; createdAtMs: number | null }>;
    };
    expect(ovBody.storageMode).toBe("D1 Live");
    expect(ovBody.overrides).toHaveLength(1);
    const sol = ovBody.tokens.find((t) => t.mint === SOL_NATIVE_MINT);
    expect(sol?.hasOverride).toBe(true);
    expect(sol?.createdAtMs).toBe(customGenesis);

    // Delete reverts the D1 override cleanly
    const del = await handleRequest(
      new Request(`https://tokens.pennysia.com/private/v1/overrides/${SOL_NATIVE_MINT}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${ADMIN_SECRET}` },
      }),
      env,
      { fetchImpl: mockFetch },
    );
    expect(del.status).toBe(200);
    const delJson = (await del.json()) as { deleted: boolean };
    expect(delJson.deleted).toBe(true);
  });
});
