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
