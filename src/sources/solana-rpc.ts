import {
  isValidSolanaMint,
  TOKEN_2022_PROGRAM_ID,
  type TokenProgram,
} from "../types.js";
import { isRecord, nonNegativeIntOrNull } from "./fetch-utils.js";

export const DEFAULT_SOLANA_MAINNET_RPC = "https://api.mainnet-beta.solana.com";
const FALLBACK_SOLANA_MAINNET_RPC = "https://solana-rpc.publicnode.com";
const RPC_TIMEOUT_MS = 7_000;
const RPC_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min in-memory cache
const RPC_CACHE_MAX_ENTRIES = 500;

export interface OnChainToken2022Extensions {
  hasPermanentDelegate: boolean;
  hasTransferHookProgram: boolean;
  hasTransferHookAuthority: boolean;
  hasNonTransferable: boolean;
  hasPausable: boolean;
  hasDefaultFrozenState: boolean;
  hasMintCloseAuthority: boolean;
  transferFeeBps: number | null;
  hasTransferFeeAuthority: boolean;
  metadataMutable: boolean;
  extensionNames: string[];
}

export interface OnChainMintInspection {
  mint: string;
  exists: boolean;
  isInitialized: boolean;
  program: TokenProgram;
  decimals: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions: OnChainToken2022Extensions;
  /** Human-readable critical risk flags for permissionless/launchpad tokens. */
  criticalFlags: string[];
}

interface CachedRpcEntry {
  fetchedAt: number;
  info: OnChainMintInspection | null;
}

const rpcInspectionCache = new Map<string, CachedRpcEntry>();

export function clearSolanaRpcCache(): void {
  rpcInspectionCache.clear();
}

/**
 * Pure parser for Solana `getMultipleAccounts` (`jsonParsed`) mint account state.
 * Extracts unforgeable on-chain authorities and every dangerous Token-2022 extension,
 * including sleeper authorities (`transferHook.authority`, `transferFeeConfigAuthority`,
 * `permanentDelegate`, `mintCloseAuthority`, `defaultAccountState=frozen`, `pausable`).
 */
export function parseOnChainMintAccount(
  mint: string,
  account: unknown,
): OnChainMintInspection {
  const emptyExt: OnChainToken2022Extensions = {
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
  };

  if (!isRecord(account)) {
    return {
      mint,
      exists: false,
      isInitialized: false,
      program: "spl-token",
      decimals: null,
      mintAuthority: null,
      freezeAuthority: null,
      extensions: emptyExt,
      criticalFlags: ["mint_account_missing"],
    };
  }

  const owner = typeof account.owner === "string" ? account.owner : "";
  const program: TokenProgram =
    owner === TOKEN_2022_PROGRAM_ID ? "token-2022" : "spl-token";

  const data = isRecord(account.data) ? account.data : null;
  const parsed = data && isRecord(data.parsed) ? data.parsed : null;
  const info = parsed && isRecord(parsed.info) ? parsed.info : null;

  if (!info) {
    return {
      mint,
      exists: true,
      isInitialized: false,
      program,
      decimals: null,
      mintAuthority: null,
      freezeAuthority: null,
      extensions: emptyExt,
      criticalFlags: ["mint_unparseable"],
    };
  }

  const isInitialized = info.isInitialized === true;
  const decimals = nonNegativeIntOrNull(info.decimals);
  const mintAuthority =
    typeof info.mintAuthority === "string" && info.mintAuthority.length > 0
      ? info.mintAuthority
      : null;
  const freezeAuthority =
    typeof info.freezeAuthority === "string" && info.freezeAuthority.length > 0
      ? info.freezeAuthority
      : null;

  const ext: OnChainToken2022Extensions = {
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
  };

  const rawExtensions = Array.isArray(info.extensions) ? info.extensions : [];
  for (const raw of rawExtensions) {
    if (!isRecord(raw) || typeof raw.extension !== "string") continue;
    const name = raw.extension;
    ext.extensionNames.push(name);
    const state = isRecord(raw.state) ? raw.state : {};

    if (name === "permanentDelegate") {
      if (typeof state.delegate === "string" && state.delegate.length > 0) {
        ext.hasPermanentDelegate = true;
      }
    } else if (name === "transferHook") {
      if (typeof state.programId === "string" && state.programId.length > 0) {
        ext.hasTransferHookProgram = true;
      }
      if (typeof state.authority === "string" && state.authority.length > 0) {
        ext.hasTransferHookAuthority = true;
      }
    } else if (name === "nonTransferable") {
      ext.hasNonTransferable = true;
    } else if (name === "pausable" || name === "pausableConfig") {
      ext.hasPausable = true;
    } else if (name === "defaultAccountState") {
      if (
        typeof state.accountState === "string" &&
        state.accountState.toLowerCase() === "frozen"
      ) {
        ext.hasDefaultFrozenState = true;
      }
    } else if (name === "mintCloseAuthority") {
      if (
        typeof state.closeAuthority === "string" &&
        state.closeAuthority.length > 0
      ) {
        ext.hasMintCloseAuthority = true;
      }
    } else if (name === "transferFeeConfig") {
      const newer = isRecord(state.newerTransferFee)
        ? nonNegativeIntOrNull(state.newerTransferFee.transferFeeBasisPoints)
        : null;
      const older = isRecord(state.olderTransferFee)
        ? nonNegativeIntOrNull(state.olderTransferFee.transferFeeBasisPoints)
        : null;
      const maxFee = Math.max(newer ?? 0, older ?? 0);
      ext.transferFeeBps = maxFee;
      if (
        typeof state.transferFeeConfigAuthority === "string" &&
        state.transferFeeConfigAuthority.length > 0
      ) {
        ext.hasTransferFeeAuthority = true;
      }
    } else if (name === "tokenMetadata") {
      if (
        typeof state.updateAuthority === "string" &&
        state.updateAuthority.length > 0
      ) {
        ext.metadataMutable = true;
      }
    }
  }

  const criticalFlags: string[] = [];
  if (!isInitialized) criticalFlags.push("mint_uninitialized");
  if (mintAuthority !== null) criticalFlags.push("mint_authority_active");
  if (freezeAuthority !== null) criticalFlags.push("freeze_authority_active");
  if (ext.hasPermanentDelegate) criticalFlags.push("token2022_permanent_delegate");
  if (ext.hasTransferHookProgram) criticalFlags.push("token2022_transfer_hook");
  if (ext.hasTransferHookAuthority) {
    criticalFlags.push("token2022_transfer_hook_authority");
  }
  if (ext.hasNonTransferable) criticalFlags.push("token2022_non_transferable");
  if (ext.hasPausable) criticalFlags.push("token2022_pausable");
  if (ext.hasDefaultFrozenState) criticalFlags.push("token2022_default_frozen");
  if (ext.hasMintCloseAuthority) criticalFlags.push("token2022_mint_close_authority");
  if (ext.transferFeeBps !== null && ext.transferFeeBps > 0) {
    criticalFlags.push(`token2022_transfer_fee_${ext.transferFeeBps}bps`);
  }
  if (ext.hasTransferFeeAuthority) {
    criticalFlags.push("token2022_mutable_transfer_fee");
  }

  return {
    mint,
    exists: true,
    isInitialized,
    program,
    decimals,
    mintAuthority,
    freezeAuthority,
    extensions: ext,
    criticalFlags,
  };
}

function redactRpcUrls(message: string, rpcUrl: string): string {
  let hostLabel = "[redacted-url]";
  try {
    hostLabel = new URL(rpcUrl).hostname;
  } catch {
    // Keep generic redaction label
  }
  return message
    .replaceAll(rpcUrl, hostLabel)
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted-url]");
}

/**
 * Batch-inspects up to 100 Solana mint accounts in a single `getMultipleAccounts`
 * Mainnet RPC call. Fails closed (omits mints from returned map) on RPC error/timeout.
 */
export async function inspectSolanaMintsOnChain(
  mints: readonly string[],
  options: {
    rpcUrl?: string;
    fetchImpl?: typeof fetch;
    nowMs?: number;
    timeoutMs?: number;
    bypassCache?: boolean;
  } = {},
): Promise<Map<string, OnChainMintInspection>> {
  const result = new Map<string, OnChainMintInspection>();
  const validMints = Array.from(
    new Set(mints.filter((m) => isValidSolanaMint(m))),
  );
  if (validMints.length === 0) return result;

  const now = options.nowMs ?? Date.now();
  const useCache = !options.bypassCache && options.fetchImpl === undefined;
  const toFetch: string[] = [];

  for (const mint of validMints) {
    if (useCache) {
      const cached = rpcInspectionCache.get(mint);
      if (
        cached &&
        now - cached.fetchedAt >= 0 &&
        now - cached.fetchedAt < RPC_CACHE_TTL_MS
      ) {
        if (cached.info) result.set(mint, cached.info);
        continue;
      }
    }
    toFetch.push(mint);
  }

  if (toFetch.length === 0) return result;

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return result;

  const primaryRpcUrl = options.rpcUrl?.trim() || DEFAULT_SOLANA_MAINNET_RPC;
  const rpcEndpoints =
    options.rpcUrl?.trim() || options.fetchImpl !== undefined
      ? [primaryRpcUrl]
      : [primaryRpcUrl, FALLBACK_SOLANA_MAINNET_RPC];
  const timeoutMs = options.timeoutMs ?? RPC_TIMEOUT_MS;

function safeUrlHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return "invalid-rpc-url";
  }
}

  const BATCH = 10;
  for (let i = 0; i < toFetch.length; i += BATCH) {
    const chunk = toFetch.slice(i, i + BATCH);
    for (const rpcUrl of rpcEndpoints) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(rpcUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
            "user-agent": "pennysia-tokens/1.0 (+https://pennysia.com)",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "getMultipleAccounts",
            params: [chunk, { encoding: "jsonParsed" }],
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          console.warn(
            JSON.stringify({
              message: "solana rpc non-ok",
              host: safeUrlHost(rpcUrl),
              status: res.status,
              mints: chunk.length,
            }),
          );
          continue;
        }
        const json = (await res.json()) as unknown;
        if (!isRecord(json) || !isRecord(json.result) || !Array.isArray(json.result.value)) {
          console.warn(
            JSON.stringify({
              message: "solana rpc invalid body",
              host: safeUrlHost(rpcUrl),
              hasError: isRecord(json) && "error" in json,
            }),
          );
          continue;
        }
        const values = json.result.value;
        for (let j = 0; j < chunk.length; j += 1) {
          const mint = chunk[j];
          if (!mint) continue;
          const parsed = parseOnChainMintAccount(mint, values[j]);
          result.set(mint, parsed);
          if (useCache) {
            if (rpcInspectionCache.size >= RPC_CACHE_MAX_ENTRIES) {
              const oldestKey = rpcInspectionCache.keys().next().value;
              if (oldestKey !== undefined) rpcInspectionCache.delete(oldestKey);
            }
            rpcInspectionCache.set(mint, { fetchedAt: now, info: parsed });
          }
        }
        break;
      } catch (err) {
        console.warn(
          JSON.stringify({
            message: "solana rpc fetch error",
            host: safeUrlHost(rpcUrl),
            error: redactRpcUrls(
              err instanceof Error ? err.message : String(err),
              rpcUrl,
            ),
          }),
        );
        // Try fallback RPC endpoint if configured; otherwise fail closed
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return result;
}

/**
 * Queries `getTokenLargestAccounts` (max 20 entries) to derive an exact on-chain holder
 * count strictly for small-holder permissioned RWAs (e.g. BUIDL, USYC, USTB, JAAA).
 * Fails closed (`null`) whenever >= 20 accounts are returned, RPC fails, or zero positive
 * balances exist so we never misreport a truncated count as an exact total.
 */
export async function fetchExactSmallHolderCount(
  mint: string,
  options: {
    rpcUrl?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  } = {},
): Promise<number | null> {
  if (!isValidSolanaMint(mint)) return null;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return null;

  const primaryRpcUrl = options.rpcUrl?.trim() || DEFAULT_SOLANA_MAINNET_RPC;
  const rpcEndpoints =
    options.rpcUrl?.trim() || options.fetchImpl !== undefined
      ? [primaryRpcUrl]
      : [FALLBACK_SOLANA_MAINNET_RPC, primaryRpcUrl];
  const timeoutMs = options.timeoutMs ?? RPC_TIMEOUT_MS;

  for (const rpcUrl of rpcEndpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(rpcUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          "user-agent": "pennysia-tokens/1.0 (+https://pennysia.com)",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getTokenLargestAccounts",
          params: [mint],
        }),
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const json = (await res.json()) as unknown;
      if (!isRecord(json) || !isRecord(json.result) || !Array.isArray(json.result.value)) {
        continue;
      }
      const accounts = json.result.value;
      // Fail closed: >= 20 returned means there may be more holders beyond the RPC cap.
      if (accounts.length >= 20) return null;
      let nonZeroCount = 0;
      for (const acc of accounts) {
        if (!isRecord(acc)) continue;
        const amountStr = typeof acc.amount === "string" ? acc.amount : null;
        if (amountStr && /^[0-9]+$/.test(amountStr)) {
          if (/[1-9]/.test(amountStr)) nonZeroCount += 1;
        } else if (typeof acc.uiAmount === "number" && Number.isFinite(acc.uiAmount) && acc.uiAmount > 0) {
          nonZeroCount += 1;
        }
      }
      return nonZeroCount > 0 ? nonZeroCount : null;
    } catch {
      // Try fallback endpoint; otherwise fail closed
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
