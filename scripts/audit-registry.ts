import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CURATED_LIST_IDS,
  type CuratedSeedToken,
  isValidSolanaMint,
  validateCuratedSeedToken,
} from "../src/types.js";
import { parseOnChainMintAccount } from "../src/sources/solana-rpc.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CURATED_PATH = resolve(__dirname, "../data/curated.json");
const BLOCKED_PATH = resolve(__dirname, "../data/blocked.json");
const DEFAULT_SOLANA_MAINNET_RPC = "https://api.mainnet-beta.solana.com";

function resolveRpcUrl(): string {
  const envUrl = process.env.SOLANA_RPC_URL?.trim();
  if (envUrl && envUrl.startsWith("https://")) return envUrl;
  return DEFAULT_SOLANA_MAINNET_RPC;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5_000);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function verifyLogoReachability(
  tokens: readonly CuratedSeedToken[],
): Promise<{ broken: number; checked: number }> {
  const withLogos = tokens.filter((t) => Boolean(t.logoUrl));
  let broken = 0;
  const BATCH = 20;
  for (let i = 0; i < withLogos.length; i += BATCH) {
    const chunk = withLogos.slice(i, i + BATCH);
    await Promise.all(
      chunk.map(async (tok) => {
        if (!tok.logoUrl) return;
        try {
          let res: Response | null = null;
          try {
            res = await fetchWithTimeout(tok.logoUrl, { method: "HEAD" });
          } catch {
            res = null;
          }
          if (!res || !res.ok) {
            res = await fetchWithTimeout(tok.logoUrl, { method: "GET" });
          }
          if (!res.ok) {
            console.error(
              `  [LOGO] HTTP ${res.status} for ${tok.symbol}: ${tok.logoUrl}`,
            );
            broken += 1;
          }
        } catch (err) {
          console.error(
            `  [LOGO] Unreachable for ${tok.symbol}: ${err instanceof Error ? err.message : String(err)}`,
          );
          broken += 1;
        }
      }),
    );
  }
  return { broken, checked: withLogos.length };
}

async function verifyOnChainRpc(tokens: readonly CuratedSeedToken[]): Promise<number> {
  const rpcUrl = resolveRpcUrl();
  const rpcHost = (() => {
    try {
      return new URL(rpcUrl).hostname;
    } catch {
      return "rpc";
    }
  })();
  let mismatches = 0;
  let permanentDelegateCount = 0;
  let transferHookCount = 0;
  let transferFeeCount = 0;
  const BATCH = 100;
  for (let i = 0; i < tokens.length; i += BATCH) {
    const chunk = tokens.slice(i, i + BATCH);
    let res: Response;
    try {
      res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getMultipleAccounts",
          params: [chunk.map((t) => t.mint), { encoding: "jsonParsed" }],
        }),
      });
    } catch (err) {
      console.error(
        `RPC check failed (${rpcHost}): ${err instanceof Error ? err.name : "network error"}`,
      );
      return 1;
    }
    if (!res.ok) {
      console.error(`RPC check failed (${rpcHost}) with HTTP ${res.status}`);
      return 1;
    }
    const json = (await res.json()) as {
      error?: { code?: number; message?: string };
      result?: {
        value?: Array<unknown>;
      };
    };
    if (json.error) {
      console.error(
        `RPC check returned JSON-RPC error (${rpcHost}): ${json.error.code ?? "unknown"} ${json.error.message ?? ""}`.trim(),
      );
      return 1;
    }
    const values = json.result?.value;
    if (!Array.isArray(values) || values.length !== chunk.length) {
      console.error(
        `RPC check returned unexpected result length from ${rpcHost} (expected ${chunk.length}, got ${Array.isArray(values) ? values.length : "non-array"})`,
      );
      return 1;
    }
    for (let j = 0; j < chunk.length; j += 1) {
      const tok = chunk[j]!;
      const info = parseOnChainMintAccount(tok.mint, values[j]);
      if (!info.exists || !info.isInitialized) {
        console.error(
          `  [RPC] Missing or uninitialized on-chain mint account: ${tok.symbol} (${tok.mint})`,
        );
        mismatches += 1;
        continue;
      }
      if (info.program !== tok.program) {
        console.error(
          `  [RPC] Program mismatch for ${tok.symbol}: curated=${tok.program} on-chain=${info.program}`,
        );
        mismatches += 1;
      }
      if (info.decimals !== null && info.decimals !== tok.decimals) {
        console.error(
          `  [RPC] Decimals mismatch for ${tok.symbol}: curated=${tok.decimals} on-chain=${info.decimals}`,
        );
        mismatches += 1;
      }
      if (info.extensions.hasPermanentDelegate) permanentDelegateCount += 1;
      if (
        info.extensions.hasTransferHookProgram ||
        info.extensions.hasTransferHookAuthority
      ) {
        transferHookCount += 1;
      }
      if (
        (info.extensions.transferFeeBps ?? 0) > 0 ||
        info.extensions.hasTransferFeeAuthority
      ) {
        transferFeeCount += 1;
      }
      // Flag unexpected non-transferable or high transfer fee (>5%) on non-RWA/stablecoin tokens
      const isRegulatedClass =
        tok.lists.includes("rwas") ||
        tok.lists.includes("stocks") ||
        tok.lists.includes("stablecoins");
      if (info.extensions.hasNonTransferable && !isRegulatedClass) {
        console.error(
          `  [RPC] Unexpected NonTransferable extension on ${tok.symbol} (${tok.mint})`,
        );
        mismatches += 1;
      }
      if ((info.extensions.transferFeeBps ?? 0) > 500) {
        console.error(
          `  [RPC] Excessive Token-2022 transfer fee (${info.extensions.transferFeeBps} bps) on ${tok.symbol}`,
        );
        mismatches += 1;
      }
    }
  }
  console.log(
    `  [RPC] Token-2022 extension inventory (regulated assets disclosed): permanentDelegate=${permanentDelegateCount}, transferHook=${transferHookCount}, transferFeeConfig=${transferFeeCount}`,
  );
  return mismatches;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const checkRpc = args.has("--rpc");
  const checkLogos = args.has("--logos");

  // Validate static safety blocklist (data/blocked.json)
  const rawBlocked: unknown = JSON.parse(readFileSync(BLOCKED_PATH, "utf8"));
  if (!Array.isArray(rawBlocked)) {
    console.error("data/blocked.json must be a JSON array");
    process.exit(1);
  }
  const blockedMints = new Set<string>();
  for (const item of rawBlocked) {
    const obj = item as { mint?: unknown; symbol?: unknown; reason?: unknown };
    if (
      !obj ||
      !isValidSolanaMint(obj.mint) ||
      typeof obj.symbol !== "string" ||
      obj.symbol.trim().length === 0 ||
      typeof obj.reason !== "string" ||
      obj.reason.trim().length === 0
    ) {
      console.error("Invalid entry in data/blocked.json");
      process.exit(1);
    }
    if (blockedMints.has(obj.mint)) {
      console.error(`Duplicate mint in data/blocked.json: ${obj.mint}`);
      process.exit(1);
    }
    blockedMints.add(obj.mint);
  }

  const rawText = readFileSync(CURATED_PATH, "utf8");
  const parsed: unknown = JSON.parse(rawText);
  if (!Array.isArray(parsed)) {
    console.error("data/curated.json must be a JSON array");
    process.exit(1);
  }

  const tokens: CuratedSeedToken[] = [];
  const seenMints = new Set<string>();
  const symbols = new Map<string, string[]>();
  const errors: string[] = [];

  for (let i = 0; i < parsed.length; i += 1) {
    const res = validateCuratedSeedToken(parsed[i], i);
    if (!res.ok) {
      errors.push(...res.errors);
      continue;
    }
    const tok = res.value;
    if (seenMints.has(tok.mint)) {
      errors.push(`Duplicate mint: ${tok.mint}`);
      continue;
    }
    if (blockedMints.has(tok.mint)) {
      errors.push(
        `Mint ${tok.mint} (${tok.symbol}) appears in both data/curated.json and data/blocked.json`,
      );
      continue;
    }
    seenMints.add(tok.mint);
    tokens.push(tok);
    const symKey = tok.symbol.toUpperCase();
    const list = symbols.get(symKey) ?? [];
    list.push(tok.mint);
    symbols.set(symKey, list);
  }

  if (errors.length > 0) {
    console.error(`Schema audit failed (${errors.length} errors):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  const missingLogo = tokens.filter((t) => !t.logoUrl);
  const missingWebsite = tokens.filter((t) => !t.website);
  const missingCg = tokens.filter((t) => !t.coingeckoId);
  const missingNotes = tokens.filter((t) => !t.notes);
  const symbolCollisions = Array.from(symbols.entries()).filter(
    ([, mints]) => mints.length > 1,
  );
  const splCount = tokens.filter((t) => t.program === "spl-token").length;
  const t22Count = tokens.filter((t) => t.program === "token-2022").length;

  const listCounts = new Map<string, number>();
  for (const id of CURATED_LIST_IDS) listCounts.set(id, 0);
  for (const tok of tokens) {
    for (const id of tok.lists) {
      listCounts.set(id, (listCounts.get(id) ?? 0) + 1);
    }
  }

  console.log(
    `Curated Audit: ${tokens.length} valid canonical Solana mints (SPL=${splCount}, Token-2022=${t22Count}), ${blockedMints.size} permanently blocked mints`,
  );
  console.log(
    `Coverage: logos=${tokens.length - missingLogo.length}/${tokens.length}, websites=${tokens.length - missingWebsite.length}/${tokens.length}, coingeckoId=${tokens.length - missingCg.length}/${tokens.length}, notes=${tokens.length - missingNotes.length}/${tokens.length}`,
  );
  console.log(
    `Lists: ${CURATED_LIST_IDS.map((id) => `${id}=${listCounts.get(id) ?? 0}`).join(", ")}`,
  );
  if (symbolCollisions.length > 0) {
    console.log(
      `Symbol collisions (${symbolCollisions.length}): ${symbolCollisions.map(([s, m]) => `${s}(${m.length})`).join(", ")}`,
    );
  } else {
    console.log("Symbol collisions: 0");
  }

  if (checkRpc) {
    console.log("Verifying all curated mints against Solana mainnet RPC...");
    const mismatches = await verifyOnChainRpc(tokens);
    if (mismatches > 0) {
      console.error(`On-chain RPC audit failed with ${mismatches} mismatch(es).`);
      process.exit(1);
    }
    console.log(`On-chain RPC audit passed: ${tokens.length}/${tokens.length} mints verified.`);
  }

  if (checkLogos) {
    console.log("Verifying HTTP reachability for all curated logos...");
    const { broken, checked } = await verifyLogoReachability(tokens);
    if (broken > 0) {
      console.error(`Logo reachability audit failed with ${broken} broken URL(s).`);
      process.exit(1);
    }
    console.log(
      `Logo reachability audit passed: ${checked}/${checked} logos live (${tokens.length - checked} unset).`,
    );
  }
}

void main();
