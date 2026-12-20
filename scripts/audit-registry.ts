import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CURATED_LIST_IDS,
  type CuratedSeedToken,
  TOKEN_2022_PROGRAM_ID,
  validateCuratedSeedToken,
} from "../src/types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CURATED_PATH = resolve(__dirname, "../data/curated.json");
const SOLANA_MAINNET_RPC = "https://api.mainnet-beta.solana.com";

async function verifyOnChainRpc(tokens: readonly CuratedSeedToken[]): Promise<number> {
  let mismatches = 0;
  const BATCH = 100;
  for (let i = 0; i < tokens.length; i += BATCH) {
    const chunk = tokens.slice(i, i + BATCH);
    const res = await fetch(SOLANA_MAINNET_RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getMultipleAccounts",
        params: [chunk.map((t) => t.mint), { encoding: "jsonParsed" }],
      }),
    });
    if (!res.ok) {
      console.error(`RPC check failed with HTTP ${res.status}`);
      return 1;
    }
    const json = (await res.json()) as {
      result?: {
        value?: Array<{
          owner?: string;
          data?: { parsed?: { info?: { decimals?: number } } };
        } | null>;
      };
    };
    const values = json.result?.value ?? [];
    for (let j = 0; j < chunk.length; j += 1) {
      const tok = chunk[j]!;
      const acct = values[j];
      if (!acct) {
        console.error(`  [RPC] Missing on-chain mint account: ${tok.symbol} (${tok.mint})`);
        mismatches += 1;
        continue;
      }
      const actualProgram =
        acct.owner === TOKEN_2022_PROGRAM_ID ? "token-2022" : "spl-token";
      if (actualProgram !== tok.program) {
        console.error(
          `  [RPC] Program mismatch for ${tok.symbol}: curated=${tok.program} on-chain=${actualProgram}`,
        );
        mismatches += 1;
      }
      const actualDecimals = acct.data?.parsed?.info?.decimals;
      if (typeof actualDecimals === "number" && actualDecimals !== tok.decimals) {
        console.error(
          `  [RPC] Decimals mismatch for ${tok.symbol}: curated=${tok.decimals} on-chain=${actualDecimals}`,
        );
        mismatches += 1;
      }
    }
  }
  return mismatches;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const checkRpc = args.has("--rpc");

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

  console.log(`Curated Audit: ${tokens.length} valid canonical Solana mints (SPL=${splCount}, Token-2022=${t22Count})`);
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
}

void main();
