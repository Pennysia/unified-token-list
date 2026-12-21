import rawBlockedData from "../data/blocked.json";
import rawCuratedData from "../data/curated.json";
import {
  CURATED_LIST_SPECS,
  type CuratedSeedToken,
  isValidSolanaMint,
  validateCuratedSeedToken,
} from "../src/types.js";

function validateBlockedFile(data: unknown): {
  mints: Set<string>;
  errors: string[];
} {
  const errors: string[] = [];
  const mints = new Set<string>();
  if (!Array.isArray(data)) {
    return { mints, errors: ["data/blocked.json must be a JSON array"] };
  }
  for (let i = 0; i < data.length; i += 1) {
    const item = data[i] as {
      mint?: unknown;
      symbol?: unknown;
      reason?: unknown;
      blockedAt?: unknown;
    };
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(`blocked[${i}] must be a JSON object`);
      continue;
    }
    if (!isValidSolanaMint(item.mint)) {
      errors.push(`blocked[${i}].mint must be a valid 32-byte Base58 Solana address`);
      continue;
    }
    if (mints.has(item.mint)) {
      errors.push(`blocked[${i}].mint duplicates ${item.mint}`);
      continue;
    }
    if (typeof item.symbol !== "string" || item.symbol.trim().length === 0) {
      errors.push(`blocked[${i}].symbol must be a non-empty string`);
    }
    if (typeof item.reason !== "string" || item.reason.trim().length === 0) {
      errors.push(`blocked[${i}].reason must be a non-empty string`);
    }
    if (
      item.blockedAt !== undefined &&
      (typeof item.blockedAt !== "number" ||
        !Number.isInteger(item.blockedAt) ||
        item.blockedAt <= 0)
    ) {
      errors.push(`blocked[${i}].blockedAt must be a positive integer epoch ms timestamp`);
    }
    mints.add(item.mint);
  }
  return { mints, errors };
}

function validateCuratedFile(data: unknown): {
  tokens: CuratedSeedToken[];
  errors: string[];
} {
  const errors: string[] = [];
  if (!Array.isArray(data)) {
    return { tokens: [], errors: ["data/curated.json must be a JSON array"] };
  }
  if (data.length === 0) {
    return { tokens: [], errors: ["data/curated.json must contain at least one token"] };
  }

  const tokens: CuratedSeedToken[] = [];
  const seenMints = new Map<string, number>();

  for (let i = 0; i < data.length; i += 1) {
    const result = validateCuratedSeedToken(data[i], i);
    if (!result.ok) {
      errors.push(...result.errors);
      continue;
    }

    const firstIndex = seenMints.get(result.value.mint);
    if (firstIndex !== undefined) {
      errors.push(
        `token[${i}].mint duplicates token[${firstIndex}].mint (${result.value.mint})`,
      );
      continue;
    }

    seenMints.set(result.value.mint, i);
    tokens.push(result.value);
  }

  return { tokens, errors };
}

const { mints: blockedMints, errors: blockedErrors } =
  validateBlockedFile(rawBlockedData);
const { tokens, errors: curatedErrors } = validateCuratedFile(rawCuratedData);
const overlapErrors: string[] = [];
for (const tok of tokens) {
  if (blockedMints.has(tok.mint)) {
    overlapErrors.push(
      `Mint ${tok.mint} (${tok.symbol}) appears in both data/curated.json and data/blocked.json`,
    );
  }
}
const errors = [...blockedErrors, ...curatedErrors, ...overlapErrors];

if (errors.length > 0) {
  console.error(`Curated registry validation FAILED (${errors.length} error(s)):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

const listCounts = new Map<string, number>();
for (const spec of CURATED_LIST_SPECS) {
  listCounts.set(spec.id, 0);
}
let splCount = 0;
let token2022Count = 0;

for (const token of tokens) {
  if (token.program === "token-2022") token2022Count += 1;
  else splCount += 1;
  for (const listId of token.lists) {
    listCounts.set(listId, (listCounts.get(listId) ?? 0) + 1);
  }
}

const summary = CURATED_LIST_SPECS.map(
  (spec) => `${spec.id}=${listCounts.get(spec.id) ?? 0}`,
).join(", ");

console.log(
  `Curated registry valid: ${tokens.length} unique Solana mints (spl-token=${splCount}, token-2022=${token2022Count}).`,
);
console.log(`Lists: ${summary}`);
