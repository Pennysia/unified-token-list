import { WorkerEntrypoint } from "cloudflare:workers";
import { buildAdminCsp, renderAdminConsoleHtml } from "./admin-console.js";
import {
  createLiveTickToken,
  generateCspNonce,
  opaqueNotFound,
  verifyBearerSecret,
  verifyLiveTickToken,
} from "./auth.js";
import {
  PENNYSIA_FAVICON_SVG,
  PENNYSIA_LOGO_DARK_SVG,
  PENNYSIA_LOGO_LIGHT_SVG,
} from "./brand.js";
import {
  loadRecentPipelineRunsFromD1,
  runScheduledVerificationSweep,
} from "./d1-store.js";
import { classifyTokenOrigin, computeTokenRiskFlags } from "./filtration.js";
import { getPerpsAssetsPayload } from "./perps-assets.js";
import {
  deleteLiveOverride,
  type GetPrivateRegistryOptions,
  getPrivateRegistry,
  getRegistryCacheTelemetry,
  invalidateRegistryCache,
  listEffectiveOverrides,
  selectShowcaseTokens,
  toPrivateApiSnapshot,
  toSsotApiSnapshot,
  upsertLiveOverride,
} from "./registry.js";
import {
  fetchCoinGeckoMarketChartVolume,
  fetchCoinGeckoTokenProfile,
} from "./sources/coingecko.js";
import { fetchSolanaTokenPools } from "./sources/geckoterminal.js";
import {
  fetchJupiterChartWithVolume,
  fetchJupiterLivePrices,
  fetchJupiterTokensByMints,
} from "./sources/jupiter.js";
import { inspectSolanaMintsOnChain } from "./sources/solana-rpc.js";
import { buildMethodologyCsp, renderMethodologyHtml } from "./methodology.js";
import {
  buildCompactDirectoryTokens,
  buildShowcaseCsp,
  renderShowcaseHtml,
} from "./showcase.js";
import {
  buildTokenDetailCsp,
  renderTokenDetailHtml,
  renderTokenNotFoundHtml,
} from "./token-detail.js";
import {
  isSafeWebsiteUrl,
  isValidSolanaMint,
  normalizeOfficialTelegramUrl,
  normalizeOfficialTwitterUrl,
  type PennysiaPrivateRegistryPayload,
  type PennysiaSsotRegistryPayload,
  type WorkerEnv,
} from "./types.js";
import { buildStrictCsp, escapeHtml, parseThemeFromCookieHeader } from "./ui-shared.js";

const MAX_OVERRIDE_BODY_BYTES = 16_384;

function resolveLiveTickKey(env: WorkerEnv): string | undefined {
  return env.PENNYSIA_TOKENS_API_KEY?.trim() || env.ADMIN_TOKEN?.trim() || undefined;
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      "strict-transport-security": "max-age=31536000; includeSubDomains",
      "referrer-policy": "strict-origin-when-cross-origin",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
      ...extraHeaders,
    },
  });
}

function htmlSecurityHeaders(
  csp: string,
  cacheControl: string,
): Record<string, string> {
  return {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": csp,
    "cache-control": cacheControl,
    vary: "Cookie",
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
  };
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]" || lower === "::1";
}

function resolveSiteOrigin(request: Request, url: URL): string {
  if (url.protocol === "https:" || isLocalHostname(url.hostname)) {
    return url.origin;
  }
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === "https") {
    return `https://${url.host}`;
  }
  const cfVisitor = request.headers.get("cf-visitor");
  if (cfVisitor) {
    try {
      const parsed = JSON.parse(cfVisitor) as { scheme?: unknown };
      if (typeof parsed.scheme === "string" && parsed.scheme.toLowerCase() === "https") {
        return `https://${url.host}`;
      }
    } catch {
      // Ignore malformed cf-visitor header
    }
  }
  return url.origin;
}

async function readJsonBodyBounded(
  request: Request,
): Promise<
  { ok: true; data: unknown } | { ok: false; status: number; error: string }
> {
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const parsedLength = Number(contentLength);
    if (
      Number.isFinite(parsedLength) &&
      parsedLength > MAX_OVERRIDE_BODY_BYTES
    ) {
      return {
        ok: false,
        status: 413,
        error: "Request body exceeds size limit",
      };
    }
  }

  let text = "";
  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_OVERRIDE_BODY_BYTES) {
          await reader.cancel().catch(() => {});
          return {
            ok: false,
            status: 413,
            error: "Request body exceeds size limit",
          };
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, status: 400, error: "Failed to read request body" };
    } finally {
      reader.releaseLock();
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    text = new TextDecoder().decode(combined);
  }

  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Request body must be valid JSON" };
  }
}

function isAllowedTickOrigin(rawOrigin: string, siteOrigin: string): boolean {
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.origin === siteOrigin) return true;
    const host = parsed.hostname.toLowerCase();
    if (isLocalHostname(host) && isLocalHostname(new URL(siteOrigin).hostname)) {
      return parsed.port === new URL(siteOrigin).port;
    }
    if (
      parsed.protocol === "https:" &&
      (host === "pennysia.com" || host.endsWith(".pennysia.com"))
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function isValidLiveSameOriginRequest(request: Request, siteOrigin: string): boolean {
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase() ?? null;
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return false;
  }
  const originHdr = request.headers.get("origin") ?? request.headers.get("referer");
  if (originHdr !== null && !isAllowedTickOrigin(originHdr, siteOrigin)) {
    return false;
  }
  return fetchSite === "same-origin" || originHdr !== null;
}

export async function handleRequest(
  request: Request,
  env: WorkerEnv,
  registryOptions: GetPrivateRegistryOptions = {},
): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method.toUpperCase();
  const siteOrigin = resolveSiteOrigin(request, url);

  // 0. Static Pennysia brand SVG assets (/favicon.svg, /icon.svg, /brand/logo-on-light.svg)
  if (
    (pathname === "/favicon.svg" || pathname === "/icon.svg") &&
    (method === "GET" || method === "HEAD")
  ) {
    return new Response(method === "HEAD" ? null : PENNYSIA_FAVICON_SVG, {
      status: 200,
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": "public, max-age=86400",
        "strict-transport-security": "max-age=31536000; includeSubDomains",
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-content-type-options": "nosniff",
      },
    });
  }

  if (
    pathname === "/brand/logo-on-light.svg" &&
    (method === "GET" || method === "HEAD")
  ) {
    return new Response(method === "HEAD" ? null : PENNYSIA_LOGO_LIGHT_SVG, {
      status: 200,
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": "public, max-age=86400",
        "strict-transport-security": "max-age=31536000; includeSubDomains",
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-content-type-options": "nosniff",
      },
    });
  }

  if (
    pathname === "/brand/logo-on-dark.svg" &&
    (method === "GET" || method === "HEAD")
  ) {
    return new Response(method === "HEAD" ? null : PENNYSIA_LOGO_DARK_SVG, {
      status: 200,
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": "public, max-age=86400",
        "strict-transport-security": "max-age=31536000; includeSubDomains",
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-content-type-options": "nosniff",
      },
    });
  }

  // 0b. SEO & crawler endpoints (/robots.txt, /sitemap.xml)
  if (pathname === "/robots.txt" && (method === "GET" || method === "HEAD")) {
    const robots = [
      "User-agent: *",
      "Allow: /",
      "Disallow: /private/",
      "Disallow: /admin",
      `Sitemap: ${siteOrigin}/sitemap.xml`,
      "",
    ].join("\n");
    return new Response(method === "HEAD" ? null : robots, {
      status: 200,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=3600",
        "strict-transport-security": "max-age=31536000; includeSubDomains",
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-content-type-options": "nosniff",
      },
    });
  }

  if (pathname === "/sitemap.xml" && (method === "GET" || method === "HEAD")) {
    const snapshot = await getPrivateRegistry(env, registryOptions);
    const publicTokens = selectShowcaseTokens(snapshot).slice(0, 500);
    const lastMod = new Date(
      snapshot.updatedAt > 0 ? snapshot.updatedAt : Date.now(),
    )
      .toISOString()
      .slice(0, 10);
    const urls = [
      `  <url><loc>${escapeHtml(siteOrigin)}/</loc><lastmod>${lastMod}</lastmod><changefreq>hourly</changefreq><priority>1.0</priority></url>`,
      `  <url><loc>${escapeHtml(siteOrigin)}/methodology</loc><lastmod>${lastMod}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>`,
      ...publicTokens.map(
        (t) =>
          `  <url><loc>${escapeHtml(siteOrigin)}/token/${encodeURIComponent(t.mint)}</loc><lastmod>${lastMod}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`,
      ),
    ].join("\n");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
    return new Response(method === "HEAD" ? null : xml, {
      status: 200,
      headers: {
        "content-type": "application/xml; charset=utf-8",
        "cache-control": "public, max-age=3600",
        "strict-transport-security": "max-age=31536000; includeSubDomains",
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-content-type-options": "nosniff",
      },
    });
  }

  const initialTheme = parseThemeFromCookieHeader(
    request.headers.get("cookie"),
  );

  // 1. Public Asset Directory: GET / (and HEAD /)
  if (pathname === "/" && (method === "GET" || method === "HEAD")) {
    const snapshot = await getPrivateRegistry(env, registryOptions);
    const publicTokens = selectShowcaseTokens(snapshot);
    const nonce = generateCspNonce();
    const tickToken = await createLiveTickToken(
      resolveLiveTickKey(env),
      registryOptions.nowMs,
    );
    const html = renderShowcaseHtml({
      tokens: publicTokens,
      sourcesActive: snapshot.sourcesActive,
      updatedAt: snapshot.updatedAt,
      nonce,
      tickToken,
      upbAppUrl: env.UPB_APP_URL,
      siteOrigin,
      snapshot,
      theme: initialTheme,
    });

    return new Response(method === "HEAD" ? null : html, {
      status: 200,
      headers: htmlSecurityHeaders(
        buildShowcaseCsp(nonce),
        "private, no-store",
      ),
    });
  }

  // 1b. Public Trust & Filtration Methodology page: GET /methodology (and HEAD /methodology)
  if (
    (pathname === "/methodology" || pathname === "/methodology/") &&
    (method === "GET" || method === "HEAD")
  ) {
    const snapshot = await getPrivateRegistry(env, registryOptions);
    const publicTokens = selectShowcaseTokens(snapshot);
    const nonce = generateCspNonce();
    const tickToken = await createLiveTickToken(
      resolveLiveTickKey(env),
      registryOptions.nowMs,
    );
    const html = renderMethodologyHtml({
      snapshot,
      publicTokens,
      nonce,
      tickToken,
      tradeBaseUrl: env.UPB_APP_URL,
      siteOrigin,
      initialTheme,
    });
    return new Response(method === "HEAD" ? null : html, {
      status: 200,
      headers: htmlSecurityHeaders(
        buildMethodologyCsp(nonce),
        "private, no-store",
      ),
    });
  }

  // 1c. Operator Token Management Console shell: GET /admin (zero sensitive data in SSR HTML)
  if ((pathname === "/admin" || pathname === "/admin/") && (method === "GET" || method === "HEAD")) {
    const nonce = generateCspNonce();
    const html = renderAdminConsoleHtml({
      nonce,
      siteOrigin,
      theme: initialTheme ?? "dark",
    });
    return new Response(method === "HEAD" ? null : html, {
      status: 200,
      headers: {
        ...htmlSecurityHeaders(buildAdminCsp(nonce), "private, no-store"),
        "x-robots-tag": "noindex, nofollow",
      },
    });
  }

  // 2. Public Dedicated Asset Detail Page: GET /token/:mint (and HEAD /token/:mint)
  if (
    pathname.startsWith("/token/") &&
    (method === "GET" || method === "HEAD")
  ) {
    const rawSegment = pathname.slice("/token/".length);
    const nonce = generateCspNonce();
    const csp = buildTokenDetailCsp(nonce);
    const notFoundCsp = buildStrictCsp(nonce);

    // Reject multi-segment paths like /token/foo/bar
    if (rawSegment.length === 0 || rawSegment.includes("/")) {
      const html = renderTokenNotFoundHtml({
        nonce,
        upbAppUrl: env.UPB_APP_URL,
        theme: initialTheme,
      });
      return new Response(method === "HEAD" ? null : html, {
        status: 404,
        headers: htmlSecurityHeaders(notFoundCsp, "no-store"),
      });
    }

    let mint: string;
    try {
      mint = decodeURIComponent(rawSegment);
    } catch {
      const html = renderTokenNotFoundHtml({
        nonce,
        upbAppUrl: env.UPB_APP_URL,
        theme: initialTheme,
      });
      return new Response(method === "HEAD" ? null : html, {
        status: 404,
        headers: htmlSecurityHeaders(notFoundCsp, "no-store"),
      });
    }

    if (!isValidSolanaMint(mint)) {
      const html = renderTokenNotFoundHtml({
        mint,
        nonce,
        upbAppUrl: env.UPB_APP_URL,
        theme: initialTheme,
      });
      return new Response(method === "HEAD" ? null : html, {
        status: 404,
        headers: htmlSecurityHeaders(notFoundCsp, "no-store"),
      });
    }

    const snapshot = await getPrivateRegistry(env, registryOptions);
    const blockedSet = new Set(snapshot.blockedMints);
    const token = !blockedSet.has(mint)
      ? snapshot.tokens.find((t) => t.mint === mint && t.status !== "blocked")
      : undefined;

    if (!token) {
      const html = renderTokenNotFoundHtml({
        mint,
        nonce,
        upbAppUrl: env.UPB_APP_URL,
        theme: initialTheme,
      });
      return new Response(method === "HEAD" ? null : html, {
        status: 404,
        headers: htmlSecurityHeaders(notFoundCsp, "no-store"),
      });
    }

    const needsSparkline =
      !token.market.sparkline7d || token.market.sparkline7d.length < 2;
    const needsJupDetail =
      token.market.circulatingSupply === null ||
      token.market.totalSupply === null ||
      token.market.change1hPct === null ||
      token.risk.topHoldersPct === null ||
      token.risk.organicScore === null ||
      token.risk.mintAuthorityRevoked === null ||
      token.risk.freezeAuthorityRevoked === null;
    const needsRpcAuth =
      token.risk.mintAuthorityRevoked === null ||
      token.risk.freezeAuthorityRevoked === null;

    const [
      pools,
      profile,
      jupChart7d,
      jupChart1m,
      jupChart1y,
      onDemandJupMap,
      onDemandRpcMap,
    ] = await Promise.all([
      fetchSolanaTokenPools(token.mint, {
        fetchImpl: registryOptions.fetchImpl,
        nowMs: registryOptions.nowMs,
        bypassCache: registryOptions.bypassCache,
      }),
      fetchCoinGeckoTokenProfile(token.coingeckoId, {
        apiKey: env.COINGECKO_API_KEY,
        plan: env.COINGECKO_PLAN,
        fetchImpl: registryOptions.fetchImpl,
        nowMs: registryOptions.nowMs,
        bypassCache: registryOptions.bypassCache,
      }),
      fetchJupiterChartWithVolume(token.mint, "7d", {
        fetchImpl: registryOptions.fetchImpl,
        nowMs: registryOptions.nowMs,
        bypassCache: registryOptions.bypassCache,
      }),
      fetchJupiterChartWithVolume(token.mint, "1m", {
        fetchImpl: registryOptions.fetchImpl,
        nowMs: registryOptions.nowMs,
        bypassCache: registryOptions.bypassCache,
      }),
      fetchJupiterChartWithVolume(token.mint, "1y", {
        fetchImpl: registryOptions.fetchImpl,
        nowMs: registryOptions.nowMs,
        bypassCache: registryOptions.bypassCache,
      }),
      needsJupDetail
        ? fetchJupiterTokensByMints([token.mint], {
            apiKey: env.JUPITER_API_KEY,
            fetchImpl: registryOptions.fetchImpl,
            timeoutMs: 2_500,
          })
        : Promise.resolve(new Map()),
      needsRpcAuth
        ? inspectSolanaMintsOnChain([token.mint], {
            rpcUrl: env.SOLANA_RPC_URL,
            fetchImpl: registryOptions.fetchImpl,
            nowMs: registryOptions.nowMs,
            timeoutMs: 2_500,
          })
        : Promise.resolve(new Map()),
    ]);

    const onDemandSpark = jupChart7d?.closes ?? null;
    const spark1m = jupChart1m?.closes ?? null;
    const spark1y = jupChart1y?.closes ?? null;

    // Fallback to CoinGecko total_volumes ONLY when Jupiter Datapi has no volume for this mint
    const cgVolFallback =
      (!jupChart7d?.volumes || jupChart7d.volumes.length < 2) && token.coingeckoId
        ? await fetchCoinGeckoMarketChartVolume(token.coingeckoId, 7, {
            apiKey: env.COINGECKO_API_KEY,
            plan: env.COINGECKO_PLAN,
            fetchImpl: registryOptions.fetchImpl,
            nowMs: registryOptions.nowMs,
            bypassCache: registryOptions.bypassCache,
          })
        : null;

    const volume7d = jupChart7d?.volumes ?? cgVolFallback?.volumes ?? null;
    const volumeDir7d = jupChart7d?.dirs ?? cgVolFallback?.dirs ?? null;
    const volumeRolling7d = !jupChart7d?.volumes && Boolean(cgVolFallback?.rollingSubDay);

    const onDemandJup = onDemandJupMap.get(token.mint) ?? null;
    const onDemandRpc = onDemandRpcMap.get(token.mint) ?? null;
    const rpcValid = Boolean(onDemandRpc && onDemandRpc.exists && onDemandRpc.isInitialized);
    const mergedSpark =
      needsSparkline && onDemandSpark && onDemandSpark.length >= 2
        ? onDemandSpark
        : token.market.sparkline7d;

    const derived7d =
      token.market.change7dPct === null &&
      mergedSpark &&
      mergedSpark.length >= 24 &&
      typeof mergedSpark[0] === "number" &&
      typeof mergedSpark[mergedSpark.length - 1] === "number" &&
      mergedSpark[0] > 0 &&
      mergedSpark[mergedSpark.length - 1]! > 0
        ? ((mergedSpark[mergedSpark.length - 1]! - mergedSpark[0]) /
            mergedSpark[0]) *
          100
        : token.market.change7dPct;

    const prevProv = token.market.provenance ?? {};
    const mergedMarket = {
      ...token.market,
      change1hPct: token.market.change1hPct ?? onDemandJup?.change1hPct ?? null,
      change24hPct: token.market.change24hPct ?? onDemandJup?.change24hPct ?? null,
      change7dPct: derived7d,
      marketCapUsd: token.market.marketCapUsd ?? onDemandJup?.marketCapUsd ?? null,
      fdvUsd: token.market.fdvUsd ?? onDemandJup?.fdvUsd ?? null,
      volume24hUsd: token.market.volume24hUsd ?? onDemandJup?.volume24hUsd ?? null,
      volume1hUsd: token.market.volume1hUsd ?? onDemandJup?.volume1hUsd ?? null,
      liquidityUsd: token.market.liquidityUsd ?? onDemandJup?.liquidityUsd ?? null,
      holders: token.market.holders ?? onDemandJup?.holders ?? null,
      circulatingSupply:
        token.market.circulatingSupply ?? onDemandJup?.circulatingSupply ?? null,
      totalSupply: token.market.totalSupply ?? onDemandJup?.totalSupply ?? null,
      trades1h: token.market.trades1h ?? onDemandJup?.trades1h ?? null,
      traders1h: token.market.traders1h ?? onDemandJup?.traders1h ?? null,
      trades24h: token.market.trades24h ?? onDemandJup?.trades24h ?? null,
      traders24h: token.market.traders24h ?? onDemandJup?.traders24h ?? null,
      sparkline7d: mergedSpark,
      provenance: {
        ...prevProv,
        change24h:
          prevProv.change24h ??
          (token.market.change24hPct === null &&
          onDemandJup?.change24hPct !== null &&
          onDemandJup?.change24hPct !== undefined
            ? "jupiter"
            : null),
        marketCap:
          prevProv.marketCap ??
          (token.market.marketCapUsd === null &&
          onDemandJup?.marketCapUsd !== null &&
          onDemandJup?.marketCapUsd !== undefined
            ? "jupiter"
            : null),
        volume24h:
          prevProv.volume24h ??
          (token.market.volume24hUsd === null &&
          onDemandJup?.volume24hUsd !== null &&
          onDemandJup?.volume24hUsd !== undefined
            ? "jupiter"
            : null),
        liquidity:
          prevProv.liquidity ??
          (token.market.liquidityUsd === null &&
          onDemandJup?.liquidityUsd !== null &&
          onDemandJup?.liquidityUsd !== undefined
            ? "jupiter"
            : null),
        holders:
          prevProv.holders ??
          (token.market.holders === null &&
          onDemandJup?.holders !== null &&
          onDemandJup?.holders !== undefined
            ? "jupiter"
            : null),
      },
    };

    const mergedRisk = {
      ...token.risk,
      mintAuthorityRevoked:
        token.risk.mintAuthorityRevoked ??
        (rpcValid ? onDemandRpc!.mintAuthority === null : null) ??
        onDemandJup?.mintAuthorityRevoked ??
        null,
      freezeAuthorityRevoked:
        token.risk.freezeAuthorityRevoked ??
        (rpcValid ? onDemandRpc!.freezeAuthority === null : null) ??
        onDemandJup?.freezeAuthorityRevoked ??
        null,
      topHoldersPct: token.risk.topHoldersPct ?? onDemandJup?.topHoldersPct ?? null,
      devBalancePct: token.risk.devBalancePct ?? onDemandJup?.devBalancePct ?? null,
      organicScore: token.risk.organicScore ?? onDemandJup?.organicScore ?? null,
      rpcVerified: token.risk.rpcVerified ?? (rpcValid ? true : null),
      metadataMutable:
        token.risk.metadataMutable ??
        (rpcValid ? onDemandRpc!.extensions.metadataMutable : null),
    };

    if (onDemandJup || rpcValid) {
      const originInfo = classifyTokenOrigin({
        mint: token.mint,
        symbol: token.symbol,
        name: token.name,
        lists: token.lists,
        sources: token.sources,
        launchpad: token.launchpad ?? null,
      });
      const isCoreCurated =
        token.sources.includes("pennysia") ||
        token.sources.includes("kv-override");
      const admissionSources = new Set([
        "tokens.xyz",
        "jupiter",
        "sanctum",
        "raydium",
        "orca",
        "backpack",
        "sunrise",
      ]);
      const admissionSourceCount = token.sources.filter((s) =>
        admissionSources.has(s),
      ).length;
      mergedRisk.flags = computeTokenRiskFlags({
        advisory: token.advisory,
        mintAuthorityRevoked: mergedRisk.mintAuthorityRevoked,
        freezeAuthorityRevoked: mergedRisk.freezeAuthorityRevoked,
        organicScore: mergedRisk.organicScore,
        topHoldersPct: mergedRisk.topHoldersPct ?? null,
        devBalancePct: mergedRisk.devBalancePct ?? null,
        liquidityUsd: mergedMarket.liquidityUsd,
        sellVolume24hUsd: mergedRisk.sellVolume24hUsd ?? null,
        numSells24h: mergedRisk.numSells24h ?? null,
        priceDivergencePct: token.priceDivergencePct ?? null,
        rpcVerified: mergedRisk.rpcVerified ?? null,
        metadataMutable: mergedRisk.metadataMutable ?? null,
        graduatedPool: mergedRisk.graduatedPool ?? null,
        rugcheckScore: mergedRisk.rugcheckScore ?? null,
        lpLockedPct: mergedRisk.lpLockedPct ?? null,
        roundtripSellable: mergedRisk.roundtripSellable ?? null,
        expectedIssuerAuthority: originInfo.expectedIssuerAuthority,
        admissionSourceCount,
        isCoreCurated,
      });
    }

    const enrichedToken =
      onDemandJup || rpcValid || mergedSpark !== token.market.sparkline7d || derived7d !== token.market.change7dPct
        ? {
            ...token,
            decimals:
              token.decimals ?? (rpcValid ? onDemandRpc!.decimals : null) ?? onDemandJup?.decimals ?? null,
            program: rpcValid ? onDemandRpc!.program : token.program,
            market: mergedMarket,
            risk: mergedRisk,
          }
        : token;

    const tickToken = await createLiveTickToken(
      resolveLiveTickKey(env),
      registryOptions.nowMs,
    );
    const html = renderTokenDetailHtml({
      token: enrichedToken,
      searchTokens: selectShowcaseTokens(snapshot),
      pools,
      profile,
      sparkline1m: spark1m,
      sparkline1y: spark1y,
      volume7d,
      volumeDir7d,
      volumeRolling7d,
      volume1m: jupChart1m?.volumes ?? null,
      volumeDir1m: jupChart1m?.dirs ?? null,
      volume1y: jupChart1y?.volumes ?? null,
      volumeDir1y: jupChart1y?.dirs ?? null,
      updatedAt: snapshot.updatedAt,
      nonce,
      tickToken,
      upbAppUrl: env.UPB_APP_URL,
      siteOrigin,
      theme: initialTheme,
    });

    return new Response(method === "HEAD" ? null : html, {
      status: 200,
      headers: htmlSecurityHeaders(
        csp,
        "private, no-store",
      ),
    });
  }

  // 3. Health & observability probe: GET /health (no tokens, mints, or secrets leaked)
  if (pathname === "/health" && (method === "GET" || method === "HEAD")) {
    const snapshot = await getPrivateRegistry(env, registryOptions);
    const telemetry = getRegistryCacheTelemetry(env, registryOptions.nowMs);
    let pricedCount = 0;
    let categorizedCount = 0;
    for (const token of snapshot.tokens) {
      if (token.market.priceUsd !== null) pricedCount += 1;
      if (token.lists.length > 0) categorizedCount += 1;
    }
    return new Response(
      method === "HEAD"
        ? null
        : JSON.stringify({
            ok: true,
            count: snapshot.verifiedCount,
            totalCount: snapshot.totalCount,
            pricedCount,
            categorizedCount,
            cacheState: telemetry.cacheState,
            sourcesActive: snapshot.sourcesActive,
          }),
      {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      },
    );
  }

  // 3b. Same-origin HMAC-gated live price ticks (15s shared Jupiter Price v3 batch cache, zero CORS)
  if (pathname === "/_live/ticks" && method === "GET") {
    if (!isValidLiveSameOriginRequest(request, siteOrigin)) {
      return opaqueNotFound();
    }
    const tokenOk = await verifyLiveTickToken(
      request.headers.get("x-pennysia-tick-token"),
      resolveLiveTickKey(env),
      registryOptions.nowMs,
    );
    if (!tokenOk) {
      return opaqueNotFound();
    }

    const snapshot = await getPrivateRegistry(env, registryOptions);
    const blockedSet = new Set(snapshot.blockedMints);
    const singleMint = url.searchParams.get("mint");
    let targetMints: string[];

    if (singleMint !== null) {
      if (
        !isValidSolanaMint(singleMint) ||
        blockedSet.has(singleMint) ||
        !snapshot.tokens.some((t) => t.mint === singleMint && t.status !== "blocked")
      ) {
        return opaqueNotFound();
      }
      targetMints = [singleMint];
    } else {
      const publicTokens = selectShowcaseTokens(snapshot);
      const seen = new Set<string>();
      const collected: string[] = [];
      for (const t of publicTokens.slice(0, 100)) {
        if (!seen.has(t.mint)) {
          seen.add(t.mint);
          collected.push(t.mint);
        }
      }
      // Always include top volume & biggest movers so the 4 hero cards tick live too
      const byVol = publicTokens
        .filter((t) => t.market.volume24hUsd !== null && t.market.volume24hUsd > 0)
        .sort((a, b) => (b.market.volume24hUsd ?? 0) - (a.market.volume24hUsd ?? 0));
      const byGain = publicTokens
        .filter((t) => t.market.change24hPct !== null && (t.market.liquidityUsd ?? 0) >= 10_000)
        .sort((a, b) => (b.market.change24hPct ?? -Infinity) - (a.market.change24hPct ?? -Infinity));
      for (const extra of [byVol[0], byGain[0], byGain[byGain.length - 1]]) {
        if (extra && !seen.has(extra.mint) && collected.length < 100) {
          seen.add(extra.mint);
          collected.push(extra.mint);
        }
      }
      targetMints = collected;
    }

    const liveMap = await fetchJupiterLivePrices(targetMints, {
      apiKey: env.JUPITER_API_KEY,
      fetchImpl: registryOptions.fetchImpl,
      nowMs: registryOptions.nowMs,
      bypassCache: registryOptions.bypassCache,
    });

    const ticks: Record<string, [number, number | null]> = {};
    for (const [mint, tick] of liveMap) {
      ticks[mint] = [tick.priceUsd, tick.change24hPct];
    }
    return jsonResponse(
      {
        updatedAt: registryOptions.nowMs ?? Date.now(),
        ticks,
      },
      200,
    );
  }

  // 3c. Same-origin HMAC-gated compact directory catalog (keeps SSR GET / under Signal's 2 MiB preview limit)
  if (pathname === "/_live/catalog" && method === "GET") {
    if (!isValidLiveSameOriginRequest(request, siteOrigin)) {
      return opaqueNotFound();
    }
    const tokenOk = await verifyLiveTickToken(
      request.headers.get("x-pennysia-tick-token"),
      resolveLiveTickKey(env),
      registryOptions.nowMs,
    );
    if (!tokenOk) {
      return opaqueNotFound();
    }

    const snapshot = await getPrivateRegistry(env, registryOptions);
    const publicTokens = selectShowcaseTokens(snapshot);
    return jsonResponse(
      {
        updatedAt: snapshot.updatedAt,
        tokens: buildCompactDirectoryTokens(publicTokens),
      },
      200,
      { "cache-control": "private, max-age=60" },
    );
  }

  // 4. Strictly private token registry endpoints: GET /private/v1/tokens & GET /private/v2/tokens
  if (pathname === "/private/v1/tokens" && method === "GET") {
    const authorized = await verifyBearerSecret(
      request,
      env.PENNYSIA_TOKENS_API_KEY,
    );
    if (!authorized) {
      return opaqueNotFound();
    }

    const snapshot = await getPrivateRegistry(env, registryOptions);
    return jsonResponse(toPrivateApiSnapshot(snapshot), 200);
  }

  if (pathname === "/private/v2/tokens" && method === "GET") {
    const authorized = await verifyBearerSecret(
      request,
      env.PENNYSIA_TOKENS_API_KEY,
    );
    if (!authorized) {
      return opaqueNotFound();
    }

    const snapshot = await getPrivateRegistry(env, registryOptions);
    const ssot = toSsotApiSnapshot(snapshot);
    const ifNoneMatch = request.headers.get("if-none-match")?.trim();
    if (
      ifNoneMatch &&
      ifNoneMatch
        .split(",")
        .map((tag) => tag.trim())
        .some((tag) => tag === ssot.etag || tag === "*")
    ) {
      return new Response(null, {
        status: 304,
        headers: {
          etag: ssot.etag,
          "cache-control": "private, no-cache",
          "strict-transport-security": "max-age=31536000; includeSubDomains",
          "x-content-type-options": "nosniff",
          "x-robots-tag": "noindex, nofollow",
        },
      });
    }

    return jsonResponse(ssot, 200, {
      etag: ssot.etag,
      "cache-control": "private, no-cache",
    });
  }

  if (pathname === "/private/v1/perps/assets" && method === "GET") {
    const authorized = await verifyBearerSecret(
      request,
      env.PENNYSIA_TOKENS_API_KEY,
    );
    if (!authorized) {
      return opaqueNotFound();
    }

    const perpsAssets = getPerpsAssetsPayload();
    const ifNoneMatch = request.headers.get("if-none-match")?.trim();
    if (
      ifNoneMatch &&
      ifNoneMatch
        .split(",")
        .map((tag) => tag.trim())
        .some((tag) => tag === perpsAssets.etag || tag === "*")
    ) {
      return new Response(null, {
        status: 304,
        headers: {
          etag: perpsAssets.etag,
          "cache-control": "private, no-cache",
          "strict-transport-security": "max-age=31536000; includeSubDomains",
          "x-content-type-options": "nosniff",
          "x-robots-tag": "noindex, nofollow",
        },
      });
    }

    return jsonResponse(perpsAssets, 200, {
      etag: perpsAssets.etag,
      "cache-control": "private, no-cache",
    });
  }

  // 5. Strictly private admin endpoints: overrides, overview, on-chain inspect, sweep
  if (pathname === "/private/v1/admin/overview" && method === "GET") {
    const authorized = await verifyBearerSecret(request, env.ADMIN_TOKEN);
    if (!authorized) return opaqueNotFound();

    const forceRefresh = url.searchParams.get("refresh") === "1";
    if (forceRefresh) {
      invalidateRegistryCache(env.OVERRIDES_KV);
      invalidateRegistryCache();
    }
    const [snapshot, overrides, recentRuns] = await Promise.all([
      getPrivateRegistry(env, {
        ...registryOptions,
        ...(forceRefresh ? { bypassCache: true } : {}),
      }),
      listEffectiveOverrides(env),
      loadRecentPipelineRunsFromD1(env.REGISTRY_DB, 12),
    ]);
    const telemetry = getRegistryCacheTelemetry(env, registryOptions.nowMs);
    const overrideMints = new Set(overrides.map((o) => o.mint));
    const storageMode =
      env.OVERRIDES_KV && env.REGISTRY_DB
        ? "D1 + KV"
        : env.REGISTRY_DB
          ? "D1 Live"
          : env.OVERRIDES_KV
            ? "KV"
            : "Read-only";

    const tokens = snapshot.tokens.map((t) => ({
      mint: t.mint,
      symbol: t.symbol,
      name: t.name,
      decimals: t.decimals,
      program: t.program,
      status: t.status,
      advisory: t.advisory,
      trustTier: t.trustTier ?? null,
      origin: t.origin?.category ?? null,
      originLabel: t.origin?.label ?? null,
      lists: t.lists,
      sources: t.sources,
      listedOn: t.listedOn ?? [],
      logoUrl: t.logoUrl,
      coingeckoId: t.coingeckoId,
      website: t.website,
      socials: t.socials ?? null,
      notes: t.notes,
      createdAtMs: t.risk.createdAtMs ?? null,
      hasOverride: overrideMints.has(t.mint),
      priceUsd: t.market.priceUsd,
      marketCapUsd: t.market.marketCapUsd,
      marketCapScope:
        t.market.marketCapUsd === null
          ? null
          : t.market.provenance?.marketCap === "coingecko"
            ? "global"
            : "solana",
      volume24hUsd: t.market.volume24hUsd,
      volumeScope:
        t.market.volume24hUsd === null
          ? null
          : t.market.provenance?.volume24h === "coingecko"
            ? "global"
            : "solana",
      solanaVolume24hUsd: t.market.solanaVolume24hUsd ?? null,
      liquidityUsd: t.market.liquidityUsd,
      holders: t.market.holders,
      provenance: t.market.provenance ?? null,
      riskFlags: (t.risk.flags ?? []).map((f) => f.label),
    }));

    return jsonResponse(
      {
        updatedAt: snapshot.updatedAt,
        cacheState: telemetry.cacheState,
        cacheAgeMs: telemetry.cacheAgeMs,
        storageMode,
        totalCount: snapshot.totalCount,
        verifiedCount: snapshot.verifiedCount,
        sourcesActive: snapshot.sourcesActive,
        lists: snapshot.lists,
        pipeline: snapshot.pipeline ?? null,
        overrides,
        blockedMints: snapshot.blockedMints,
        recentRuns,
        tokens,
      },
      200,
    );
  }

  if (pathname === "/private/v1/admin/inspect" && method === "GET") {
    const authorized = await verifyBearerSecret(request, env.ADMIN_TOKEN);
    if (!authorized) return opaqueNotFound();

    const mint = url.searchParams.get("mint")?.trim() ?? "";
    if (!isValidSolanaMint(mint)) {
      return jsonResponse(
        { error: "mint must be a valid 32-byte Base58 Solana address" },
        400,
      );
    }

    const [jupMap, rpcMap] = await Promise.all([
      fetchJupiterTokensByMints([mint], {
        apiKey: env.JUPITER_API_KEY,
        fetchImpl: registryOptions.fetchImpl,
      }),
      inspectSolanaMintsOnChain([mint], {
        rpcUrl: env.SOLANA_RPC_URL,
        fetchImpl: registryOptions.fetchImpl,
      }),
    ]);
    const jup = jupMap.get(mint);
    const rpc = rpcMap.get(mint);
    return jsonResponse(
      {
        mint,
        existsOnChain: rpc?.exists ?? null,
        symbol: jup?.symbol ?? null,
        name: jup?.name ?? null,
        decimals: rpc?.decimals ?? jup?.decimals ?? null,
        program: rpc?.program ?? jup?.program ?? "spl-token",
        logoUrl: jup?.logoUrl ?? null,
        website: jup?.website && isSafeWebsiteUrl(jup.website) ? jup.website : null,
        twitter: normalizeOfficialTwitterUrl(jup?.twitter),
        telegram: normalizeOfficialTelegramUrl(jup?.telegram),
        priceUsd: jup?.priceUsd ?? null,
        liquidityUsd: jup?.liquidityUsd ?? null,
        holders: jup?.holders ?? null,
        createdAtMs: jup?.createdAtMs ?? null,
        mintAuthorityRevoked:
          rpc?.exists ? rpc.mintAuthority === null : (jup?.mintAuthorityRevoked ?? null),
        freezeAuthorityRevoked:
          rpc?.exists ? rpc.freezeAuthority === null : (jup?.freezeAuthorityRevoked ?? null),
      },
      200,
    );
  }

  if (
    pathname === "/private/v1/overrides" ||
    pathname.startsWith("/private/v1/overrides/")
  ) {
    const authorized = await verifyBearerSecret(request, env.ADMIN_TOKEN);
    if (!authorized) {
      return opaqueNotFound();
    }

    if (!env.OVERRIDES_KV && !env.REGISTRY_DB) {
      return jsonResponse(
        { error: "Neither OVERRIDES_KV nor REGISTRY_DB binding is configured" },
        503,
      );
    }

    if (pathname === "/private/v1/overrides" && method === "GET") {
      const overrides = await listEffectiveOverrides(env);
      return jsonResponse({ overrides, count: overrides.length }, 200);
    }

    if (pathname === "/private/v1/overrides" && method === "POST") {
      const parsed = await readJsonBodyBounded(request);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, parsed.status);
      }

      const result = await upsertLiveOverride(env, parsed.data);
      if (!result.ok) {
        return jsonResponse(
          { error: "Invalid override payload", details: result.errors },
          400,
        );
      }

      console.log(
        JSON.stringify({
          message: "override upserted",
          mint: result.override.mint,
          status: result.override.status,
        }),
      );
      return jsonResponse({ ok: true, override: result.override }, 200);
    }

    if (pathname.startsWith("/private/v1/overrides/") && method === "DELETE") {
      const rawMint = pathname.slice("/private/v1/overrides/".length);
      let mint: string;
      try {
        mint = decodeURIComponent(rawMint);
      } catch {
        return jsonResponse({ error: "Invalid mint path encoding" }, 400);
      }

      if (!isValidSolanaMint(mint)) {
        return jsonResponse(
          { error: "mint must be a valid 32-byte Base58 Solana address" },
          400,
        );
      }

      const deleted = await deleteLiveOverride(env, mint);
      console.log(
        JSON.stringify({
          message: "override deleted",
          mint,
          deleted,
        }),
      );
      return jsonResponse({ ok: true, mint, deleted }, 200);
    }

    return opaqueNotFound();
  }

  // 5b. Private admin manual verification & revocation sweep trigger: POST /private/v1/sweep
  if (pathname === "/private/v1/sweep" && method === "POST") {
    const authorized = await verifyBearerSecret(request, env.ADMIN_TOKEN);
    if (!authorized) {
      return opaqueNotFound();
    }

    const sweep = await runScheduledVerificationSweep(env, {
      fetchImpl: registryOptions.fetchImpl,
      nowMs: registryOptions.nowMs,
    });
    invalidateRegistryCache(env.OVERRIDES_KV);
    return jsonResponse({ ok: true, sweep }, 200);
  }

  // 6. All other routes (including any public JSON paths) return opaque 404
  return opaqueNotFound();
}

/**
 * Cloudflare Worker entrypoint serving:
 * - Public SSR directory on GET / and dedicated asset detail on GET /token/:mint
 * - Private Bearer-authenticated HTTP API on /private/v1/*
 * - Direct Worker RPC via Service Binding (`getPrivateRegistry()`)
 */
export class PennysiaTokensWorker extends WorkerEntrypoint<WorkerEnv> {
  override async fetch(request: Request): Promise<Response> {
    try {
      return await handleRequest(request, this.env, {
        waitUntil: (promise) => this.ctx.waitUntil(promise),
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          message: "unhandled worker error",
          error: err instanceof Error ? err.message : String(err),
        }),
      );
      return new Response("Internal Server Error", {
        status: 500,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }
  }

  /**
   * Cloudflare Cron Trigger (every 10 minutes): runs incremental multi-venue
   * ingestion, Solana RPC + RugCheck auto-verification, and auto-revocation into D1.
   */
  override async scheduled(_controller: ScheduledController): Promise<void> {
    const result = await runScheduledVerificationSweep(this.env);
    invalidateRegistryCache(this.env.OVERRIDES_KV);
    await getPrivateRegistry(this.env).catch(() => {});
    console.log(
      JSON.stringify({
        message: "scheduled verification sweep complete",
        ...result,
      }),
    );
  }

  /**
   * Service Binding RPC method for trusted Pennysia Workers (zero internet hop).
   */
  async getPrivateRegistry(): Promise<PennysiaPrivateRegistryPayload> {
    const snapshot = await getPrivateRegistry(this.env, {
      waitUntil: (promise) => this.ctx.waitUntil(promise),
    });
    return toPrivateApiSnapshot(snapshot);
  }

  /**
   * Service Binding RPC method returning the full SSOT v2 payload (origin, issuer,
   * venue listings, genesis/createdAtMs, scope-separated metrics, buy/sell flow, sparklines).
   */
  async getSsotRegistry(): Promise<PennysiaSsotRegistryPayload> {
    const snapshot = await getPrivateRegistry(this.env, {
      waitUntil: (promise) => this.ctx.waitUntil(promise),
    });
    return toSsotApiSnapshot(snapshot);
  }
}

export default PennysiaTokensWorker;
