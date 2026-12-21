import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CURATED_LIST_IDS,
  type CuratedListId,
  type CuratedSeedToken,
  isValidSolanaMint,
  validateCuratedSeedToken,
} from "../src/types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CURATED_PATH = resolve(__dirname, "../data/curated.json");
const BLOCKED_PATH = resolve(__dirname, "../data/blocked.json");

function parseFlags(argv: readonly string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) continue;
    const eqIdx = arg.indexOf("=");
    if (eqIdx > 2) {
      flags.set(arg.slice(2, eqIdx), arg.slice(eqIdx + 1));
      continue;
    }
    const key = arg.slice(2);
    const val = argv[i + 1];
    if (val !== undefined && !val.startsWith("--")) {
      flags.set(key, val);
      i += 1;
    } else {
      flags.set(key, "true");
    }
  }
  return flags;
}

function parseDecimalsFlag(raw: string | undefined): number {
  const trimmed = raw?.trim() ?? "";
  if (!/^\d+$/.test(trimmed)) {
    console.error("Error: --decimals must be an integer between 0 and 18.");
    process.exit(1);
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 0 || value > 18) {
    console.error("Error: --decimals must be an integer between 0 and 18.");
    process.exit(1);
  }
  return value;
}

function parseListsFlag(raw: string | undefined): CuratedListId[] {
  const rawLists = (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawLists.length === 0) {
    console.error(
      `Error: --lists is required. Valid values: ${CURATED_LIST_IDS.join(", ")}`,
    );
    process.exit(1);
  }
  const validSet = new Set<string>(CURATED_LIST_IDS);
  const invalid = rawLists.filter((id) => !validSet.has(id));
  if (invalid.length > 0) {
    console.error(
      `Error: invalid --lists value(s): ${invalid.join(", ")}. Valid values: ${CURATED_LIST_IDS.join(", ")}`,
    );
    process.exit(1);
  }
  return CURATED_LIST_IDS.filter((id) =>
    rawLists.includes(id),
  ) as CuratedListId[];
}

function loadBlockedMints(): Set<string> {
  const rawBlocked: unknown = JSON.parse(readFileSync(BLOCKED_PATH, "utf8"));
  if (!Array.isArray(rawBlocked)) {
    console.error("data/blocked.json must be a JSON array.");
    process.exit(1);
  }
  const blocked = new Set<string>();
  for (const item of rawBlocked) {
    const obj = item as { mint?: unknown };
    if (obj && isValidSolanaMint(obj.mint)) {
      blocked.add(obj.mint);
    }
  }
  return blocked;
}

function usage(): never {
  console.error(`Usage:
  pnpm curate add --mint <addr> --symbol <SYM> --name "<Name>" --decimals <0..18> --program <spl-token|token-2022> --lists <a,b> [--status verified|listed] [--logo https://...] [--coingecko id] [--website https://...] [--twitter https://x.com/...] [--telegram https://t.me/...] [--discord https://discord.gg/...] [--github https://github.com/...] [--notes "..."]
  pnpm curate remove --mint <addr>`);
  process.exit(1);
}

function main(): void {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || (cmd !== "add" && cmd !== "remove")) usage();

  const flags = parseFlags(rest);
  const mint = flags.get("mint")?.trim() ?? "";
  if (!isValidSolanaMint(mint)) {
    console.error("Error: --mint must be a valid 32-byte Base58 Solana address.");
    process.exit(1);
  }

  const raw = JSON.parse(readFileSync(CURATED_PATH, "utf8")) as CuratedSeedToken[];
  if (!Array.isArray(raw)) {
    console.error("data/curated.json must be a JSON array.");
    process.exit(1);
  }

  if (cmd === "remove") {
    const next = raw.filter((t) => t.mint !== mint);
    if (next.length === raw.length) {
      console.error(`Mint not found in data/curated.json: ${mint}`);
      process.exit(1);
    }
    writeFileSync(CURATED_PATH, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    console.log(`Removed ${mint}. Curated count: ${next.length}`);
    return;
  }

  const blockedMints = loadBlockedMints();
  if (blockedMints.has(mint)) {
    console.error(
      `Error: mint ${mint} is permanently blocked in data/blocked.json and cannot be added to data/curated.json.`,
    );
    process.exit(1);
  }

  const canonicalLists = parseListsFlag(flags.get("lists"));
  const decimals = parseDecimalsFlag(flags.get("decimals"));

  const idx = raw.findIndex((t) => t.mint === mint);
  const existing = idx >= 0 ? raw[idx] : undefined;
  const pickSocial = (flag: string, prev: string | null | undefined): string | null | undefined => {
    if (flags.has(flag)) {
      const val = flags.get(flag)?.trim() ?? "";
      return val === "" || val === "null" ? null : val;
    }
    return prev;
  };
  const twitter = pickSocial("twitter", existing?.twitter);
  const telegram = pickSocial("telegram", existing?.telegram);
  const discord = pickSocial("discord", existing?.discord);
  const github = pickSocial("github", existing?.github);

  const candidate = {
    mint,
    symbol: flags.get("symbol")?.trim(),
    name: flags.get("name")?.trim(),
    decimals,
    program: flags.get("program")?.trim() ?? "spl-token",
    status: flags.get("status")?.trim() ?? "verified",
    lists: canonicalLists,
    logoUrl: flags.get("logo") ?? null,
    coingeckoId: flags.get("coingecko") ?? null,
    website: flags.get("website") ?? null,
    ...(twitter !== undefined ? { twitter } : {}),
    ...(telegram !== undefined ? { telegram } : {}),
    ...(discord !== undefined ? { discord } : {}),
    ...(github !== undefined ? { github } : {}),
    notes: flags.get("notes") ?? null,
    updatedAt: Date.now(),
  };

  const validated = validateCuratedSeedToken(candidate);
  if (!validated.ok) {
    console.error(`Validation failed:\n  - ${validated.errors.join("\n  - ")}`);
    process.exit(1);
  }

  if (idx >= 0) {
    raw[idx] = validated.value;
    console.log(`Updated ${validated.value.symbol} (${mint}) in data/curated.json.`);
  } else {
    raw.push(validated.value);
    console.log(`Added ${validated.value.symbol} (${mint}) to data/curated.json (total: ${raw.length}).`);
  }

  writeFileSync(CURATED_PATH, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
}

main();
