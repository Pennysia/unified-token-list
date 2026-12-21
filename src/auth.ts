const encoder = new TextEncoder();

/**
 * Extracts a Bearer token from the Authorization header.
 * Rejects malformed schemes, empty tokens, or whitespace inside the token.
 */
export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;

  const match = /^Bearer[ \t]+(\S+)$/i.exec(header.trim());
  if (!match || !match[1]) return null;
  return match[1];
}

/**
 * Computes the SHA-256 digest of a UTF-8 string using Web Crypto.
 * Hashing both inputs before comparison normalizes length so byte comparison
 * never leaks secret length.
 */
export async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return new Uint8Array(digest);
}

/**
 * Constant-time byte array equality check.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Verifies a Bearer token against an expected secret using SHA-256 + constant-time
 * comparison. Fails closed (returns false) whenever the expected secret is unset or blank.
 */
export async function verifyBearerSecret(
  request: Request,
  expectedSecret: string | undefined,
): Promise<boolean> {
  if (typeof expectedSecret !== "string" || expectedSecret.trim().length === 0) {
    return false;
  }

  const provided = extractBearerToken(request);
  if (!provided) return false;

  const [providedHash, expectedHash] = await Promise.all([
    sha256Bytes(provided),
    sha256Bytes(expectedSecret),
  ]);

  return constantTimeEqual(providedHash, expectedHash);
}

/**
 * Generates a cryptographically strong 128-bit base64 nonce for strict CSP headers.
 */
export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

/**
 * Returns an opaque 404 Not Found response used for both nonexistent routes and
 * unauthorized private API calls so external callers cannot probe private endpoints.
 */
export function opaqueNotFound(): Response {
  return new Response("Not Found", {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

let isolateTickSecret: string | null = null;

function resolveTickSecret(secret: string | undefined): string {
  if (typeof secret === "string" && secret.trim().length > 0) {
    return `${secret.trim()}:upb:live-ticks:v1`;
  }
  if (!isolateTickSecret) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    isolateTickSecret = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return isolateTickSecret;
}

async function computeTickMacHex(secret: string, hourBucket: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(`tick:${hourBucket}`)),
  );
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Generates a short-lived rotating HMAC-SHA256 page token for same-origin
 * `/_live/ticks` polling without ever exposing underlying secrets.
 */
export async function createLiveTickToken(
  secret: string | undefined,
  nowMs: number = Date.now(),
): Promise<string> {
  const bucket = Math.floor(nowMs / 3_600_000);
  const mac = await computeTickMacHex(resolveTickSecret(secret), bucket);
  return `${bucket}.${mac}`;
}

/**
 * Verifies a `/_live/ticks` page token against both the current and previous
 * hourly bucket (1-2h validity window) using constant-time comparison.
 */
export async function verifyLiveTickToken(
  token: string | null | undefined,
  secret: string | undefined,
  nowMs: number = Date.now(),
): Promise<boolean> {
  if (typeof token !== "string") return false;
  const match = /^(\d+)\.([a-f0-9]{64})$/.exec(token.trim());
  if (!match || !match[1] || !match[2]) return false;
  const tokenBucket = Number(match[1]);
  const currentBucket = Math.floor(nowMs / 3_600_000);
  if (tokenBucket !== currentBucket && tokenBucket !== currentBucket - 1) {
    return false;
  }
  const expectedMac = await computeTickMacHex(resolveTickSecret(secret), tokenBucket);
  return constantTimeEqual(encoder.encode(match[2]), encoder.encode(expectedMac));
}
