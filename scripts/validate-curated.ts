import rawCuratedData from "../data/curated.json";
import {
  CURATED_LIST_SPECS,
  type CuratedSeedToken,
  validateCuratedSeedToken,
} from "../src/types.js";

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

const { tokens, errors } = validateCuratedFile(rawCuratedData);

if (errors.length > 0) {
  console.error(`Curated registry validation FAILED (${errors.length} error(s)):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  throw new Error("data/curated.json validation failed");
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
