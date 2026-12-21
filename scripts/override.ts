import {
  CURATED_LIST_IDS,
  type CuratedListId,
  isValidSolanaMint,
} from "../src/types.js";

const OVERRIDE_TIMEOUT_MS = 15_000;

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
      `Error: --lists cannot be empty. Valid values: ${CURATED_LIST_IDS.join(", ")}`,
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

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), OVERRIDE_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (err) {
    const reason =
      err instanceof Error && err.name === "AbortError"
        ? `request timed out after ${OVERRIDE_TIMEOUT_MS}ms`
        : err instanceof Error
          ? err.message
          : String(err);
    console.error(`Error: failed to reach ${new URL(url).origin} (${reason}).`);
    process.exit(1);
  } finally {
    clearTimeout(timer);
  }
}

function usage(): never {
  console.error(`Usage (requires ADMIN_TOKEN and PENNYSIA_TOKENS_URL env vars):
  pnpm override list
  pnpm override block --mint <addr> [--notes "reason"]
  pnpm override upsert --mint <addr> --status <verified|listed> [--symbol SYM] [--name "Name"] [--decimals 6] [--program spl-token] [--lists defi,majors] [--website https://...] [--notes "..."]
  pnpm override delete --mint <addr>`);
  process.exit(1);
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || !["list", "block", "upsert", "delete"].includes(cmd)) usage();

  const adminToken = process.env.ADMIN_TOKEN?.trim();
  const baseUrl = (
    process.env.PENNYSIA_TOKENS_URL?.trim() || "http://127.0.0.1:8787"
  ).replace(/\/+$/, "");

  if (!adminToken) {
    console.error("Error: ADMIN_TOKEN environment variable is required.");
    process.exit(1);
  }

  const headers: Record<string, string> = {
    authorization: `Bearer ${adminToken}`,
  };

  if (cmd === "list") {
    const res = await fetchWithTimeout(`${baseUrl}/private/v1/overrides`, { headers });
    console.log(`HTTP ${res.status}`);
    console.log(await res.text());
    process.exit(res.ok ? 0 : 1);
  }

  const flags = parseFlags(rest);
  const mint = flags.get("mint")?.trim() ?? "";
  if (!isValidSolanaMint(mint)) {
    console.error("Error: --mint must be a valid 32-byte Base58 Solana address.");
    process.exit(1);
  }

  if (cmd === "delete") {
    const res = await fetchWithTimeout(
      `${baseUrl}/private/v1/overrides/${encodeURIComponent(mint)}`,
      { method: "DELETE", headers },
    );
    console.log(`HTTP ${res.status}`);
    console.log(await res.text());
    process.exit(res.ok ? 0 : 1);
  }

  const payload: Record<string, unknown> = {
    mint,
    status: cmd === "block" ? "blocked" : (flags.get("status")?.trim() ?? "verified"),
  };

  if (flags.has("symbol")) payload.symbol = flags.get("symbol")?.trim();
  if (flags.has("name")) payload.name = flags.get("name")?.trim();
  if (flags.has("decimals")) payload.decimals = parseDecimalsFlag(flags.get("decimals"));
  if (flags.has("program")) payload.program = flags.get("program")?.trim();
  if (flags.has("logo")) payload.logoUrl = flags.get("logo")?.trim();
  if (flags.has("coingecko")) payload.coingeckoId = flags.get("coingecko")?.trim();
  if (flags.has("website")) payload.website = flags.get("website")?.trim();
  if (flags.has("notes")) payload.notes = flags.get("notes")?.trim();
  if (flags.has("lists")) {
    payload.lists = parseListsFlag(flags.get("lists"));
  }

  const res = await fetchWithTimeout(`${baseUrl}/private/v1/overrides`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  console.log(`HTTP ${res.status}`);
  console.log(await res.text());
  process.exit(res.ok ? 0 : 1);
}

void main();
