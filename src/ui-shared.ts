import {
  buildDotMatrixField,
  renderDotMatrixPathsMarkup,
  resolveChartToneColor,
} from "./dot-chart.js";
import { CURATED_LIST_SPECS, isSafeHttpsUrl, type RegistryToken } from "./types.js";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Safely serializes JSON for embedding inside a <script type="application/json"> tag
 * so HTML/script breakouts (</script>, <!--, etc.) are structurally impossible.
 */
export function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

export function buildStrictCsp(nonce: string): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "img-src 'self' https: data:",
    "font-src 'self'",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join("; ");
}

export function shortenMint(mint: string): string {
  if (mint.length <= 10) return mint;
  return `${mint.slice(0, 4)}...${mint.slice(-4)}`;
}

export function formatUpdatedDate(updatedAt: number): string {
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return "—";
  return new Date(updatedAt).toISOString().slice(0, 10);
}

export function formatSourceLabel(source: string): string {
  switch (source) {
    case "pennysia":
      return "Pennysia";
    case "tokens.xyz":
      return "tokens.xyz";
    case "jupiter":
      return "Jupiter";
    case "sanctum":
      return "Sanctum";
    case "raydium":
      return "Raydium";
    case "orca":
      return "Orca";
    case "backpack":
      return "Backpack";
    case "sunrise":
      return "Sunrise";
    case "launchpads":
      return "Launchpads";
    case "pump.fun":
      return "Pump.fun";
    case "pumpswap":
      return "PumpSwap";
    case "raydium-launchlab":
      return "Raydium LaunchLab";
    case "letsbonk.fun":
      return "LetsBonk.fun";
    case "meteora":
    case "met-dbc":
      return "Meteora";
    case "dexscreener":
      return "DexScreener";
    case "rugcheck":
      return "RugCheck";
    case "coingecko":
      return "CoinGecko";
    case "kv-override":
      return "Override";
    default:
      return source;
  }
}

export function formatListLabel(listId: string): string {
  const spec = CURATED_LIST_SPECS.find((s) => s.id === listId);
  return spec ? spec.label : listId;
}

const SUBSCRIPT_DIGITS = ["₀", "₁", "₂", "₃", "₄", "₅", "₆", "₇", "₈", "₉"];

function toSubscriptInt(n: number): string {
  return String(n)
    .split("")
    .map((ch) => SUBSCRIPT_DIGITS[Number(ch)] ?? ch)
    .join("");
}

export function formatPriceUsd(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return "—";
  if (price === 0) return "$0.00";
  const sign = price < 0 ? "-" : "";
  const abs = Math.abs(price);
  if (abs >= 10) {
    return `${sign}$${abs.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (abs >= 1) {
    return `${sign}$${abs.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    })}`;
  }
  if (abs >= 0.01) {
    return `${sign}$${abs.toFixed(4)}`;
  }
  if (abs >= 0.0001) {
    return `${sign}$${abs.toFixed(6)}`;
  }
  // Compact subscript zero notation (e.g. $0.0₅204 for BONK) so micro-prices stay crisp on mobile
  const expStr = abs.toExponential(2); // e.g. "2.04e-6"
  const match = /^(\d)\.(\d+)e-(\d+)$/.exec(expStr);
  if (match) {
    const leadingZeros = Number(match[3]) - 1;
    const sigDigits = `${match[1]}${match[2]}`;
    if (leadingZeros >= 4) {
      return `${sign}$0.0${toSubscriptInt(leadingZeros)}${sigDigits}`;
    }
  }
  return `${sign}$${abs.toPrecision(3)}`;
}

export function formatChangePct(pct: number | null): {
  text: string;
  tone: "pos" | "neg" | "flat";
} {
  if (pct === null || !Number.isFinite(pct)) {
    return { text: "—", tone: "flat" };
  }
  const absVal = Math.abs(pct);
  if (absVal < 0.005) {
    return { text: "0.00%", tone: "flat" };
  }
  const rounded = absVal >= 100 ? absVal.toFixed(1) : absVal.toFixed(2);
  if (pct > 0) {
    return { text: `▲ ${rounded}%`, tone: "pos" };
  }
  if (pct < 0) {
    return { text: `▼ ${rounded}%`, tone: "neg" };
  }
  return { text: "0.00%", tone: "flat" };
}

export function formatCompactUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(abs < 10 ? 2 : 0)}`;
}

export function formatCompactNumber(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function formatInteger(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return Math.trunc(value).toLocaleString("en-US");
}

/**
 * Slices the exact trailing 1-day (24h) real observations from a 7-day sparkline series.
 * For hourly 7D feeds (168 pts), returns the trailing 25 hourly points (24 hourly intervals = 1D).
 * Returns null if the input does not have at least 2 real points.
 */
export function sliceSparkline24h(
  sparkline7d: readonly number[] | null | undefined,
): readonly number[] | null {
  if (!sparkline7d || sparkline7d.length < 2) return null;
  if (sparkline7d.length >= 140) return sparkline7d.slice(-25);
  if (sparkline7d.length <= 7) return sparkline7d;
  const count = Math.max(2, Math.round((sparkline7d.length - 1) / 7) + 1);
  return sparkline7d.slice(-count);
}

/**
 * Renders Pennysia's signature LED dot-matrix sparkline (`DotSpark`) from real
 * observed points using pure SVG attributes (zero inline styles).
 * Fails closed to a muted em-dash when no real points exist.
 */
export function renderMiniSparklineSvg(
  points: readonly number[] | null | undefined,
  options: {
    width?: number;
    height?: number;
    tone?: "pos" | "neg" | "flat";
    className?: string;
    variant?: "mini" | "list" | "card";
    showArea?: boolean;
    gradId?: string;
  } = {},
): string {
  if (!points || points.length < 2) {
    return `<span class="spark-empty" aria-label="No sparkline data">&mdash;</span>`;
  }

  const variant =
    options.variant ?? (options.width && options.width >= 200 ? "card" : "mini");
  const isCard = variant === "card";
  const isList = variant === "list";
  // Exact 1:1 mirror of apps/web ResponsiveDotSpark / DotSpark.tsx physical pitch:
  // Hero card (4-col ~315x88): 64x22 @ 0.63 (~5.0px X / 4.0px Y pitch matching desktop 0.9 zoom);
  // Explore TokenList (255x44): 60x16 @ 0.52 (0.58 * 0.9 desktop zoom).
  const width = options.width ?? (isCard ? 315 : isList ? 255 : 108);
  const height = options.height ?? (isCard ? 88 : isList ? 44 : 36);
  const grid = isCard
    ? { cols: 64, rows: 22, scale: 0.63 }
    : isList
      ? { cols: 60, rows: 16, scale: 0.52 }
      : { cols: 28, rows: 12, scale: 0.55 };

  const lastIdx = points.length - 1;
  const inferredTone: "pos" | "neg" | "flat" =
    options.tone ?? (points[lastIdx]! < points[0]! ? "neg" : "pos");

  const color = resolveChartToneColor(inferredTone);
  const field = buildDotMatrixField(
    points,
    { x: 0, y: 0, width: 300, height: 100 },
    { cols: grid.cols, rows: grid.rows },
    { headroomRatio: 0.1, floorRatio: 0.28 },
  );
  const pathsMarkup = renderDotMatrixPathsMarkup(field, color, grid.scale);
  const svgClass = escapeHtml(options.className ?? "spark-svg");

  return `<svg class="${svgClass}" viewBox="0 0 300 100" width="${width}" height="${height}" preserveAspectRatio="none" fill="none" aria-hidden="true">${pathsMarkup}</svg>`;
}

export type ThemePreference = "light" | "dark";

export const THEME_COOKIE_NAME = "upb_theme";

export function parseThemeFromCookieHeader(
  cookieHeader: string | null | undefined,
): ThemePreference | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key !== THEME_COOKIE_NAME) continue;
    const val = part.slice(eq + 1).trim();
    if (val === "light" || val === "dark") return val;
  }
  return null;
}

export function renderHtmlTagOpen(theme?: ThemePreference | null): string {
  if (theme === "light" || theme === "dark") {
    return `<html lang="en" data-theme="${theme}">`;
  }
  return `<html lang="en">`;
}

export const DEFAULT_SITE_ORIGIN = "https://tokens.pennysia.com";

export const PENNYSIA_BRAND_HEAD_LINKS = `<link rel="shortcut icon" href="/favicon.ico" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="icon" href="/favicon-32x32.png" sizes="32x32" type="image/png" />
  <link rel="icon" href="/favicon-192x192.png" sizes="192x192" type="image/png" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" type="image/png" />
  <link rel="manifest" href="/manifest.json" />
  <link rel="preload" href="/fonts/Geist-Variable.woff2" as="font" type="font/woff2" crossorigin />
  <meta name="theme-color" content="#e4eaee" media="(prefers-color-scheme: light)" />
  <meta name="theme-color" content="#0f0f0f" media="(prefers-color-scheme: dark)" />`;

export interface SeoHeadMetaOptions {
  title: string;
  description: string;
  canonicalPath: string;
  siteOrigin?: string;
  ogType?: "website" | "article";
  imageUrl?: string;
  imageAlt?: string;
  imageWidth?: number;
  imageHeight?: number;
  nonce?: string;
  jsonLd?: Record<string, unknown> | null;
  noindex?: boolean;
}

export function renderSeoHeadMeta(opts: SeoHeadMetaOptions): string {
  const origin = (opts.siteOrigin || DEFAULT_SITE_ORIGIN).replace(/\/+$/, "");
  const path = opts.canonicalPath.startsWith("/")
    ? opts.canonicalPath
    : `/${opts.canonicalPath}`;
  const canonicalUrl = `${origin}${path}`;
  const imageUrl = opts.imageUrl ?? `${origin}/social-banner.jpg`;
  const imageAlt = opts.imageAlt ?? opts.title;
  const imageWidth = opts.imageWidth ?? 1200;
  const imageHeight = opts.imageHeight ?? 630;
  const ogType = opts.ogType ?? "website";

  const safeTitle = escapeHtml(opts.title);
  const safeDesc = escapeHtml(opts.description);
  const safeCanonical = escapeHtml(canonicalUrl);
  const safeImage = escapeHtml(imageUrl);
  const safeImageAlt = escapeHtml(imageAlt);

  const lines: string[] = [];
  if (opts.noindex) {
    lines.push(`<meta name="robots" content="noindex, nofollow" />`);
  } else {
    lines.push(`<link rel="canonical" href="${safeCanonical}" />`);
    lines.push(`<meta name="robots" content="index, follow" />`);
    lines.push(
      `<meta name="googlebot" content="index, follow, max-video-preview:-1, max-image-preview:large, max-snippet:-1" />`,
    );
  }
  lines.push(`<meta name="description" content="${safeDesc}" />`);
  lines.push(`<meta property="og:site_name" content="Pennysia Tokens" />`);
  lines.push(`<meta property="og:locale" content="en_US" />`);
  lines.push(`<meta property="og:type" content="${ogType}" />`);
  if (!opts.noindex) {
    lines.push(`<meta property="og:url" content="${safeCanonical}" />`);
  }
  lines.push(`<meta property="og:title" content="${safeTitle}" />`);
  lines.push(`<meta property="og:description" content="${safeDesc}" />`);
  lines.push(`<meta property="og:image" content="${safeImage}" />`);
  lines.push(`<meta property="og:image:width" content="${imageWidth}" />`);
  lines.push(`<meta property="og:image:height" content="${imageHeight}" />`);
  lines.push(`<meta property="og:image:alt" content="${safeImageAlt}" />`);
  lines.push(`<meta name="twitter:card" content="summary_large_image" />`);
  lines.push(`<meta name="twitter:site" content="@pennysialabs" />`);
  lines.push(`<meta name="twitter:creator" content="@pennysialabs" />`);
  lines.push(`<meta name="twitter:title" content="${safeTitle}" />`);
  lines.push(`<meta name="twitter:description" content="${safeDesc}" />`);
  lines.push(`<meta name="twitter:image" content="${safeImage}" />`);
  lines.push(`<meta name="twitter:image:alt" content="${safeImageAlt}" />`);
  if (opts.jsonLd && opts.nonce) {
    lines.push(
      `<script type="application/ld+json" nonce="${escapeHtml(opts.nonce)}">${safeJsonForScript(opts.jsonLd)}</script>`,
    );
  }
  return lines.join("\n  ");
}

export const SEARCH_ICON_SVG = `<svg class="search-icon" viewBox="0 0 18 18" width="15" height="15" fill="none" aria-hidden="true">
  <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.6"/>
  <path d="M12.2 12.2L15.8 15.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
</svg>`;

export const THEME_TOGGLE_BUTTON_HTML = `<button type="button" class="theme-toggle-btn" data-theme-toggle aria-label="Toggle color theme" title="Switch light / dark theme">
  <svg class="theme-sun" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4"/>
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>
  </svg>
  <svg class="theme-moon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>
  </svg>
</button>`;

const PENNYSIA_MAIN_SITE_URL = "https://pennysia.com";

export function renderStickyHeaderHtml(
  _tradeBaseUrl: string,
  options: { showSearch?: boolean } = {},
): string {
  const showSearch = options.showSearch !== false;
  const centerMarkup = showSearch
    ? `<button type="button" class="header-search-trigger" data-open-palette aria-label="Find tokens (Command K)">
          <span class="header-search-left">
            ${SEARCH_ICON_SVG}
            <span>Find tokens...</span>
          </span>
          <span class="kbd-group" aria-hidden="true">
            <kbd class="kbd-cap">&#8984;</kbd>
            <kbd class="kbd-cap">K</kbd>
          </span>
        </button>`
    : "";
  const mobileSearchMarkup = showSearch
    ? `<button type="button" class="mobile-search-btn" data-open-palette aria-label="Find tokens" title="Find tokens">${SEARCH_ICON_SVG}</button>`
    : "";
  return `<header class="site-header">
    <div class="header-inner">
      <div class="header-left">
        <a class="brand" href="/" aria-label="Pennysia Tokens home">
          <img class="brand-logo brand-logo-light" src="/brand/logo-on-light.svg" alt="Pennysia" width="117" height="28" decoding="async" />
          <img class="brand-logo brand-logo-dark" src="/brand/logo-on-dark.svg" alt="Pennysia" width="117" height="28" decoding="async" />
          <span class="brand-divider" aria-hidden="true"></span>
          <span class="brand-product">Tokens</span>
        </a>
        <nav class="header-nav" aria-label="Primary navigation">
          <a class="header-nav-link" href="/methodology">How It Works</a>
          <a class="header-nav-link" href="https://github.com/Pennysia/unified-token-list" target="_blank" rel="noopener noreferrer">GitHub <span class="nav-ext-arrow" aria-hidden="true">&#8599;</span></a>
        </nav>
      </div>
      <div class="header-center">${centerMarkup}</div>
      <div class="header-right">
        ${mobileSearchMarkup}
        ${THEME_TOGGLE_BUTTON_HTML}
        <a class="header-cta" href="${PENNYSIA_MAIN_SITE_URL}" target="_blank" rel="noopener noreferrer">Trade <span aria-hidden="true">&#8599;</span></a>
      </div>
    </div>
  </header>`;
}

export const BRAND_ICON_SVGS: Record<string, string> = {
  all: `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="3" y="3" width="5" height="5" rx="1.2" fill="currentColor" opacity="0.72"/><rect x="10" y="3" width="5" height="5" rx="1.2" fill="currentColor" opacity="0.72"/><rect x="3" y="10" width="5" height="5" rx="1.2" fill="currentColor" opacity="0.72"/><rect x="10" y="10" width="5" height="5" rx="1.2" fill="currentColor" opacity="0.72"/></svg>`,
  "tokens.xyz": `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><path d="M4.2 5.2h8.6l1.3 1.8H5.5L4.2 5.2Z" fill="#9945FF"/><path d="M5.5 8.1h8.6l-1.3 1.8H4.2l1.3-1.8Z" fill="#6366F1"/><path d="M4.2 11h8.6l1.3 1.8H5.5L4.2 11Z" fill="#14F195"/></svg>`,
  backpack: `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><path d="M7.2 4.1a1.8 1.8 0 0 1 3.6 0v.5H7.2v-.5Z" fill="#E33E3F"/><path d="M4.2 8.1a4.8 4.8 0 0 1 9.6 0v3.5a1.6 1.6 0 0 1-1.6 1.6H5.8a1.6 1.6 0 0 1-1.6-1.6V8.1Z" fill="#E33E3F"/><circle cx="9" cy="9.1" r="1.7" fill="#FFFFFF"/><rect x="4.2" y="14" width="9.6" height="1.6" rx="0.8" fill="#E33E3F"/></svg>`,
  "backpack-securities": `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><path d="M7.2 4.1a1.8 1.8 0 0 1 3.6 0v.5H7.2v-.5Z" fill="#E33E3F"/><path d="M4.2 8.1a4.8 4.8 0 0 1 9.6 0v3.5a1.6 1.6 0 0 1-1.6 1.6H5.8a1.6 1.6 0 0 1-1.6-1.6V8.1Z" fill="#E33E3F"/><circle cx="9" cy="9.1" r="1.7" fill="#FFFFFF"/><rect x="4.2" y="14" width="9.6" height="1.6" rx="0.8" fill="#E33E3F"/></svg>`,
  sunrise: `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><circle cx="9" cy="10.2" r="3.6" fill="#F59E0B"/><path d="M2.5 11.8h13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M9 3.2v1.6M4.8 5.2l1.1 1.1M13.2 5.2l-1.1 1.1" stroke="#F59E0B" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  "backed-xstocks": `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#18181B"/><path d="M5.6 5.6l6.8 6.8M12.4 5.6l-6.8 6.8" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  prestocks: `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#2563EB"/><path d="M6.4 12.8V5.2h3.1a2.3 2.3 0 0 1 0 4.6H6.4" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  shift: `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#0F766E"/><path d="M5.8 11.2 9 7.8l3.2 3.4" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  launchpads: `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><path d="M9 2.6c2.1 1.6 3.3 4.3 3.3 7.2l-1.9 1.6H7.6L5.7 9.8c0-2.9 1.2-5.6 3.3-7.2Z" stroke="#10B981" stroke-width="1.4" stroke-linejoin="round"/><circle cx="9" cy="7.6" r="1.1" fill="#10B981"/><path d="M7.6 13.1 9 15.2l1.4-2.1" stroke="#10B981" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  rugcheck: `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><path d="M9 1.8 3.2 4.2v4.3c0 3.7 2.5 6.8 5.8 7.8 3.3-1 5.8-4.1 5.8-7.8V4.2L9 1.8Z" fill="#059669"/><path d="M6.4 9.1 8.1 10.8 11.8 7.1" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  coingecko: `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><circle cx="9" cy="9" r="7.5" fill="#8DC63F"/><path d="M5.4 10.8c0-2.6 1.8-4.8 4.4-4.8 1.5 0 2.8.8 2.8 2.2 0 1.3-.9 2.1-2.2 2.2-.8.1-1.3.5-1.5 1.1" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round"/><circle cx="10.4" cy="7.9" r="0.9" fill="#1F2937"/><path d="M5.6 12.2c1.4.8 3.2.9 4.9.2" stroke="#FFFFFF" stroke-width="1.3" stroke-linecap="round"/></svg>`,
  "dex-native": `<svg class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#334155"/><path d="M5.2 7.2h7.6L10.9 5.3M12.8 10.8H5.2l1.9 1.9" stroke="#38BDF8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

const BRAND_ISSUER_SYMBOL_PREFS: Record<string, string[]> = {
  "pump-fun": ["PUMP"],
  "pump.fun": ["PUMP"],
  ondo: ["USDY", "ONDO"],
  sanctum: ["CLOUD", "INF", "JupSOL"],
  "letsbonk-fun": ["BONK"],
  "letsbonk.fun": ["BONK"],
  wormhole: ["W"],
  metadao: ["META"],
  "met-dbc": ["MET"],
  "raydium-launchlab": ["RAY"],
  raydium: ["RAY"],
  jupiter: ["JUP"],
  "jup-studio": ["JUP"],
  orca: ["ORCA"],
  circle: ["USDC"],
  tether: ["USDT"],
  blackrock: ["BUIDL"],
  paxos: ["USDG", "PYUSD"],
  superstate: ["USTB"],
  centrifuge: ["JAAA"],
  hastra: ["PRIME"],
  onre: ["ONyc"],
  "re-protocol": ["reUSD"],
  "sg-forge": ["EURCV"],
  agora: ["AUSD"],
  perena: ["USD*"],
  sky: ["USDS"],
  ethena: ["sUSDe", "USDe"],
  wlfi: ["USD1"],
  vaneck: ["VBILL"],
  apollo: ["ACRED"],
  "first-digital": ["FDUSD"],
  coinbase: ["cbBTC"],
  threshold: ["tBTC", "TBTC"],
  zeus: ["ZEUS"],
  jito: ["JTO", "JitoSOL"],
  marinade: ["MNDE", "mSOL"],
  binance: ["BNSOL"],
  bybit: ["bbSOL"],
  drift: ["DRIFT", "dSOL"],
  solana: ["SOL"],
  believe: ["BELIEVE"],
};

const BRAND_ID_ALIASES: Record<string, string> = {
  "pump.fun": "pump-fun",
  "letsbonk.fun": "letsbonk-fun",
  "bags.fun": "bags-fun",
  bags: "bags-fun",
};

export interface BrandLogoIndex {
  sourceLogoUrls: Record<string, string | null>;
  issuerLogos: Record<string, string>;
  resolveLogo(id: string): string | null;
}

/**
 * Resolves canonical HTTPS token logos strictly in memory from the live registry
 * (zero persistence; CoinGecko URLs are never cached or written to storage).
 */
export function buildBrandLogoIndex(
  tokens: readonly RegistryToken[],
): BrandLogoIndex {
  const logoByUpperSym = new Map<string, string>();
  const firstLogoByIssuer = new Map<string, string>();
  for (const t of tokens) {
    const safeLg = t.logoUrl && isSafeHttpsUrl(t.logoUrl) ? t.logoUrl : null;
    if (!safeLg) continue;
    const symKey = t.symbol.toUpperCase();
    if (!logoByUpperSym.has(symKey)) {
      logoByUpperSym.set(symKey, safeLg);
    }
    if (t.issuer && !firstLogoByIssuer.has(t.issuer.id)) {
      firstLogoByIssuer.set(t.issuer.id, safeLg);
    }
  }
  const pickLogoBySymbols = (...syms: string[]): string | null => {
    for (const s of syms) {
      const hit = logoByUpperSym.get(s.toUpperCase());
      if (hit) return hit;
    }
    return null;
  };

  const sourceLogoUrls: Record<string, string | null> = {
    jupiter: pickLogoBySymbols("JUP"),
    sanctum: pickLogoBySymbols("CLOUD", "INF", "JupSOL"),
    raydium: pickLogoBySymbols("RAY"),
    orca: pickLogoBySymbols("ORCA"),
  };

  const issuerLogos: Record<string, string> = {};
  for (const t of tokens) {
    const issId = t.issuer?.id;
    if (!issId || issuerLogos[issId] || BRAND_ICON_SVGS[issId]) continue;
    const prefs = BRAND_ISSUER_SYMBOL_PREFS[issId];
    const resolved =
      (prefs ? pickLogoBySymbols(...prefs) : null) ??
      firstLogoByIssuer.get(issId) ??
      null;
    if (resolved) issuerLogos[issId] = resolved;
  }

  const resolveLogo = (id: string): string | null => {
    if (!id) return null;
    if (sourceLogoUrls[id]) return sourceLogoUrls[id] ?? null;
    if (issuerLogos[id]) return issuerLogos[id] ?? null;
    const aliased = BRAND_ID_ALIASES[id];
    if (aliased && issuerLogos[aliased]) return issuerLogos[aliased] ?? null;
    const prefs = BRAND_ISSUER_SYMBOL_PREFS[id];
    if (prefs) {
      const byPref = pickLogoBySymbols(...prefs);
      if (byPref) return byPref;
    }
    if (aliased) {
      const aliasedFirst = firstLogoByIssuer.get(aliased);
      if (aliasedFirst) return aliasedFirst;
    }
    return firstLogoByIssuer.get(id) ?? null;
  };

  return { sourceLogoUrls, issuerLogos, resolveLogo };
}

export function renderBrandLogoHtml(
  id: string,
  label: string,
  logoUrl: string | null,
  size: 18 | 20 = 18,
): string {
  const sizeCls = size === 20 ? " is-20" : "";
  if (id === "pennysia") {
    return `<span class="brand-ico-wrap filter-ico-wrap${sizeCls}"><img class="brand-ico-img filter-logo" src="/favicon.svg" alt="" width="${size}" height="${size}" decoding="async" aria-hidden="true" /></span>`;
  }
  const brandSvg = BRAND_ICON_SVGS[id];
  if (brandSvg) {
    return `<span class="brand-ico-wrap filter-ico-wrap${sizeCls}">${brandSvg}</span>`;
  }
  const mono = escapeHtml(
    label.replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "?",
  );
  if (logoUrl && isSafeHttpsUrl(logoUrl)) {
    return `<span class="brand-ico-wrap filter-ico-wrap${sizeCls}" data-filter-avatar><img class="brand-ico-img filter-logo" src="${escapeHtml(logoUrl)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" referrerpolicy="no-referrer" aria-hidden="true" /><span class="brand-mono filter-mono" hidden>${mono}</span></span>`;
  }
  return `<span class="brand-ico-wrap filter-ico-wrap${sizeCls}"><span class="brand-mono filter-mono">${mono}</span></span>`;
}

export function renderCommandPaletteHtml(): string {
  return `<div class="palette-backdrop" id="cmd-palette" hidden role="dialog" aria-modal="true" aria-label="Search Solana tokens">
    <div class="palette-dialog">
      <div class="palette-head">
        ${SEARCH_ICON_SVG}
        <input
          id="palette-input"
          class="palette-input"
          type="search"
          placeholder="Search name, symbol, or Solana mint address..."
          autocomplete="off"
          spellcheck="false"
          aria-label="Search tokens in palette"
        />
        <button type="button" class="palette-esc" data-close-palette aria-label="Close search">ESC</button>
      </div>
      <div class="palette-caption" id="palette-caption">Popular on Solana</div>
      <div class="palette-list" id="palette-list" role="listbox" aria-label="Token search results"></div>
      <div class="palette-foot">
        <span><kbd class="kbd-cap">&#8593;</kbd><kbd class="kbd-cap">&#8595;</kbd> Navigate</span>
        <span><kbd class="kbd-cap">&#8629;</kbd> Open token</span>
        <span><kbd class="kbd-cap">ESC</kbd> Close</span>
      </div>
    </div>
  </div>`;
}

export function renderSiteFooterHtml(tradeBaseUrl: string): string {
  const safeTradeBaseUrl = escapeHtml(tradeBaseUrl);
  return `<footer class="site-footer">
    <div class="footer-inner">
      <div class="footer-left">
        <span class="footer-managed">Managed by</span>
        <a class="footer-logo-link" href="${safeTradeBaseUrl}" target="_blank" rel="noopener noreferrer" aria-label="Pennysia">
          <img class="footer-brand-logo brand-logo-light" src="/brand/logo-on-light.svg" alt="Pennysia" width="92" height="22" decoding="async" />
          <img class="footer-brand-logo brand-logo-dark" src="/brand/logo-on-dark.svg" alt="Pennysia" width="92" height="22" decoding="async" />
        </a>
      </div>
      <nav class="footer-links" aria-label="Footer links">
        <a href="${PENNYSIA_MAIN_SITE_URL}" target="_blank" rel="noopener noreferrer">Website <span class="nav-ext-arrow" aria-hidden="true">&#8599;</span></a>
        <a href="${safeTradeBaseUrl}/terms" target="_blank" rel="noopener noreferrer">Terms <span class="nav-ext-arrow" aria-hidden="true">&#8599;</span></a>
        <a href="${safeTradeBaseUrl}/privacy" target="_blank" rel="noopener noreferrer">Privacy <span class="nav-ext-arrow" aria-hidden="true">&#8599;</span></a>
      </nav>
    </div>
  </footer>`;
}

export interface CompactPaletteToken {
  m: string; // mint
  s: string; // symbol
  n: string; // name
  st: string; // status
  lg: string | null; // logoUrl
  pr: number | null; // priceUsd
  c24: number | null; // change24hPct
  v24: number | null; // volume24hUsd
  dup?: 1; // 1 when another active token shares this uppercase symbol
}

export function computeDuplicateSymbolSet(
  tokens: readonly { symbol: string }[],
): Set<string> {
  const counts = new Map<string, number>();
  for (const t of tokens) {
    const key = t.symbol.trim().toUpperCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const dups = new Set<string>();
  for (const [key, count] of counts) {
    if (count > 1) dups.add(key);
  }
  return dups;
}

export function toCompactPaletteToken(
  token: RegistryToken,
  dupSymbols?: ReadonlySet<string>,
): CompactPaletteToken {
  const isDup = dupSymbols?.has(token.symbol.trim().toUpperCase()) ?? false;
  return {
    m: token.mint,
    s: token.symbol,
    n: token.name,
    st: token.status,
    lg: token.logoUrl && isSafeHttpsUrl(token.logoUrl) ? token.logoUrl : null,
    pr: token.market.priceUsd,
    c24: token.market.change24hPct,
    v24: token.market.volume24hUsd,
    ...(isDup ? { dup: 1 as const } : {}),
  };
}

/**
 * Shared client-side JS module (string embedded inside nonce-protected <script>)
 * powering the Command+K search palette on both `/` and `/token/:mint`.
 * Uses pure DOM creation APIs (zero innerHTML, zero inline styles).
 */
export const COMMAND_PALETTE_CLIENT_JS = `
      function initCommandPalette(paletteTokens) {
        const backdrop = document.getElementById("cmd-palette");
        const input = document.getElementById("palette-input");
        const list = document.getElementById("palette-list");
        const caption = document.getElementById("palette-caption");
        if (!backdrop || !input || !list) return;

        let activeIndex = 0;
        let currentMatches = [];

        const SUBS = ["\u2080","\u2081","\u2082","\u2083","\u2084","\u2085","\u2086","\u2087","\u2088","\u2089"];
        function fmtP(v) {
          if (typeof v !== "number" || !Number.isFinite(v)) return "\u2014";
          if (v === 0) return "$0.00";
          const sign = v < 0 ? "-" : "";
          const a = Math.abs(v);
          if (a >= 10) return sign + "$" + a.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          if (a >= 1) return sign + "$" + a.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
          if (a >= 0.01) return sign + "$" + a.toFixed(4);
          if (a >= 0.0001) return sign + "$" + a.toFixed(6);
          const m = /^(\d)\.(\d+)e-(\d+)$/.exec(a.toExponential(2));
          if (m && Number(m[3]) - 1 >= 4) {
            const sub = String(Number(m[3]) - 1).split("").map((c) => SUBS[Number(c)] || c).join("");
            return sign + "$0.0" + sub + m[1] + m[2];
          }
          return sign + "$" + a.toPrecision(3);
        }

        function fmtV(v) {
          if (typeof v !== "number" || !Number.isFinite(v)) return "\u2014";
          const a = Math.abs(v);
          if (a >= 1e12) return "$" + (a / 1e12).toFixed(2) + "T";
          if (a >= 1e9) return "$" + (a / 1e9).toFixed(2) + "B";
          if (a >= 1e6) return "$" + (a / 1e6).toFixed(2) + "M";
          if (a >= 1e3) return "$" + (a / 1e3).toFixed(1) + "K";
          return "$" + a.toFixed(a < 10 ? 2 : 0);
        }

        function fmtDelta(v) {
          if (typeof v !== "number" || !Number.isFinite(v)) return { text: "\u2014", cls: "tone-flat" };
          const a = Math.abs(v);
          if (a < 0.005) return { text: "0.00%", cls: "tone-flat" };
          const s = a >= 100 ? a.toFixed(1) : a.toFixed(2);
          if (v > 0) return { text: "\u25b2 " + s + "%", cls: "tone-pos" };
          if (v < 0) return { text: "\u25bc " + s + "%", cls: "tone-neg" };
          return { text: "0.00%", cls: "tone-flat" };
        }

        function node(tag, cls, txt) {
          const el = document.createElement(tag);
          if (cls) el.className = cls;
          if (txt !== undefined) el.textContent = txt;
          return el;
        }

        function scoreToken(t, q) {
          const sym = t.s.toLowerCase();
          const name = t.n.toLowerCase();
          const mint = t.m.toLowerCase();
          if (sym === q) return 0;
          if (mint === q) return 1;
          if (sym.startsWith(q)) return 2;
          if (name.startsWith(q)) return 3;
          if (sym.includes(q)) return 4;
          if (name.includes(q)) return 5;
          if (mint.includes(q)) return 6;
          return -1;
        }

        function renderPaletteResults() {
          const q = (input.value || "").trim().toLowerCase();
          if (q.length === 0) {
            currentMatches = paletteTokens.slice(0, 12);
            if (caption) caption.textContent = "Popular on Solana";
          } else {
            const scored = [];
            for (const t of paletteTokens) {
              const sc = scoreToken(t, q);
              if (sc >= 0) scored.push({ sc, t });
            }
            scored.sort((a, b) => a.sc - b.sc);
            currentMatches = scored.slice(0, 20).map((x) => x.t);
            if (caption) {
              caption.textContent =
                currentMatches.length === 0
                  ? "No matching Solana tokens"
                  : currentMatches.length + (currentMatches.length === 1 ? " result" : " results");
            }
          }

          activeIndex = 0;
          const frag = document.createDocumentFragment();
          if (currentMatches.length === 0) {
            frag.appendChild(node("div", "palette-empty", "Try searching by ticker (SOL, USDC, JUP), name, or mint address."));
          } else {
            for (let i = 0; i < currentMatches.length; i += 1) {
              const t = currentMatches[i];
              const item = node("a", i === 0 ? "palette-item is-selected" : "palette-item");
              item.href = "/token/" + encodeURIComponent(t.m);
              item.setAttribute("role", "option");
              item.setAttribute("aria-selected", i === 0 ? "true" : "false");
              item.setAttribute("data-palette-idx", String(i));

              const left = node("div", "palette-item-left");
              const avatar = node("span", "tok-avatar tok-avatar-sm");
              const mono = node("span", "tok-mono", t.s.slice(0, 2).toUpperCase());
              if (t.lg) {
                const img = node("img", "tok-img");
                img.src = t.lg;
                img.alt = "";
                img.width = 28;
                img.height = 28;
                img.loading = "lazy";
                img.decoding = "async";
                img.referrerPolicy = "no-referrer";
                mono.hidden = true;
                img.addEventListener("error", () => {
                  img.hidden = true;
                  mono.hidden = false;
                });
                avatar.appendChild(img);
              }
              avatar.appendChild(mono);
              left.appendChild(avatar);

              const identity = node("div", "palette-item-id");
              const nameRow = node("div", "palette-item-name");
              nameRow.appendChild(node("span", "", t.s));
              if (t.dup === 1) {
                const shortM = t.m.length > 10 ? t.m.slice(0, 4) + "\u2026" + t.m.slice(-4) : t.m;
                nameRow.appendChild(node("span", "dup-mint-tag", shortM));
              }
              identity.appendChild(nameRow);
              identity.appendChild(node("div", "palette-item-sym", t.n));
              left.appendChild(identity);
              item.appendChild(left);

              const right = node("div", "palette-item-right");
              const topMetrics = node("div", "palette-item-price-row");
              topMetrics.appendChild(node("span", "palette-price", fmtP(t.pr)));
              const d = fmtDelta(t.c24);
              topMetrics.appendChild(node("span", "palette-delta " + d.cls, d.text));
              right.appendChild(topMetrics);
              right.appendChild(node("div", "palette-vol", "24h Vol " + fmtV(t.v24)));
              item.appendChild(right);

              item.addEventListener("mouseenter", () => setSelected(i));
              frag.appendChild(item);
            }
          }
          list.replaceChildren(frag);
        }

        function setSelected(nextIdx) {
          if (currentMatches.length === 0) return;
          activeIndex = (nextIdx + currentMatches.length) % currentMatches.length;
          const items = list.querySelectorAll(".palette-item");
          for (let i = 0; i < items.length; i += 1) {
            const isSel = i === activeIndex;
            items[i].classList.toggle("is-selected", isSel);
            items[i].setAttribute("aria-selected", isSel ? "true" : "false");
            if (isSel && typeof items[i].scrollIntoView === "function") {
              items[i].scrollIntoView({ block: "nearest" });
            }
          }
        }

        function openPalette(prefill) {
          backdrop.hidden = false;
          document.body.classList.add("palette-open");
          if (typeof prefill === "string") {
            input.value = prefill;
          }
          renderPaletteResults();
          window.setTimeout(() => {
            input.focus();
            input.select();
          }, 0);
        }

        function closePalette() {
          backdrop.hidden = true;
          document.body.classList.remove("palette-open");
        }

        for (const trigger of document.querySelectorAll("[data-open-palette]")) {
          trigger.addEventListener("click", () => openPalette());
        }
        for (const closer of document.querySelectorAll("[data-close-palette]")) {
          closer.addEventListener("click", closePalette);
        }
        backdrop.addEventListener("click", (event) => {
          if (event.target === backdrop) closePalette();
        });

        input.addEventListener("input", renderPaletteResults);
        input.addEventListener("keydown", (event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setSelected(activeIndex + 1);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setSelected(activeIndex - 1);
          } else if (event.key === "Enter") {
            const chosen = currentMatches[activeIndex];
            if (chosen) {
              event.preventDefault();
              window.location.assign("/token/" + encodeURIComponent(chosen.m));
            }
          } else if (event.key === "Escape") {
            event.preventDefault();
            closePalette();
          }
        });

        document.addEventListener("keydown", (event) => {
          const isCmdK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
          if (isCmdK) {
            event.preventDefault();
            if (backdrop.hidden) openPalette();
            else closePalette();
            return;
          }
          if (event.key === "Escape" && !backdrop.hidden) {
            event.preventDefault();
            closePalette();
            return;
          }
          const activeTag = document.activeElement ? document.activeElement.tagName : "";
          const typing = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";
          if (event.key === "/" && !typing && backdrop.hidden) {
            event.preventDefault();
            openPalette();
          }
        });
      }
`;

export const THEME_TOGGLE_CLIENT_JS = `
      function initThemeToggle() {
        const btns = document.querySelectorAll("[data-theme-toggle]");
        if (!btns.length) return;
        for (const btn of btns) {
          btn.addEventListener("click", () => {
            const prefersDark =
              typeof window.matchMedia === "function" &&
              window.matchMedia("(prefers-color-scheme: dark)").matches;
            const stored = document.documentElement.dataset.theme;
            const current =
              stored === "light" || stored === "dark"
                ? stored
                : prefersDark
                  ? "dark"
                  : "light";
            const next = current === "dark" ? "light" : "dark";
            document.documentElement.dataset.theme = next;
            const secure = window.location.protocol === "https:" ? "; secure" : "";
            document.cookie =
              "${THEME_COOKIE_NAME}=" +
              next +
              "; path=/; max-age=31536000; samesite=lax" +
              secure;
          });
        }
      }
`;

export const SHARED_THEME_CSS = `
    @font-face {
      font-family: "Geist";
      src: url("/fonts/Geist-Variable.woff2") format("woff2");
      font-weight: 100 900;
      font-style: normal;
      font-display: swap;
    }

    @font-face {
      font-family: "Geist Mono";
      src: url("/fonts/GeistMono-Variable.woff2") format("woff2");
      font-weight: 100 900;
      font-style: normal;
      font-display: swap;
    }

    :root {
      color-scheme: light dark;
      /* Pennysia main-app light canvas (apps/web/styles/tokens.css) */
      --bg: #e4eaee;
      --card: #f4f7f8;
      --surface: #edf1f4;
      --surface-hover: #dde4e9;
      --well: #ffffff;
      --selected: #ffffff;
      --header-bg: rgba(228, 234, 238, 0.88);
      --thead-bg: rgba(228, 234, 238, 0.94);
      --row-hover: #edf1f4;
      --overlay: rgba(10, 10, 10, 0.22);
      --border-light: #c2cfd8;
      --border-medium: #aab8c4;
      --text-extra-high: #121212;
      --brand-ink: #121212;
      --brand-ink-hover: #2e2e2e;
      --primary: #121212;
      --primary-hover: #2e2e2e;
      --on-primary: #ffffff;
      --text-high: #3b3b3b;
      --text-medium: #5a656e;
      --text-low: #5a656e;
      --text-extra-low: #84919c;
      --price-ink: #121212;
      --muted-head: #5a656e;
      --pos: #019e64;
      --pos-bright: #16c784;
      --pos-bg: rgba(22, 199, 132, 0.12);
      --pos-badge: rgba(22, 199, 132, 0.16);
      --neg: #ea3943;
      --neg-bright: #ea3943;
      --neg-bg: rgba(234, 57, 67, 0.12);
      --neg-badge: rgba(234, 57, 67, 0.16);
      --warn: #8a4b00;
      --warn-bg: #fdf3e1;
      --warn-border: #deb866;
      --warn-badge: #fdf3e1;
      /* Institutional jewel hero wrappers (apps/web/styles/tokens.css) */
      --promo-blue: #2563c9;
      --promo-blue-end: #1b4999;
      --promo-green: #12875f;
      --promo-green-end: #0c694b;
      --promo-violet: #5b4ec4;
      --promo-violet-end: #423799;
      --promo-teal: #0e7c8c;
      --promo-teal-end: #0a5d6e;
      --promo-red: #c83745;
      --promo-red-end: #9c2635;
      --promo-orange: #bc531f;
      --promo-orange-end: #913b15;
      --promo-amber: #ab6912;
      --promo-amber-end: #844f0d;
      --chart-up: #019e64;
      --chart-down: #ea3943;
      --chart-axis: #8d8d8d;
      --chart-cursor: #bdbdbb;
      --chart-grid: #c2cfd8;
      --gauge-track: #dde4e9;
      --shadow-1: 0 1px 2px rgba(18, 18, 18, 0.05);
      --shadow-2: 0 1px 2px rgba(18, 18, 18, 0.04), 0 8px 32px rgba(18, 18, 18, 0.06);
      --shadow-3: 0 4px 12px rgba(18, 18, 18, 0.06), 0 24px 64px rgba(18, 18, 18, 0.14);
      --font-sans: "Geist", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
      --font-mono: "Geist Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
    }

    :root[data-theme="light"] {
      color-scheme: light;
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        color-scheme: dark;
        --bg: #0f0f0f;
        --card: #212121;
        --surface: #1c1c1c;
        --surface-hover: #272727;
        --well: #272727;
        --selected: #3d3d3d;
        --header-bg: rgba(15, 15, 15, 0.88);
        --thead-bg: rgba(15, 15, 15, 0.94);
        --row-hover: #1c1c1c;
        --overlay: rgba(0, 0, 0, 0.45);
        --border-light: #2a2a2a;
        --border-medium: #3f3f3f;
        --text-extra-high: #f1f1f1;
        --brand-ink: #f1f1f1;
        --brand-ink-hover: #d9d9d9;
        --primary: #f1f1f1;
        --primary-hover: #d9d9d9;
        --on-primary: #0f0f0f;
        --text-high: #d4d4d4;
        --text-medium: #aaaaaa;
        --text-low: #aaaaaa;
        --text-extra-low: #717171;
        --price-ink: #f1f1f1;
        --muted-head: #aaaaaa;
        --pos: #16c784;
        --pos-bright: #16c784;
        --pos-bg: rgba(22, 199, 132, 0.16);
        --pos-badge: rgba(22, 199, 132, 0.18);
        --neg: #ea3943;
        --neg-bright: #ea3943;
        --neg-bg: rgba(234, 57, 67, 0.16);
        --neg-badge: rgba(234, 57, 67, 0.18);
        --warn: #f0b45a;
        --warn-bg: rgba(240, 180, 90, 0.12);
        --warn-border: rgba(240, 180, 90, 0.45);
        --warn-badge: rgba(240, 180, 90, 0.16);
        --chart-up: #16c784;
        --chart-down: #ea3943;
        --chart-axis: #717171;
        --chart-cursor: #4a4a4a;
        --chart-grid: #2a2a2a;
        --gauge-track: #2a2a2a;
        --shadow-1: 0 1px 2px rgba(0, 0, 0, 0.4);
        --shadow-2: 0 1px 2px rgba(0, 0, 0, 0.4), 0 8px 32px rgba(0, 0, 0, 0.35);
        --shadow-3: 0 4px 12px rgba(0, 0, 0, 0.4), 0 24px 64px rgba(0, 0, 0, 0.55);
      }
    }

    :root[data-theme="dark"] {
      color-scheme: dark;
      --bg: #0f0f0f;
      --card: #212121;
      --surface: #1c1c1c;
      --surface-hover: #272727;
      --well: #272727;
      --selected: #3d3d3d;
      --header-bg: rgba(15, 15, 15, 0.88);
      --thead-bg: rgba(15, 15, 15, 0.94);
      --row-hover: #1c1c1c;
      --overlay: rgba(0, 0, 0, 0.45);
      --border-light: #2a2a2a;
      --border-medium: #3f3f3f;
      --text-extra-high: #f1f1f1;
      --brand-ink: #f1f1f1;
      --brand-ink-hover: #d9d9d9;
      --primary: #f1f1f1;
      --primary-hover: #d9d9d9;
      --on-primary: #0f0f0f;
      --text-high: #d4d4d4;
      --text-medium: #aaaaaa;
      --text-low: #aaaaaa;
      --text-extra-low: #717171;
      --price-ink: #f1f1f1;
      --muted-head: #aaaaaa;
      --pos: #16c784;
      --pos-bright: #16c784;
      --pos-bg: rgba(22, 199, 132, 0.16);
      --pos-badge: rgba(22, 199, 132, 0.18);
      --neg: #ea3943;
      --neg-bright: #ea3943;
      --neg-bg: rgba(234, 57, 67, 0.16);
      --neg-badge: rgba(234, 57, 67, 0.18);
      --warn: #f0b45a;
      --warn-bg: rgba(240, 180, 90, 0.12);
      --warn-border: rgba(240, 180, 90, 0.45);
      --warn-badge: rgba(240, 180, 90, 0.16);
      --chart-up: #16c784;
      --chart-down: #ea3943;
      --chart-axis: #717171;
      --chart-cursor: #4a4a4a;
      --chart-grid: #2a2a2a;
      --gauge-track: #2a2a2a;
      --shadow-1: 0 1px 2px rgba(0, 0, 0, 0.4);
      --shadow-2: 0 1px 2px rgba(0, 0, 0, 0.4), 0 8px 32px rgba(0, 0, 0, 0.35);
      --shadow-3: 0 4px 12px rgba(0, 0, 0, 0.4), 0 24px 64px rgba(0, 0, 0, 0.55);
    }

    *, *::before, *::after {
      box-sizing: border-box;
      scrollbar-width: none;
      -ms-overflow-style: none;
      -webkit-tap-highlight-color: transparent;
    }
    a:focus:not(:focus-visible),
    button:focus:not(:focus-visible),
    [role="button"]:focus:not(:focus-visible) {
      outline: none;
    }
    *::-webkit-scrollbar {
      display: none;
      width: 0;
      height: 0;
    }
    html { overflow-x: clip; }
    html, body { margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text-extra-high);
      font-family: var(--font-sans);
      font-size: 15px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      text-rendering: optimizeLegibility;
    }
    body.palette-open { overflow: hidden; }
    [hidden] { display: none !important; }

    /* Sticky 3-Column Header (no bottom border, matching main Pennysia web app) */
    .site-header {
      position: sticky;
      top: 0;
      z-index: 40;
      background: var(--header-bg);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
    }

    .header-inner {
      width: 100%;
      max-width: none;
      margin: 0;
      padding: 0 28px;
      height: 64px;
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 16px;
    }

    .header-left {
      display: flex;
      align-items: center;
      justify-self: start;
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      color: var(--brand-ink);
    }

    .brand-logo {
      display: block;
      height: 26px;
      width: auto;
      flex: 0 0 auto;
    }

    .brand-logo-dark { display: none; }
    .brand-logo-light { display: block; }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) .brand-logo-light { display: none; }
      :root:not([data-theme="light"]) .brand-logo-dark { display: block; }
    }

    :root[data-theme="dark"] .brand-logo-light { display: none; }
    :root[data-theme="dark"] .brand-logo-dark { display: block; }

    .brand-divider {
      width: 1px;
      height: 16px;
      background: var(--border-medium);
      flex: 0 0 auto;
    }

    .brand-product {
      font-size: 13.5px;
      font-weight: 500;
      letter-spacing: -0.01em;
      color: var(--text-medium);
      white-space: nowrap;
    }

    .header-nav {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-left: 36px;
    }

    .header-nav-link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 34px;
      padding: 0 12px;
      border-radius: 9999px;
      color: var(--text-medium);
      font-size: 13.5px;
      font-weight: 500;
      letter-spacing: -0.01em;
      text-decoration: none;
      white-space: nowrap;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .header-nav-link:hover {
      background: var(--surface);
      color: var(--text-extra-high);
    }

    .nav-ext-arrow {
      font-size: 12px;
      line-height: 1;
      opacity: 0.72;
    }

    .header-center {
      display: flex;
      justify-content: center;
    }

    .header-search-trigger {
      width: 320px;
      height: 38px;
      padding: 0 12px 0 14px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--surface);
      color: var(--text-low);
      font-family: inherit;
      font-size: 13.5px;
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
    }

    .header-search-trigger:hover {
      background: var(--surface-hover);
      border-color: var(--border-medium);
      color: var(--text-high);
    }

    .header-search-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    .search-icon {
      display: block;
      flex: 0 0 auto;
      color: var(--text-extra-low);
    }

    .kbd-group {
      display: inline-flex;
      align-items: center;
      gap: 3px;
    }

    .kbd-cap {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      height: 20px;
      padding: 0 5px;
      border-radius: 5px;
      border: 1px solid var(--border-light);
      background: var(--well);
      color: var(--text-low);
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 500;
      line-height: 1;
    }

    .header-right {
      display: flex;
      align-items: center;
      justify-self: end;
      gap: 6px;
    }

    .mobile-search-btn {
      display: none;
      width: 40px;
      height: 40px;
      padding: 0;
      align-items: center;
      justify-content: center;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--text-low);
      cursor: pointer;
      flex: 0 0 auto;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .mobile-search-btn:hover {
      background: var(--surface);
      color: var(--text-extra-high);
    }

    .mobile-search-btn .search-icon {
      color: currentColor;
      width: 18px;
      height: 18px;
    }

    /* Subtle short-mint disambiguator tag when multiple assets share a ticker */
    .dup-mint-tag {
      display: inline-flex;
      align-items: center;
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      color: var(--text-low);
      font-family: var(--font-mono);
      font-size: 10.5px;
      font-weight: 500;
      line-height: 1.25;
      letter-spacing: 0;
      flex: none;
      white-space: nowrap;
    }

    /* Main-web-app circular ThemeToggle button (ThemeToggle.module.css) */
    .theme-toggle-btn {
      width: 40px;
      height: 40px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--text-low);
      cursor: pointer;
      flex: 0 0 auto;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .theme-toggle-btn:hover {
      background: var(--surface);
      color: var(--text-extra-high);
    }

    .theme-sun { display: none; }
    .theme-moon { display: block; }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) .theme-sun { display: block; }
      :root:not([data-theme="light"]) .theme-moon { display: none; }
    }

    :root[data-theme="dark"] .theme-sun { display: block; }
    :root[data-theme="dark"] .theme-moon { display: none; }

    .header-cta {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 36px;
      padding: 0 16px;
      border-radius: 9999px;
      background: var(--primary);
      color: var(--on-primary);
      font-size: 13.5px;
      font-weight: 500;
      letter-spacing: -0.01em;
      text-decoration: none;
      white-space: nowrap;
      transition: background-color 140ms ease;
    }

    .header-cta:hover { background: var(--primary-hover); }

    /* Shared Page Container (tokens.xyz spacious desktop canvas) */
    .page-shell {
      max-width: 1360px;
      margin: 0 auto;
      padding: 0 28px 64px;
    }

    /* Avatars */
    .tok-avatar {
      width: 32px;
      height: 32px;
      border-radius: 9999px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      overflow: hidden;
      flex: 0 0 32px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .tok-avatar-sm {
      width: 28px;
      height: 28px;
      flex: 0 0 28px;
    }

    .tok-avatar-md {
      width: 40px;
      height: 40px;
      flex: 0 0 40px;
    }

    .tok-avatar-md .tok-mono {
      font-size: 13px;
    }

    .tok-avatar-lg {
      width: 48px;
      height: 48px;
      flex: 0 0 48px;
    }

    .tok-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    .tok-mono {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.01em;
      color: var(--text-low);
    }

    .tok-avatar-lg .tok-mono {
      font-size: 16px;
    }

    /* Numeric & Semantic Tones */
    .tnum { font-variant-numeric: tabular-nums; }
    .tone-pos { color: var(--pos); }
    .tone-neg { color: var(--neg); }
    .tone-flat { color: var(--text-low); }

    .spark-svg { display: block; overflow: visible; }
    .spark-empty {
      color: var(--text-extra-low);
      font-variant-numeric: tabular-nums;
    }

    /* Pennysia dotted empty-chart track & pill (DotSpark.module.css) */
    .dot-empty-track {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
    }
    .dot-empty-track::before {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      top: 50%;
      height: 4px;
      transform: translateY(-50%);
      background-image: radial-gradient(circle, var(--chart-grid) 1.25px, transparent 1.5px);
      background-size: 6px 4px;
      background-repeat: repeat-x;
      opacity: 0.75;
    }
    .dot-empty-pill {
      position: relative;
      z-index: 1;
      display: inline-flex;
      align-items: center;
      padding: 4px 10px;
      border: 1px solid var(--border-light);
      border-radius: 9999px;
      background: var(--card);
      color: var(--text-low);
      font-size: 11.5px;
      font-weight: 500;
      white-space: nowrap;
    }

    /* Copyable Mint Pill */
    .mint-copy {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      padding: 0 10px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--surface);
      color: var(--text-medium);
      font-family: var(--font-mono);
      font-size: 12px;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }

    .mint-copy:hover {
      background: var(--surface-hover);
      border-color: var(--border-medium);
      color: var(--text-extra-high);
    }

    .mint-copy.is-copied {
      background: var(--pos-bg);
      border-color: var(--pos-badge);
      color: var(--pos);
    }

    .copy-label {
      font-family: var(--font-sans);
      font-size: 11px;
      font-weight: 500;
      color: var(--text-low);
    }

    .mint-copy.is-copied .copy-label {
      color: var(--pos);
    }

    /* Command+K Modal Palette */
    .palette-backdrop {
      position: fixed;
      inset: 0;
      z-index: 100;
      background: var(--overlay);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding: 84px 16px 24px;
    }

    .palette-dialog {
      width: 100%;
      max-width: 580px;
      background: var(--card);
      border: 1px solid var(--border-medium);
      border-radius: 16px;
      box-shadow: var(--shadow-3);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }

    .palette-head {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 14px 16px;
      border-bottom: 1px solid var(--border-light);
    }

    .palette-input {
      flex: 1 1 auto;
      border: none;
      outline: none;
      background: transparent;
      color: var(--text-extra-high);
      font-family: inherit;
      font-size: 15px;
    }

    .palette-input::placeholder { color: var(--text-extra-low); }

    .palette-esc {
      height: 24px;
      padding: 0 7px;
      border-radius: 6px;
      border: 1px solid var(--border-light);
      background: var(--surface);
      color: var(--text-low);
      font-family: var(--font-mono);
      font-size: 10.5px;
      font-weight: 600;
      cursor: pointer;
    }

    .palette-caption {
      padding: 10px 16px 6px;
      font-size: 11.5px;
      font-weight: 500;
      color: var(--text-low);
    }

    .palette-list {
      max-height: 390px;
      overflow-y: auto;
      padding: 4px 8px 10px;
    }

    .palette-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 10px;
      border-radius: 10px;
      text-decoration: none;
      color: var(--text-extra-high);
      transition: background-color 80ms ease;
    }

    .palette-item.is-selected,
    .palette-item:hover {
      background: var(--surface);
    }

    .palette-item-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }

    .palette-item-id {
      min-width: 0;
    }

    .palette-item-name {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 14px;
      font-weight: 500;
      color: var(--text-extra-high);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .palette-item-sym {
      font-size: 12.5px;
      color: var(--text-low);
    }

    .palette-item-right {
      text-align: right;
      flex: 0 0 auto;
      font-variant-numeric: tabular-nums;
    }

    .palette-item-price-row {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }

    .palette-price {
      font-size: 13.5px;
      font-weight: 500;
      color: var(--price-ink);
    }

    .palette-delta {
      font-size: 12px;
      font-weight: 500;
    }

    .palette-vol {
      font-size: 11.5px;
      color: var(--text-low);
      margin-top: 1px;
    }

    .palette-empty {
      padding: 28px 16px;
      text-align: center;
      color: var(--text-low);
      font-size: 13px;
    }

    .palette-foot {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 10px 16px;
      border-top: 1px solid var(--border-light);
      background: var(--surface);
      color: var(--text-low);
      font-size: 11.5px;
    }

    .palette-foot span {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    /* Shared local brand / issuer / source icons */
    .brand-ico-wrap,
    .filter-ico-wrap {
      flex: 0 0 18px;
      width: 18px;
      height: 18px;
      border-radius: 9999px;
      overflow: hidden;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .brand-ico-wrap.is-20 {
      flex: 0 0 20px;
      width: 20px;
      height: 20px;
    }

    .brand-ico-img,
    .brand-ico,
    .filter-logo,
    .filter-ico {
      width: 18px;
      height: 18px;
      display: block;
      object-fit: cover;
      border-radius: 9999px;
    }

    .brand-ico-wrap.is-20 .brand-ico-img,
    .brand-ico-wrap.is-20 .brand-ico,
    .brand-ico-wrap.is-20 .filter-logo,
    .brand-ico-wrap.is-20 .filter-ico {
      width: 20px;
      height: 20px;
    }

    .brand-ico-img[hidden],
    .brand-mono[hidden],
    .filter-logo[hidden],
    .filter-mono[hidden] {
      display: none;
    }

    .brand-mono,
    .filter-mono {
      width: 18px;
      height: 18px;
      border-radius: 9999px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      color: var(--text-medium);
      font-size: 8.5px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      line-height: 1;
    }

    .brand-ico-wrap.is-20 .brand-mono,
    .brand-ico-wrap.is-20 .filter-mono {
      width: 20px;
      height: 20px;
      font-size: 9px;
    }

    /* Footer */
    .site-footer {
      border-top: 1px solid var(--border-light);
      background: var(--bg);
    }

    .footer-inner {
      max-width: 1360px;
      margin: 0 auto;
      padding: 24px 28px 32px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      font-size: 13px;
      color: var(--text-low);
    }

    .footer-left {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .footer-logo-link {
      display: inline-flex;
      align-items: center;
      text-decoration: none;
    }

    .footer-brand-logo {
      height: 22px;
      width: auto;
      flex: 0 0 auto;
    }

    .footer-links {
      display: flex;
      align-items: center;
      gap: 20px;
    }

    .footer-links a {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: var(--text-medium);
      text-decoration: none;
      font-weight: 500;
      transition: color 120ms ease;
    }

    .footer-links a:hover { color: var(--text-extra-high); }

    @media (max-width: 1080px), (hover: none) and (pointer: coarse) and (max-width: 1366px) {
      .header-inner {
        grid-template-columns: 1fr auto;
      }
      .header-center { display: none; }
      .mobile-search-btn { display: inline-flex; }
    }

    @media (max-width: 960px) {
      .header-nav { display: none; }
    }

    @media (max-width: 820px) {
      .header-inner {
        padding: 0 16px;
        gap: 10px;
      }
      .page-shell { padding: 0 16px 48px; }
      .footer-inner { padding: 20px 16px 28px; }
    }

    @media (max-width: 600px) {
      .header-inner {
        height: 58px;
        padding: 0 14px;
        gap: 8px;
      }
      .mobile-search-btn {
        width: 36px;
        height: 36px;
      }
      .theme-toggle-btn { width: 36px; height: 36px; }
      .brand { gap: 8px; }
      .brand-logo { height: 22px; }
      .brand-divider { height: 14px; }
      .brand-product { font-size: 13px; }
      .header-cta {
        height: 34px;
        padding: 0 12px;
        font-size: 13px;
      }
      .page-shell { padding: 0 14px 44px; }
      .palette-backdrop { padding: 52px 12px 16px; }
    }
`;
