import {
  buildDotMatrixField,
  renderDotMatrixPathsMarkup,
  resolveChartToneColor,
} from "./dot-chart.js";
import { isCommodityAsset } from "./filtration.js";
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

export function buildStrictCsp(
  nonce: string,
  options: { connectSrc?: "'none'" | "'self'" } = {},
): string {
  const connectSrc = options.connectSrc ?? "'none'";
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "img-src 'self' https:",
    "font-src 'self'",
    `connect-src ${connectSrc}`,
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
  <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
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
  const imageUrl = opts.imageUrl ?? `${origin}/social-banner.jpg?v=2`;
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
  const imagePathNoQuery = imageUrl.split(/[?#]/, 1)[0]?.toLowerCase() ?? "";
  const imageType =
    imagePathNoQuery.endsWith(".jpg") || imagePathNoQuery.endsWith(".jpeg")
      ? "image/jpeg"
      : imagePathNoQuery.endsWith(".png")
        ? "image/png"
        : imagePathNoQuery.endsWith(".webp")
          ? "image/webp"
          : null;
  if (imageType) {
    lines.push(`<meta property="og:image:type" content="${imageType}" />`);
  }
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

const SEARCH_CLEAR_SVG = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><path d="M4 4l8 8M12 4L4 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;

export function renderStickyHeaderHtml(
  _tradeBaseUrl: string,
  options: { showSearch?: boolean } = {},
): string {
  const showSearch = options.showSearch !== false;
  const centerMarkup = showSearch
    ? `<div class="header-search-wrap" id="header-search-wrap">
          <label class="header-search-pill" for="header-search-input">
            ${SEARCH_ICON_SVG}
            <input
              id="header-search-input"
              class="header-search-input"
              type="search"
              role="combobox"
              placeholder="Find tokens..."
              autocomplete="off"
              spellcheck="false"
              maxlength="64"
              aria-expanded="false"
              aria-controls="cmd-palette"
              aria-autocomplete="list"
              aria-label="Find tokens"
            />
            <button type="button" id="header-search-clear" class="header-search-clear" aria-label="Clear search" hidden>${SEARCH_CLEAR_SVG}</button>
            <span class="kbd-group" id="header-search-kbd" aria-hidden="true">
              <kbd class="kbd-cap">&#8984;</kbd>
              <kbd class="kbd-cap">K</kbd>
            </span>
          </label>
        </div>`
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
  all: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="3" y="3" width="5" height="5" rx="1.2" fill="currentColor" opacity="0.72"/><rect x="10" y="3" width="5" height="5" rx="1.2" fill="currentColor" opacity="0.72"/><rect x="3" y="10" width="5" height="5" rx="1.2" fill="currentColor" opacity="0.72"/><rect x="10" y="10" width="5" height="5" rx="1.2" fill="currentColor" opacity="0.72"/></svg>`,
  pennysia: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><circle cx="9" cy="9" r="8.6" fill="#FFFFFF" stroke="#DCE1EC" stroke-width="0.7"/><g transform="translate(3.3 2.55) scale(0.215)" fill="#18182B"><path d="M30.0055 44.4628C30.0055 50.514 25.1002 55.4195 19.0491 55.4195C12.9982 55.4195 8.09268 50.514 8.09268 44.4628V33.9448H12.4752V44.4628C12.4752 48.0935 15.4184 51.0369 19.0491 51.0369C22.6797 51.0369 25.6229 48.0935 25.6229 44.4628V33.5067H8.09268V29.1239H25.1848V33.5064H25.6229V16.4146H30.0055V44.4628ZM12.4755 11.5939V15.9764H12.4752V28.6857H8.09268V11.5939H8.09365V11.5927H40.9629C47.0137 11.5929 51.9192 16.4982 51.9192 22.5493C51.9192 28.6002 47.0137 33.5055 40.9629 33.5055H30.4436V29.1239H40.9619C44.5925 29.1239 47.5357 26.1809 47.5357 22.5503C47.5357 18.9196 44.5925 15.9764 40.9619 15.9764H12.9136V11.5939H12.4755Z"/><path d="M8.09268 7.86752C8.09268 6.65739 9.07383 5.67624 10.284 5.67624C11.4941 5.67624 12.4752 6.65739 12.4752 7.86752V28.6847H8.09268V7.86752Z"/><path d="M3.27212 15.9752C2.06175 15.9752 1.08084 14.9943 1.08084 13.7839C1.08084 12.5738 2.06175 11.5927 3.27212 11.5927H7.65468V15.9752H3.27212Z"/><path d="M25.623 6.77192C25.623 5.56179 26.6039 4.58064 27.8143 4.58064C29.0244 4.58064 30.0056 5.56179 30.0056 6.77192V11.1545H25.623V6.77192Z"/><path d="M3.71017 33.5054C2.50004 33.5054 1.51889 32.5245 1.51889 31.3141C1.51889 30.104 2.50004 29.1228 3.71017 29.1228H25.1848V33.5054H3.71017Z"/><path d="M34.3881 11.5927C35.5983 11.5927 36.5794 12.5738 36.5794 13.7839C36.5794 14.9943 35.5983 15.9752 34.3881 15.9752H12.9135V11.5927H34.3881Z"/><path d="M8.09268 7.20997C8.09268 5.99984 9.07383 5.01869 10.284 5.01869C11.4941 5.01869 12.4752 5.99984 12.4752 7.20997V28.6846H8.09268V7.20997Z"/><path d="M25.623 16.4135H30.0056V40.0792H25.623V16.4135Z"/></g></svg>`,
  "tokens.xyz": `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><path d="M4.2 5.2h8.6l1.3 1.8H5.5L4.2 5.2Z" fill="#9945FF"/><path d="M5.5 8.1h8.6l-1.3 1.8H4.2l1.3-1.8Z" fill="#6366F1"/><path d="M4.2 11h8.6l1.3 1.8H5.5L4.2 11Z" fill="#14F195"/></svg>`,
  backpack: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><path d="M7.2 4.1a1.8 1.8 0 0 1 3.6 0v.5H7.2v-.5Z" fill="#E33E3F"/><path d="M4.2 8.1a4.8 4.8 0 0 1 9.6 0v3.5a1.6 1.6 0 0 1-1.6 1.6H5.8a1.6 1.6 0 0 1-1.6-1.6V8.1Z" fill="#E33E3F"/><circle cx="9" cy="9.1" r="1.7" fill="#FFFFFF"/><rect x="4.2" y="14" width="9.6" height="1.6" rx="0.8" fill="#E33E3F"/></svg>`,
  "backpack-securities": `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><path d="M7.2 4.1a1.8 1.8 0 0 1 3.6 0v.5H7.2v-.5Z" fill="#E33E3F"/><path d="M4.2 8.1a4.8 4.8 0 0 1 9.6 0v3.5a1.6 1.6 0 0 1-1.6 1.6H5.8a1.6 1.6 0 0 1-1.6-1.6V8.1Z" fill="#E33E3F"/><circle cx="9" cy="9.1" r="1.7" fill="#FFFFFF"/><rect x="4.2" y="14" width="9.6" height="1.6" rx="0.8" fill="#E33E3F"/></svg>`,
  sunrise: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><circle cx="9" cy="10.2" r="3.6" fill="#F59E0B"/><path d="M2.5 11.8h13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M9 3.2v1.6M4.8 5.2l1.1 1.1M13.2 5.2l-1.1 1.1" stroke="#F59E0B" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  "backed-xstocks": `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#18181B"/><path d="M5.6 5.6l6.8 6.8M12.4 5.6l-6.8 6.8" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  prestocks: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#2563EB"/><path d="M6.4 12.8V5.2h3.1a2.3 2.3 0 0 1 0 4.6H6.4" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  shift: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#0F766E"/><path d="M5.8 11.2 9 7.8l3.2 3.4" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  bridge: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#1E293B"/><path d="M3.5 11.2h11M5.2 11.2a3.8 3.8 0 0 1 7.6 0M5.2 11.2V8.2M12.8 11.2V8.2" stroke="#38BDF8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  moonshot: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#111827"/><path d="M11.6 5.2a4.3 4.3 0 1 0 1.2 6.8 3.4 3.4 0 0 1-4.5-4.5c0-.8.2-1.6.7-2.2a4.2 4.2 0 0 1 2.6-.1Z" fill="#FDE047"/></svg>`,
  "indie-fun": `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#7C3AED"/><circle cx="9" cy="5.7" r="1.2" fill="#FFFFFF"/><path d="M9 8.2v4.6" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/></svg>`,
  dexscreener: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#0F172A"/><path d="M4.2 11.8 7 8.8l2.2 2 4.6-4.8" stroke="#22D3EE" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.4 6h2.4v2.4" stroke="#22D3EE" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  launchpads: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><path d="M9 2.6c2.1 1.6 3.3 4.3 3.3 7.2l-1.9 1.6H7.6L5.7 9.8c0-2.9 1.2-5.6 3.3-7.2Z" stroke="#10B981" stroke-width="1.4" stroke-linejoin="round"/><circle cx="9" cy="7.6" r="1.1" fill="#10B981"/><path d="M7.6 13.1 9 15.2l1.4-2.1" stroke="#10B981" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  rugcheck: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><path d="M9 1.8 3.2 4.2v4.3c0 3.7 2.5 6.8 5.8 7.8 3.3-1 5.8-4.1 5.8-7.8V4.2L9 1.8Z" fill="#059669"/><path d="M6.4 9.1 8.1 10.8 11.8 7.1" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  coingecko: `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><circle cx="9" cy="9" r="7.5" fill="#8DC63F"/><path d="M5.4 10.8c0-2.6 1.8-4.8 4.4-4.8 1.5 0 2.8.8 2.8 2.2 0 1.3-.9 2.1-2.2 2.2-.8.1-1.3.5-1.5 1.1" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round"/><circle cx="10.4" cy="7.9" r="0.9" fill="#1F2937"/><path d="M5.6 12.2c1.4.8 3.2.9 4.9.2" stroke="#FFFFFF" stroke-width="1.3" stroke-linecap="round"/></svg>`,
  "dex-native": `<svg xmlns="http://www.w3.org/2000/svg" class="brand-ico filter-ico" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4" fill="#334155"/><path d="M5.2 7.2h7.6L10.9 5.3M12.8 10.8H5.2l1.9 1.9" stroke="#38BDF8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

const BRAND_ISSUER_SYMBOL_PREFS: Record<string, string[]> = {
  "pump-fun": ["PUMP"],
  "pump.fun": ["PUMP"],
  pumpswap: ["PUMP"],
  ondo: ["USDY", "ONDO"],
  sanctum: ["CLOUD", "INF", "JupSOL"],
  "letsbonk-fun": ["BONK"],
  "letsbonk.fun": ["BONK"],
  wormhole: ["W"],
  metadao: ["META"],
  "met-dbc": ["MET"],
  meteora: ["MET"],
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
  "solana-rpc": ["SOL"],
  believe: ["BELIEVE"],
  matrixdock: ["XAUM"],
  oro: ["GOLD"],
  vnx: ["VNXAU", "VCHF", "VGBP"],
  "digital-gold": ["DGLD"],
  tessera: ["tSpaceX", "tKalshi", "tOpenAI"],
  republic: ["PREOPAI"],
  securitize: ["SECZ", "BUIDL"],
  "neuberger-berman": ["HINC"],
  m0: ["M", "WM", "USDK"],
  sofi: ["SOFID"],
  "bridge-xyz": ["USDB", "SQUSD", "TAKO", "OUSD"],
  brale: ["CFUSD"],
  nest: ["nOPAL"],
  obligate: ["OTFY"],
};

const BRAND_ID_ALIASES: Record<string, string> = {
  "pump.fun": "pump-fun",
  pumpswap: "pump-fun",
  "letsbonk.fun": "letsbonk-fun",
  "bags.fun": "bags-fun",
  bags: "bags-fun",
  "daos.fun": "daos-fun",
  moonshot: "moonit",
  meteora: "met-dbc",
  "boop.fun": "boop",
};

const BROKEN_BRAND_LOGO_HOSTS = new Set(["cache.modd.io"]);
const BRAND_LOGO_JSON_RE = /\.json(?:[?#]|$)/i;

function isUsableBrandLogoUrl(raw: string | null | undefined): raw is string {
  if (!raw || !isSafeHttpsUrl(raw)) return false;
  if (BRAND_LOGO_JSON_RE.test(raw)) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return !BROKEN_BRAND_LOGO_HOSTS.has(host);
  } catch {
    return false;
  }
}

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
    if (!isUsableBrandLogoUrl(t.logoUrl)) continue;
    const safeLg = t.logoUrl;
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
    meteora: pickLogoBySymbols("MET"),
    pumpswap: pickLogoBySymbols("PUMP"),
    "pump.fun": pickLogoBySymbols("PUMP"),
    "raydium-launchlab": pickLogoBySymbols("RAY"),
    "met-dbc": pickLogoBySymbols("MET"),
    "letsbonk.fun": pickLogoBySymbols("BONK"),
    "jup-studio": pickLogoBySymbols("JUP"),
    believe: pickLogoBySymbols("BELIEVE"),
    metadao: pickLogoBySymbols("META"),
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
  const brandSvg = BRAND_ICON_SVGS[id];
  if (brandSvg) {
    return `<span class="brand-ico-wrap filter-ico-wrap${sizeCls}">${brandSvg}</span>`;
  }
  const mono = escapeHtml(
    label.replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "?",
  );
  if (logoUrl && isSafeHttpsUrl(logoUrl)) {
    return `<span class="brand-ico-wrap filter-ico-wrap${sizeCls}" data-filter-avatar><img class="brand-ico-img filter-logo" src="${escapeHtml(logoUrl)}" alt="" width="${size}" height="${size}" decoding="async" referrerpolicy="no-referrer" aria-hidden="true" /><span class="brand-mono filter-mono" hidden>${mono}</span></span>`;
  }
  return `<span class="brand-ico-wrap filter-ico-wrap${sizeCls}"><span class="brand-mono filter-mono">${mono}</span></span>`;
}

export function renderCommandPaletteHtml(): string {
  return `<div class="sp-pop" id="cmd-palette" hidden role="dialog" aria-label="Search Solana tokens">
    <div class="sp-mobile-head">
      <label class="header-search-pill sp-mobile-pill" for="palette-input">
        ${SEARCH_ICON_SVG}
        <input
          id="palette-input"
          class="header-search-input"
          type="search"
          role="combobox"
          placeholder="Find tokens..."
          autocomplete="off"
          spellcheck="false"
          maxlength="64"
          aria-expanded="false"
          aria-controls="palette-list"
          aria-autocomplete="list"
          aria-label="Search tokens"
        />
        <button type="button" id="palette-clear" class="header-search-clear" aria-label="Clear search" hidden>${SEARCH_CLEAR_SVG}</button>
      </label>
      <button type="button" class="sp-mobile-cancel" data-close-palette>Cancel</button>
    </div>
    <div class="sp-shell">
      <div class="sp-browse" id="sp-browse">
        <div class="sp-browse-split">
          <aside class="sp-cat-rail" id="sp-cat-rail" aria-label="Token categories">
            <div class="sp-cat-rail-title">Category</div>
            <div class="sp-cat-list" id="sp-cat-list" role="tablist" aria-label="Market categories"></div>
          </aside>
          <div class="sp-browse-main" id="sp-browse-main">
            <section class="sp-sec" id="sp-feed-sec" aria-label="Token feeds">
              <div class="sp-sec-head">
                <div class="sp-feed-tabs" id="sp-feed-tabs" role="tablist" aria-label="Discovery feeds"></div>
                <div class="sp-arrows">
                  <button type="button" class="sp-arrow" id="sp-scroll-left" aria-label="Scroll left">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m15 18-6-6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  </button>
                  <button type="button" class="sp-arrow" id="sp-scroll-right" aria-label="Scroll right">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m9 18 6-6-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  </button>
                </div>
              </div>
              <div class="sp-cards" id="sp-cards"></div>
            </section>
            <section class="sp-mkt-sec" aria-label="Markets by category">
              <div class="sp-scope-bar">
                <div class="sp-scope-pills" id="sp-scope-pills" role="tablist" aria-label="Market filter">
                  <button type="button" class="sp-scope-pill is-on" data-sp-scope="all" role="tab" aria-selected="true">All</button>
                  <button type="button" class="sp-scope-pill" data-sp-scope="watchlist" role="tab" aria-selected="false">Watchlist</button>
                  <button type="button" class="sp-scope-pill" data-sp-scope="recent" role="tab" aria-selected="false">Recent</button>
                </div>
                <button type="button" class="sp-clear-link" id="sp-clear-recent" hidden>Clear</button>
              </div>
              <div class="sp-mkt-head">
                <span class="sp-mkt-col-market">Market</span>
                <button type="button" class="sp-mkt-sort-btn" data-sp-sort="price"><span>Last price</span><span class="sp-sort-arrow" aria-hidden="true"></span></button>
                <button type="button" class="sp-mkt-sort-btn" data-sp-sort="change"><span>24h change</span><span class="sp-sort-arrow" aria-hidden="true"></span></button>
                <button type="button" class="sp-mkt-sort-btn sp-mkt-col-vol is-on" data-sp-sort="volume"><span>24h volume</span><span class="sp-sort-arrow" aria-hidden="true">&#8595;</span></button>
                <span class="sp-mkt-col-star" aria-hidden="true"></span>
              </div>
              <div class="sp-mkt-groups" id="sp-mkt-groups"></div>
            </section>
          </div>
        </div>
      </div>
      <div class="sp-results" id="sp-results" hidden>
        <div class="sp-results-body">
          <div id="palette-list" class="sp-list" role="listbox" aria-label="Token search results"></div>
        </div>
        <button type="button" class="sp-show-all" id="sp-show-all" hidden></button>
      </div>
      <div class="sp-keys" aria-hidden="true">
        <span class="sp-key-hint"><kbd class="sp-key-kbd">&#8593;</kbd><kbd class="sp-key-kbd">&#8595;</kbd> to navigate</span>
        <span class="sp-key-hint"><kbd class="sp-key-kbd">&#8629;</kbd> to open</span>
        <span class="sp-key-hint"><kbd class="sp-key-kbd">esc</kbd> to close</span>
        <span class="sp-keys-end"><kbd class="sp-key-kbd">/</kbd> or <kbd class="sp-key-kbd" id="sp-mod-kbd">&#8984;K</kbd> to open</span>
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
      <div class="footer-attr">Market data via <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">CoinGecko</a></div>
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
  l?: string[]; // lists
  mc?: number | null; // marketCapUsd
  lp?: 1; // 1 when token originated from a verified Solana launchpad
  sp?: number[] | null; // compact 24h sparkline points
  dup?: 1; // 1 when another active token shares this uppercase symbol
  cm?: 1; // 1 when token is a physical metal or commodity ETF/equity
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
  includeSparkline = false,
): CompactPaletteToken {
  const isDup = dupSymbols?.has(token.symbol.trim().toUpperCase()) ?? false;
  const isLaunchpad =
    (token.launchpad !== null && token.launchpad !== "dex-native") ||
    token.origin?.category === "launchpad-graduated";
  const isCommodity = isCommodityAsset({
    symbol: token.symbol,
    name: token.name,
    lists: token.lists,
  });
  let sp: number[] | null | undefined;
  if (includeSparkline) {
    const raw24 = sliceSparkline24h(token.market.sparkline7d);
    sp =
      raw24 && raw24.length >= 2
        ? raw24
            .slice(-24)
            .filter((v) => typeof v === "number" && Number.isFinite(v))
            .map((v) => Number(v.toPrecision(4)))
        : null;
  }
  return {
    m: token.mint,
    s: token.symbol,
    n: token.name,
    st: token.status,
    lg: token.logoUrl && isSafeHttpsUrl(token.logoUrl) ? token.logoUrl : null,
    pr: token.market.priceUsd,
    c24: token.market.change24hPct,
    v24: token.market.volume24hUsd,
    l: token.lists,
    mc: token.market.marketCapUsd,
    ...(isLaunchpad ? { lp: 1 as const } : {}),
    ...(includeSparkline ? { sp: sp ?? null } : {}),
    ...(isDup ? { dup: 1 as const } : {}),
    ...(isCommodity ? { cm: 1 as const } : {}),
  };
}

/**
 * Shared client-side JS module (string embedded inside nonce-protected <script>)
 * powering the UPB-style GlobalSearch dropdown modal across /, /token/:mint, and /methodology.
 * Uses pure DOM creation APIs (zero innerHTML, zero inline styles).
 */
export const COMMAND_PALETTE_CLIENT_JS = `
      function initCommandPalette(paletteTokens) {
        const pop = document.getElementById("cmd-palette");
        const headerWrap = document.getElementById("header-search-wrap");
        const headerInput = document.getElementById("header-search-input");
        const headerClear = document.getElementById("header-search-clear");
        const headerKbd = document.getElementById("header-search-kbd");
        const mobileInput = document.getElementById("palette-input");
        const mobileClear = document.getElementById("palette-clear");
        const browseEl = document.getElementById("sp-browse");
        const catListEl = document.getElementById("sp-cat-list");
        const browseMainEl = document.getElementById("sp-browse-main");
        const feedSecEl = document.getElementById("sp-feed-sec");
        const feedTabsEl = document.getElementById("sp-feed-tabs");
        const cardsEl = document.getElementById("sp-cards");
        const scrollLeftBtn = document.getElementById("sp-scroll-left");
        const scrollRightBtn = document.getElementById("sp-scroll-right");
        const scopePillsEl = document.getElementById("sp-scope-pills");
        const clearRecentBtn = document.getElementById("sp-clear-recent");
        const mktGroupsEl = document.getElementById("sp-mkt-groups");
        const resultsEl = document.getElementById("sp-results");
        const list = document.getElementById("palette-list");
        const showAllBtn = document.getElementById("sp-show-all");
        const modKbdEl = document.getElementById("sp-mod-kbd");
        if (!pop || !list) return;

        const SVG_NS = "http://www.w3.org/2000/svg";
        const COMPACT_MQ = "(max-width: 1080px), (hover: none) and (pointer: coarse) and (max-width: 1366px)";
        const WATCHLIST_KEY = "pennysia_tokens_watchlist";
        const RECENT_KEY = "pennysia_tokens_recent";
        const CRYPTO_LISTS = new Set(["majors", "defi", "lsts", "memes", "ai", "depin"]);

        const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
        if (modKbdEl) modKbdEl.textContent = isMac ? "\u2318K" : "Ctrl K";
        if (headerKbd && !isMac) {
          const caps = headerKbd.querySelectorAll(".kbd-cap");
          if (caps.length >= 1) caps[0].textContent = "Ctrl";
        }

        const CATS = [
          { id: "all", label: "All markets" },
          { id: "crypto", label: "Crypto" },
          { id: "currencies", label: "Currencies" },
          { id: "lsts", label: "LSTs" },
          { id: "rwas", label: "RWAs" },
          { id: "stocks", label: "ETFs & Stocks" },
          { id: "commodities", label: "Commodities" },
          { id: "defi", label: "DeFi" },
          { id: "perps", label: "Perps" },
          { id: "memes", label: "Memes" },
          { id: "launchpads", label: "Launchpads" },
          { id: "ai-depin", label: "AI & DePIN" },
        ];
        const CAT_BADGE_MAP = {
          currencies: "Currency",
          lsts: "LST",
          rwas: "RWA",
          stocks: "Stock",
          commodities: "Commodity",
          defi: "DeFi",
          perps: "Perp",
          memes: "Meme",
          "ai-depin": "AI & DePIN",
          launchpads: "Launchpad",
          crypto: "Crypto",
        };
        const FEED_TABS = [
          { id: "trending", label: "Trending" },
          { id: "hot", label: "Hot" },
          { id: "gainers", label: "Top Gainers" },
          { id: "losers", label: "Top Losers" },
          { id: "launchpads", label: "Launchpads" },
        ];
        const PAGES = [
          { label: "Verified Token Directory", sub: "Browse all verified Solana assets", href: "/" },
          { label: "How It Works", sub: "Filtration pipeline, sources, and safety gates", href: "/methodology" },
        ];

        let tokens = Array.isArray(paletteTokens) ? paletteTokens : [];
        const byMint = new Map();
        function syncPaletteTokens(nextTokens) {
          tokens = Array.isArray(nextTokens) ? nextTokens : [];
          byMint.clear();
          for (const t of tokens) byMint.set(t.m, t);
        }
        syncPaletteTokens(tokens);

        let isOpen = false;
        let query = "";
        let activeIndex = -1;
        let currentItems = [];
        let showAllLimit = 20;
        let feed = "trending";
        let category = "all";
        let scope = "all";
        let sortBy = "volume";
        let sortDir = "desc";
        let browseRendered = false;

        function readStoredList(key) {
          try {
            const raw = window.localStorage.getItem(key);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
          } catch {
            return [];
          }
        }
        function writeStoredList(key, arr) {
          try {
            window.localStorage.setItem(key, JSON.stringify(arr.slice(0, 60)));
          } catch {}
        }

        let watchlist = new Set(readStoredList(WATCHLIST_KEY));
        let recent = readStoredList(RECENT_KEY);

        function pushRecentMint(mint) {
          if (!mint) return;
          recent = [mint].concat(recent.filter((x) => x !== mint)).slice(0, 30);
          writeStoredList(RECENT_KEY, recent);
        }
        function toggleWatchlist(mint) {
          if (watchlist.has(mint)) watchlist.delete(mint);
          else watchlist.add(mint);
          writeStoredList(WATCHLIST_KEY, Array.from(watchlist));
          renderMarketTable();
        }

        function isCompact() {
          return typeof window.matchMedia === "function" && window.matchMedia(COMPACT_MQ).matches;
        }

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
          const m = /^(\\d)\\.(\\d+)e-(\\d+)$/.exec(a.toExponential(2));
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

        function fmtDelta(v, signed) {
          if (typeof v !== "number" || !Number.isFinite(v)) return { text: "\u2014", cls: "tone-flat" };
          const a = Math.abs(v);
          if (a < 0.005) return { text: "0.00%", cls: "tone-flat" };
          const s = a >= 100 ? a.toFixed(1) : a.toFixed(2);
          if (signed) {
            if (v > 0) return { text: "+" + s + "%", cls: "tone-pos" };
            if (v < 0) return { text: "-" + s + "%", cls: "tone-neg" };
          } else {
            if (v > 0) return { text: "\u25b2 " + s + "%", cls: "tone-pos" };
            if (v < 0) return { text: "\u25bc " + s + "%", cls: "tone-neg" };
          }
          return { text: "0.00%", cls: "tone-flat" };
        }

        function node(tag, cls, txt) {
          const el = document.createElement(tag);
          if (cls) el.className = cls;
          if (txt !== undefined) el.textContent = txt;
          return el;
        }

        function svgEl(tag, attrs) {
          const el = document.createElementNS(SVG_NS, tag);
          if (attrs) {
            for (const k of Object.keys(attrs)) el.setAttribute(k, String(attrs[k]));
          }
          return el;
        }

        function makeCatIcon(id) {
          const svg = svgEl("svg", {
            class: "sp-cat-ico",
            width: 15,
            height: 15,
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "1.8",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
            "aria-hidden": "true",
          });
          if (id === "all") {
            svg.appendChild(svgEl("rect", { x: 3, y: 3, width: 7, height: 7, rx: 1.5 }));
            svg.appendChild(svgEl("rect", { x: 14, y: 3, width: 7, height: 7, rx: 1.5 }));
            svg.appendChild(svgEl("rect", { x: 3, y: 14, width: 7, height: 7, rx: 1.5 }));
            svg.appendChild(svgEl("rect", { x: 14, y: 14, width: 7, height: 7, rx: 1.5 }));
          } else if (id === "perps") {
            svg.appendChild(svgEl("path", { d: "M3 17l6-6 4 4 8-8" }));
            svg.appendChild(svgEl("path", { d: "M16 7h5v5" }));
          } else if (id === "currencies") {
            svg.appendChild(svgEl("circle", { cx: 12, cy: 12, r: 9 }));
            svg.appendChild(svgEl("path", { d: "M12 7v10" }));
            svg.appendChild(svgEl("path", { d: "M14.8 9.5c0-1.1-1.2-2-2.8-2s-2.8.9-2.8 2c0 1.2 1.2 1.7 2.8 2 1.6.3 2.8.8 2.8 2 0 1.2-1.2 2-2.8 2s-2.8-.8-2.8-2" }));
          } else if (id === "lsts") {
            svg.appendChild(svgEl("path", { d: "m12 3 9 4.5-9 4.5-9-4.5Z" }));
            svg.appendChild(svgEl("path", { d: "m3 12 9 4.5 9-4.5" }));
            svg.appendChild(svgEl("path", { d: "m3 16.5 9 4.5 9-4.5" }));
          } else if (id === "rwas") {
            svg.appendChild(svgEl("path", { d: "M21 12A9 9 0 1 1 12 3v9Z" }));
            svg.appendChild(svgEl("path", { d: "M15.5 3.7A9 9 0 0 1 20.3 8.5H15.5Z" }));
          } else if (id === "stocks") {
            svg.appendChild(svgEl("path", { d: "M7 4v16" }));
            svg.appendChild(svgEl("rect", { x: 5, y: 8, width: 4, height: 6, rx: 1 }));
            svg.appendChild(svgEl("path", { d: "M17 4v16" }));
            svg.appendChild(svgEl("rect", { x: 15, y: 10, width: 4, height: 6, rx: 1 }));
          } else if (id === "commodities") {
            svg.appendChild(svgEl("path", { d: "M6 18h12l-1.8-5H7.8L6 18Z" }));
            svg.appendChild(svgEl("path", { d: "M8.8 11h6.4l-1.4-4h-3.6l-1.4 4Z" }));
          } else if (id === "memes") {
            svg.appendChild(svgEl("path", { d: "M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9Z" }));
            svg.appendChild(svgEl("path", { d: "M18.5 16.5 19.5 19l2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1Z" }));
          } else if (id === "launchpads") {
            svg.appendChild(svgEl("path", { d: "M12 2.5c2.8 2 4.3 5.2 4.3 9l-2.3 2h-4l-2.3-2c0-3.8 1.5-7 4.3-9Z" }));
            svg.appendChild(svgEl("circle", { cx: 12, cy: 9, r: 1.5 }));
            svg.appendChild(svgEl("path", { d: "M10 17l2 3 2-3" }));
          } else if (id === "defi") {
            svg.appendChild(svgEl("path", { d: "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.5 1.5" }));
            svg.appendChild(svgEl("path", { d: "M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.5-1.5" }));
          } else if (id === "ai-depin") {
            svg.appendChild(svgEl("rect", { x: 7, y: 7, width: 10, height: 10, rx: 2 }));
            svg.appendChild(svgEl("path", { d: "M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" }));
          } else {
            svg.appendChild(svgEl("circle", { cx: 9.5, cy: 14.5, r: 5.5 }));
            svg.appendChild(svgEl("path", { d: "M11.6 9.3a5.5 5.5 0 1 1 3.1 9.1" }));
          }
          return svg;
        }

        function makeStarIcon(filled) {
          const svg = svgEl("svg", {
            width: 15,
            height: 15,
            viewBox: "0 0 24 24",
            fill: filled ? "currentColor" : "none",
            stroke: "currentColor",
            "stroke-width": "1.8",
            "stroke-linejoin": "round",
            "aria-hidden": "true",
          });
          svg.appendChild(svgEl("path", { d: "m12 3.5 2.65 5.37 5.93.86-4.29 4.18 1.01 5.91L12 17.03l-5.3 2.79 1.01-5.91-4.29-4.18 5.93-.86L12 3.5Z" }));
          return svg;
        }

        function makeDotSparkSvg(points, tone) {
          if (!Array.isArray(points) || points.length < 2) return null;
          const cols = 42;
          const rows = 16;
          const nLevels = 8;
          const scale = 0.56;
          const smooth = points.map((_, i) => {
            const s = Math.max(0, i - 1);
            const e = Math.min(points.length, i + 2);
            let sum = 0;
            for (let j = s; j < e; j += 1) sum += points[j];
            return sum / (e - s);
          });
          let lo = smooth[0];
          let hi = smooth[0];
          for (const v of smooth) {
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
          const span = hi - lo || 1;
          const pitchY = 100 / rows;
          const levels = Array.from({ length: nLevels }, () => "");
          let endX = 0;
          let endY = 50;
          for (let c = 0; c < cols; c += 1) {
            const x = Math.round((((c + 0.5) / cols) * 240) * 10) / 10;
            const pos = (c / (cols - 1)) * (smooth.length - 1);
            const idx = Math.floor(pos);
            const a = smooth[idx];
            const b = smooth[Math.min(idx + 1, smooth.length - 1)];
            const val = a + (b - a) * (pos - idx);
            const lineY = 12 + (1 - (val - lo) / span) * 60;
            const first = Math.max(0, Math.min(rows - 1, Math.ceil((lineY - pitchY / 2) / pitchY - 0.5)));
            for (let r = first; r < rows; r += 1) {
              const y = Math.round(((r + 0.5) * pitchY) * 10) / 10;
              const depth = (r - first - 1) / Math.max(1, rows - 2 - first);
              const lvl = r === first ? 0 : 1 + Math.min(nLevels - 2, Math.floor(depth * (nLevels - 1)));
              levels[lvl] += "M" + x + " " + y + "h0";
            }
            if (c === cols - 1) {
              endX = x;
              endY = Math.round(((first + 0.5) * pitchY) * 10) / 10;
            }
          }
          const color = tone === "tone-neg" ? "var(--chart-down)" : "var(--chart-up)";
          const svg = svgEl("svg", {
            class: "sp-card-spark",
            viewBox: "0 0 240 100",
            preserveAspectRatio: "none",
            fill: "none",
            "aria-hidden": "true",
          });
          for (let i = 0; i < nLevels; i += 1) {
            if (!levels[i]) continue;
            const op = i === 0 ? 1 : Math.round((0.34 - (0.29 * (i - 1)) / (nLevels - 2)) * 100) / 100;
            svg.appendChild(svgEl("path", {
              d: levels[i],
              fill: "none",
              stroke: color,
              "stroke-width": String(Math.round((4.2 - (2.8 * i) / (nLevels - 1)) * scale * 100) / 100),
              "stroke-opacity": String(op),
              "stroke-linecap": "round",
              "vector-effect": "non-scaling-stroke",
            }));
          }
          svg.appendChild(svgEl("path", {
            d: "M" + endX + " " + endY + "h0",
            fill: "none",
            stroke: color,
            "stroke-width": String(Math.round(12 * scale * 100) / 100),
            "stroke-opacity": "0.22",
            "stroke-linecap": "round",
            "vector-effect": "non-scaling-stroke",
          }));
          svg.appendChild(svgEl("path", {
            d: "M" + endX + " " + endY + "h0",
            fill: "none",
            stroke: color,
            "stroke-width": String(Math.round(6 * scale * 100) / 100),
            "stroke-linecap": "round",
            "vector-effect": "non-scaling-stroke",
          }));
          return svg;
        }

        function makeTokenAvatar(t, sizeCls, px) {
          const avatar = node("span", "tok-avatar " + sizeCls);
          const mono = node("span", "tok-mono", (t.s || "?").slice(0, 2).toUpperCase());
          if (t.lg) {
            const img = node("img", "tok-img");
            img.src = t.lg;
            img.alt = "";
            img.width = px;
            img.height = px;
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
          return avatar;
        }

        function tokenMatchesCat(t, catId) {
          if (catId === "all") return true;
          const lists = Array.isArray(t.l) ? t.l : [];
          if (catId === "crypto") return lists.some((id) => CRYPTO_LISTS.has(id));
          if (catId === "currencies") return lists.includes("stablecoins");
          if (catId === "launchpads") return t.lp === 1;
          if (catId === "commodities") return t.cm === 1;
          if (catId === "ai-depin") return lists.includes("ai") || lists.includes("depin");
          return lists.includes(catId);
        }

        function tokenPrimaryCatId(t) {
          const lists = Array.isArray(t.l) ? t.l : [];
          if (lists.includes("perps")) return "perps";
          if (lists.includes("stablecoins")) return "currencies";
          if (lists.includes("lsts")) return "lsts";
          if (t.cm === 1) return "commodities";
          if (lists.includes("stocks")) return "stocks";
          if (lists.includes("rwas")) return "rwas";
          if (lists.includes("defi")) return "defi";
          if (lists.includes("memes")) return "memes";
          if (lists.includes("ai") || lists.includes("depin")) return "ai-depin";
          if (t.lp === 1) return "launchpads";
          if (lists.some((id) => CRYPTO_LISTS.has(id))) return "crypto";
          return "crypto";
        }

        function cmpNull(a, b, dir) {
          const aOk = typeof a === "number" && Number.isFinite(a);
          const bOk = typeof b === "number" && Number.isFinite(b);
          if (aOk && bOk) return dir === "asc" ? a - b : b - a;
          if (aOk) return -1;
          if (bOk) return 1;
          return 0;
        }

        function sortTokenList(listIn, key, dir) {
          return listIn.slice().sort((a, b) => {
            const va = key === "price" ? a.pr : key === "change" ? a.c24 : a.v24;
            const vb = key === "price" ? b.pr : key === "change" ? b.c24 : b.v24;
            return cmpNull(va, vb, dir) || cmpNull(a.mc, b.mc, "desc") || (a.s || "").localeCompare(b.s || "");
          });
        }

        function renderCategoryRail() {
          if (!catListEl) return;
          const frag = document.createDocumentFragment();
          for (const cat of CATS) {
            if (cat.id !== "all" && !tokens.some((t) => tokenMatchesCat(t, cat.id))) continue;
            const btn = node("button", cat.id === category ? "sp-cat-item is-on" : "sp-cat-item");
            btn.type = "button";
            btn.setAttribute("role", "tab");
            btn.setAttribute("aria-selected", cat.id === category ? "true" : "false");
            btn.appendChild(makeCatIcon(cat.id));
            btn.appendChild(node("span", "sp-cat-label", cat.label));
            btn.addEventListener("click", () => {
              category = cat.id;
              renderCategoryRail();
              renderMarketTable();
              if (browseMainEl) browseMainEl.scrollTop = 0;
            });
            frag.appendChild(btn);
          }
          catListEl.replaceChildren(frag);
        }

        function renderFeedTabs() {
          if (!feedTabsEl) return;
          const frag = document.createDocumentFragment();
          for (const tab of FEED_TABS) {
            const btn = node("button", tab.id === feed ? "sp-feed-tab is-on" : "sp-feed-tab", tab.label);
            btn.type = "button";
            btn.setAttribute("role", "tab");
            btn.setAttribute("aria-selected", tab.id === feed ? "true" : "false");
            btn.addEventListener("click", () => {
              feed = tab.id;
              renderFeedTabs();
              renderFeedCards();
              if (cardsEl) cardsEl.scrollLeft = 0;
            });
            frag.appendChild(btn);
          }
          feedTabsEl.replaceChildren(frag);
        }

        function renderFeedCards() {
          if (!cardsEl || !feedSecEl) return;
          if (tokens.length === 0) {
            feedSecEl.hidden = true;
            return;
          }
          feedSecEl.hidden = false;
          let pool = tokens.slice();
          if (feed === "gainers" || feed === "losers") {
            pool = pool.filter((t) => !tokenMatchesCat(t, "currencies") && typeof t.c24 === "number" && Number.isFinite(t.c24));
          } else if (feed === "launchpads") {
            pool = pool.filter((t) => t.lp === 1);
          }
          if (feed === "trending" || feed === "launchpads") {
            pool.sort((a, b) => cmpNull(a.v24, b.v24, "desc") || cmpNull(a.mc, b.mc, "desc"));
          } else if (feed === "hot") {
            pool.sort((a, b) => cmpNull(a.mc, b.mc, "desc") || cmpNull(a.v24, b.v24, "desc"));
          } else if (feed === "gainers") {
            pool.sort((a, b) => cmpNull(a.c24, b.c24, "desc") || cmpNull(a.v24, b.v24, "desc"));
          } else {
            pool.sort((a, b) => cmpNull(a.c24, b.c24, "asc") || cmpNull(a.v24, b.v24, "desc"));
          }
          const picked = pool.slice(0, 8);
          const frag = document.createDocumentFragment();
          for (const t of picked) {
            const slot = node("div", "sp-card-slot");
            const card = node("a", "sp-card");
            card.href = "/token/" + encodeURIComponent(t.m);
            card.addEventListener("click", () => {
              pushRecentMint(t.m);
              closePalette();
            });
            const head = node("span", "sp-card-head");
            head.appendChild(makeTokenAvatar(t, "sp-tok-36", 36));
            const idCol = node("span", "sp-card-id");
            idCol.appendChild(node("span", "sp-card-sym", t.s));
            idCol.appendChild(node("span", "sp-card-name", t.n));
            head.appendChild(idCol);
            card.appendChild(head);

            const priceRow = node("span", "sp-card-price-row");
            priceRow.appendChild(node("span", "sp-card-price tnum", fmtP(t.pr)));
            const d = fmtDelta(t.c24, false);
            priceRow.appendChild(node("span", "sp-card-change tnum " + d.cls, d.text));
            card.appendChild(priceRow);

            const sparkSlot = node("span", "sp-card-spark-slot");
            const sparkSvg = makeDotSparkSvg(t.sp, d.cls);
            if (sparkSvg) {
              sparkSlot.appendChild(sparkSvg);
            } else {
              sparkSlot.appendChild(node("span", "sp-card-spark-empty"));
            }
            card.appendChild(sparkSlot);
            slot.appendChild(card);
            frag.appendChild(slot);
          }
          if (picked.length === 0) {
            frag.appendChild(node("div", "sp-empty", "No tokens available in this feed yet."));
          }
          cardsEl.replaceChildren(frag);
        }

        function syncScopeAndSortUi() {
          if (scopePillsEl) {
            for (const btn of scopePillsEl.querySelectorAll("[data-sp-scope]")) {
              const on = btn.getAttribute("data-sp-scope") === scope;
              btn.classList.toggle("is-on", on);
              btn.setAttribute("aria-selected", on ? "true" : "false");
            }
          }
          if (clearRecentBtn) {
            clearRecentBtn.hidden = !(scope === "recent" && recent.length > 0);
          }
          for (const btn of pop.querySelectorAll("[data-sp-sort]")) {
            const on = btn.getAttribute("data-sp-sort") === sortBy;
            btn.classList.toggle("is-on", on);
            const arrow = btn.querySelector(".sp-sort-arrow");
            if (arrow) arrow.textContent = on ? (sortDir === "desc" ? "\u2193" : "\u2191") : "";
          }
        }

        function buildMarketRow(t) {
          const li = node("li", "sp-mkt-row");
          const link = node("a", "sp-mkt-row-link");
          link.href = "/token/" + encodeURIComponent(t.m);
          link.addEventListener("click", () => {
            pushRecentMint(t.m);
            closePalette();
          });

          const idWrap = node("span", "sp-mkt-identity");
          idWrap.appendChild(makeTokenAvatar(t, "sp-tok-32", 32));
          const nameCol = node("span", "sp-mkt-name-col");
          const symLine = node("span", "sp-mkt-sym-line");
          symLine.appendChild(node("span", "sp-mkt-sym", t.s));
          const badgeLbl = CAT_BADGE_MAP[tokenPrimaryCatId(t)];
          if (badgeLbl) symLine.appendChild(node("span", "sp-cat-badge", badgeLbl));
          if (t.dup === 1) {
            const shortM = t.m.length > 10 ? t.m.slice(0, 4) + "\u2026" + t.m.slice(-4) : t.m;
            symLine.appendChild(node("span", "dup-mint-tag", shortM));
          }
          nameCol.appendChild(symLine);
          nameCol.appendChild(node("span", "sp-mkt-name", t.n));
          idWrap.appendChild(nameCol);
          link.appendChild(idWrap);

          link.appendChild(node("span", "sp-mkt-price tnum", fmtP(t.pr)));
          const d = fmtDelta(t.c24, true);
          link.appendChild(node("span", "sp-mkt-change tnum " + d.cls, d.text));
          link.appendChild(node("span", "sp-mkt-vol tnum", fmtV(t.v24)));
          li.appendChild(link);

          const starCell = node("span", "sp-mkt-star-cell");
          const saved = watchlist.has(t.m);
          const starBtn = node("button", saved ? "sp-star-btn is-saved" : "sp-star-btn");
          starBtn.type = "button";
          starBtn.setAttribute("aria-label", saved ? "Remove " + t.s + " from watchlist" : "Add " + t.s + " to watchlist");
          starBtn.setAttribute("aria-pressed", saved ? "true" : "false");
          starBtn.appendChild(makeStarIcon(saved));
          starBtn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            toggleWatchlist(t.m);
          });
          starCell.appendChild(starBtn);
          li.appendChild(starCell);
          return li;
        }

        function renderMarketTable() {
          if (!mktGroupsEl) return;
          syncScopeAndSortUi();
          let scoped = [];
          if (scope === "watchlist") {
            scoped = tokens.filter((t) => watchlist.has(t.m));
          } else if (scope === "recent") {
            for (const m of recent) {
              const found = byMint.get(m);
              if (found) scoped.push(found);
            }
          } else {
            scoped = tokens;
          }

          let groups = [];
          if (category !== "all") {
            const matched = scoped.filter((t) => tokenMatchesCat(t, category));
            const meta = CATS.find((c) => c.id === category);
            if (matched.length > 0) {
              const ordered = scope === "recent" ? matched : sortTokenList(matched, sortBy, sortDir);
              groups.push({ label: meta ? meta.label : category, list: ordered.slice(0, 30) });
            }
          } else if (scope === "recent") {
            if (scoped.length > 0) groups.push({ label: "Recent", list: scoped.slice(0, 20) });
          } else {
            const buckets = new Map();
            for (const t of scoped) {
              const cid = tokenPrimaryCatId(t);
              if (!buckets.has(cid)) buckets.set(cid, []);
              buckets.get(cid).push(t);
            }
            for (const cat of CATS) {
              if (cat.id === "all") continue;
              const arr = buckets.get(cat.id);
              if (!arr || arr.length === 0) continue;
              const ordered = sortTokenList(arr, sortBy, sortDir);
              groups.push({ label: cat.label, list: ordered.slice(0, 6) });
            }
          }

          const frag = document.createDocumentFragment();
          if (groups.length === 0) {
            const msg =
              scope === "watchlist"
                ? "No tokens in your watchlist for this category."
                : scope === "recent"
                  ? "No recently searched or viewed tokens yet."
                  : "No markets available in this category.";
            frag.appendChild(node("p", "sp-empty", msg));
          } else {
            for (const g of groups) {
              const wrap = node("div", "sp-mkt-group");
              wrap.appendChild(node("h3", "sp-mkt-group-title", g.label));
              const ul = node("ul", "sp-mkt-list");
              for (const t of g.list) ul.appendChild(buildMarketRow(t));
              wrap.appendChild(ul);
              frag.appendChild(wrap);
            }
          }
          mktGroupsEl.replaceChildren(frag);
        }

        function scoreToken(t, q) {
          const sym = (t.s || "").toLowerCase();
          const name = (t.n || "").toLowerCase();
          const mint = (t.m || "").toLowerCase();
          if (sym === q) return 0;
          if (mint === q) return 1;
          if (sym.startsWith(q)) return 2;
          if (name.startsWith(q)) return 3;
          if (sym.includes(q)) return 4;
          if (name.includes(q)) return 5;
          if (mint.includes(q)) return 6;
          return -1;
        }

        function renderSearchResults() {
          const q = query.trim().toLowerCase();
          const scored = [];
          for (const t of tokens) {
            const sc = scoreToken(t, q);
            if (sc >= 0) scored.push({ sc, t });
          }
          scored.sort((a, b) => a.sc - b.sc || cmpNull(a.t.v24, b.t.v24, "desc"));
          const matchedTokens = scored.slice(0, showAllLimit).map((x) => x.t);
          const matchedCats = CATS.filter((c) => c.id !== "all" && c.label.toLowerCase().includes(q)).slice(0, 3);
          const matchedPages = PAGES.filter((p) => p.label.toLowerCase().includes(q) || p.sub.toLowerCase().includes(q)).slice(0, 2);

          currentItems = [];
          activeIndex = -1;
          const frag = document.createDocumentFragment();
          let optionIdx = 0;

          if (matchedTokens.length > 0) {
            const sec = node("div", "sp-res-sec");
            sec.appendChild(node("p", "sp-res-title", "Tokens (" + scored.length + ")"));
            for (const t of matchedTokens) {
              const idx = optionIdx++;
              const item = node("a", "sp-opt");
              item.href = "/token/" + encodeURIComponent(t.m);
              item.id = "sp-opt-" + idx;
              item.setAttribute("role", "option");
              item.setAttribute("aria-selected", "false");
              item.setAttribute("data-sp-idx", String(idx));
              item.appendChild(makeTokenAvatar(t, "sp-tok-32", 32));
              const idCol = node("div", "sp-opt-id");
              const top = node("div", "sp-opt-name-row");
              top.appendChild(node("span", "sp-opt-sym", t.s));
              const bLbl = CAT_BADGE_MAP[tokenPrimaryCatId(t)];
              if (bLbl) top.appendChild(node("span", "sp-cat-badge", bLbl));
              if (t.dup === 1) {
                const shortM = t.m.length > 10 ? t.m.slice(0, 4) + "\u2026" + t.m.slice(-4) : t.m;
                top.appendChild(node("span", "dup-mint-tag", shortM));
              }
              idCol.appendChild(top);
              idCol.appendChild(node("div", "sp-opt-sub", t.n));
              item.appendChild(idCol);

              const right = node("div", "sp-opt-px");
              right.appendChild(node("div", "sp-opt-price tnum", fmtP(t.pr)));
              const d = fmtDelta(t.c24, true);
              right.appendChild(node("div", "sp-opt-change tnum " + d.cls, d.text));
              item.appendChild(right);

              item.addEventListener("mouseenter", () => setSelected(idx));
              item.addEventListener("click", () => {
                pushRecentMint(t.m);
                closePalette();
              });
              sec.appendChild(item);
              currentItems.push({ href: item.href, mint: t.m });
            }
            frag.appendChild(sec);
          }

          if (matchedCats.length > 0) {
            const sec = node("div", "sp-res-sec");
            sec.appendChild(node("p", "sp-res-title", "Categories"));
            for (const c of matchedCats) {
              const idx = optionIdx++;
              const item = node("a", "sp-opt");
              item.href = "/?tab=" + encodeURIComponent(c.id);
              item.id = "sp-opt-" + idx;
              item.setAttribute("role", "option");
              item.setAttribute("aria-selected", "false");
              item.setAttribute("data-sp-idx", String(idx));
              const icoWrap = node("span", "sp-opt-cat-ico");
              icoWrap.appendChild(makeCatIcon(c.id));
              item.appendChild(icoWrap);
              const idCol = node("div", "sp-opt-id");
              idCol.appendChild(node("div", "sp-opt-sym", c.label));
              idCol.appendChild(node("div", "sp-opt-sub", "Filter directory by " + c.label));
              item.appendChild(idCol);
              item.addEventListener("mouseenter", () => setSelected(idx));
              item.addEventListener("click", closePalette);
              sec.appendChild(item);
              currentItems.push({ href: item.href, mint: null });
            }
            frag.appendChild(sec);
          }

          if (matchedPages.length > 0) {
            const sec = node("div", "sp-res-sec");
            sec.appendChild(node("p", "sp-res-title", "Pages"));
            for (const p of matchedPages) {
              const idx = optionIdx++;
              const item = node("a", "sp-opt");
              item.href = p.href;
              item.id = "sp-opt-" + idx;
              item.setAttribute("role", "option");
              item.setAttribute("aria-selected", "false");
              item.setAttribute("data-sp-idx", String(idx));
              const idCol = node("div", "sp-opt-id");
              idCol.appendChild(node("div", "sp-opt-sym", p.label));
              idCol.appendChild(node("div", "sp-opt-sub", p.sub));
              item.appendChild(idCol);
              item.addEventListener("mouseenter", () => setSelected(idx));
              item.addEventListener("click", closePalette);
              sec.appendChild(item);
              currentItems.push({ href: item.href, mint: null });
            }
            frag.appendChild(sec);
          }

          if (optionIdx === 0) {
            frag.appendChild(node("p", "sp-empty", 'No tokens, categories, or pages match "' + query.trim() + '".'));
          }
          list.replaceChildren(frag);

          if (showAllBtn) {
            const canExpand = scored.length > matchedTokens.length && showAllLimit < 60;
            showAllBtn.hidden = !canExpand;
            if (canExpand) {
              showAllBtn.textContent = "Show more results (" + scored.length + " total)";
            }
          }
          if (currentItems.length > 0) setSelected(0);
          else {
            if (headerInput) headerInput.removeAttribute("aria-activedescendant");
            if (mobileInput) mobileInput.removeAttribute("aria-activedescendant");
          }
        }

        function setSelected(nextIdx) {
          if (currentItems.length === 0) return;
          activeIndex = (nextIdx + currentItems.length) % currentItems.length;
          const items = list.querySelectorAll(".sp-opt");
          let activeId = "";
          for (let i = 0; i < items.length; i += 1) {
            const isSel = i === activeIndex;
            items[i].classList.toggle("is-selected", isSel);
            items[i].setAttribute("aria-selected", isSel ? "true" : "false");
            if (isSel) {
              activeId = items[i].id || "";
              if (typeof items[i].scrollIntoView === "function") {
                items[i].scrollIntoView({ block: "nearest" });
              }
            }
          }
          if (headerInput) {
            if (activeId) headerInput.setAttribute("aria-activedescendant", activeId);
            else headerInput.removeAttribute("aria-activedescendant");
          }
          if (mobileInput) {
            if (activeId) mobileInput.setAttribute("aria-activedescendant", activeId);
            else mobileInput.removeAttribute("aria-activedescendant");
          }
        }

        function syncInputsAndView() {
          const trimmed = query.trim();
          if (headerInput && headerInput.value !== query) headerInput.value = query;
          if (mobileInput && mobileInput.value !== query) mobileInput.value = query;
          if (headerClear) headerClear.hidden = query.length === 0;
          if (mobileClear) mobileClear.hidden = query.length === 0;
          if (headerKbd) headerKbd.hidden = query.length > 0;
          const showResults = trimmed.length > 0;
          pop.classList.toggle("is-results", showResults);
          if (browseEl) browseEl.hidden = showResults;
          if (resultsEl) resultsEl.hidden = !showResults;
          if (!isOpen) return;
          if (showResults) {
            renderSearchResults();
          } else {
            if (headerInput) headerInput.removeAttribute("aria-activedescendant");
            if (mobileInput) mobileInput.removeAttribute("aria-activedescendant");
            if (!browseRendered) {
              renderCategoryRail();
              renderFeedTabs();
              renderFeedCards();
              browseRendered = true;
            }
            renderMarketTable();
          }
        }

        function openPalette(prefill) {
          if (typeof prefill === "string") {
            query = prefill;
            showAllLimit = 20;
          }
          isOpen = true;
          pop.hidden = false;
          if (headerWrap) headerWrap.classList.add("is-open");
          if (headerInput) headerInput.setAttribute("aria-expanded", "true");
          if (mobileInput) mobileInput.setAttribute("aria-expanded", "true");
          if (isCompact()) document.body.classList.add("palette-open");
          syncInputsAndView();
          const target = isCompact() ? mobileInput : headerInput;
          if (target && document.activeElement !== target) {
            window.requestAnimationFrame(() => {
              target.focus();
            });
          }
        }

        function closePalette() {
          isOpen = false;
          pop.hidden = true;
          activeIndex = -1;
          if (headerWrap) headerWrap.classList.remove("is-open");
          if (headerInput) {
            headerInput.setAttribute("aria-expanded", "false");
            headerInput.removeAttribute("aria-activedescendant");
          }
          if (mobileInput) {
            mobileInput.setAttribute("aria-expanded", "false");
            mobileInput.removeAttribute("aria-activedescendant");
          }
          document.body.classList.remove("palette-open");
        }

        function handleInput(val) {
          query = val.slice(0, 64);
          showAllLimit = 20;
          if (!isOpen) openPalette(query);
          else syncInputsAndView();
        }

        function handleKeyNav(event) {
          if (event.key === "Escape") {
            if (isOpen) {
              event.preventDefault();
              closePalette();
              if (headerInput) headerInput.blur();
            }
            return;
          }
          const hasQuery = query.trim().length > 0;
          if (event.key === "ArrowDown" && hasQuery && isOpen) {
            event.preventDefault();
            setSelected(activeIndex + 1);
          } else if (event.key === "ArrowUp" && hasQuery && isOpen) {
            event.preventDefault();
            setSelected(activeIndex - 1);
          } else if (event.key === "Enter" && hasQuery && isOpen) {
            const chosen = currentItems[activeIndex];
            if (chosen) {
              event.preventDefault();
              if (chosen.mint) pushRecentMint(chosen.mint);
              closePalette();
              window.location.assign(chosen.href);
            }
          }
        }

        if (headerInput) {
          headerInput.addEventListener("focus", () => openPalette());
          headerInput.addEventListener("click", () => openPalette());
          headerInput.addEventListener("input", () => handleInput(headerInput.value || ""));
          headerInput.addEventListener("keydown", handleKeyNav);
        }
        if (mobileInput) {
          mobileInput.addEventListener("input", () => handleInput(mobileInput.value || ""));
          mobileInput.addEventListener("keydown", handleKeyNav);
        }
        if (headerClear) {
          headerClear.addEventListener("mousedown", (e) => e.preventDefault());
          headerClear.addEventListener("click", () => {
            query = "";
            showAllLimit = 20;
            syncInputsAndView();
            if (headerInput) headerInput.focus();
          });
        }
        if (mobileClear) {
          mobileClear.addEventListener("mousedown", (e) => e.preventDefault());
          mobileClear.addEventListener("click", () => {
            query = "";
            showAllLimit = 20;
            syncInputsAndView();
            if (mobileInput) mobileInput.focus();
          });
        }
        if (scrollLeftBtn && cardsEl) {
          scrollLeftBtn.addEventListener("click", () => {
            cardsEl.scrollBy({ left: -Math.max(240, cardsEl.clientWidth * 0.8), behavior: "smooth" });
          });
        }
        if (scrollRightBtn && cardsEl) {
          scrollRightBtn.addEventListener("click", () => {
            cardsEl.scrollBy({ left: Math.max(240, cardsEl.clientWidth * 0.8), behavior: "smooth" });
          });
        }
        if (scopePillsEl) {
          for (const btn of scopePillsEl.querySelectorAll("[data-sp-scope]")) {
            btn.addEventListener("click", () => {
              scope = btn.getAttribute("data-sp-scope") || "all";
              renderMarketTable();
            });
          }
        }
        if (clearRecentBtn) {
          clearRecentBtn.addEventListener("click", () => {
            recent = [];
            writeStoredList(RECENT_KEY, recent);
            renderMarketTable();
          });
        }
        for (const btn of pop.querySelectorAll("[data-sp-sort]")) {
          btn.addEventListener("click", () => {
            const key = btn.getAttribute("data-sp-sort") || "volume";
            if (sortBy === key) sortDir = sortDir === "desc" ? "asc" : "desc";
            else {
              sortBy = key;
              sortDir = "desc";
            }
            renderMarketTable();
          });
        }
        if (showAllBtn) {
          showAllBtn.addEventListener("click", () => {
            showAllLimit = 60;
            renderSearchResults();
          });
        }

        // Keep desktop input focused when clicking tabs, categories, sorts, or stars inside dropdown
        pop.addEventListener("mousedown", (event) => {
          const t = event.target instanceof Element ? event.target : null;
          if (!t || t.closest("input") || t.closest("a")) return;
          if (!isCompact()) event.preventDefault();
        });

        for (const trigger of document.querySelectorAll("[data-open-palette]")) {
          trigger.addEventListener("click", () => openPalette());
        }
        for (const closer of document.querySelectorAll("[data-close-palette]")) {
          closer.addEventListener("click", closePalette);
        }
        document.addEventListener("pointerdown", (event) => {
          if (!isOpen || isCompact()) return;
          const target = event.target;
          if (!(target instanceof Node)) return;
          if (pop.contains(target)) return;
          if (headerWrap && headerWrap.contains(target)) return;
          closePalette();
        });
        document.addEventListener("keydown", (event) => {
          const isCmdK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
          if (isCmdK) {
            event.preventDefault();
            if (!isOpen) openPalette();
            else {
              closePalette();
              if (headerInput) headerInput.blur();
            }
            return;
          }
          if (event.key === "Escape" && isOpen) {
            event.preventDefault();
            closePalette();
            if (headerInput) headerInput.blur();
            return;
          }
          const activeTag = document.activeElement ? document.activeElement.tagName : "";
          const typing = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";
          if (event.key === "/" && !typing && !isOpen) {
            event.preventDefault();
            openPalette();
          }
        });

        return {
          updateTokens(nextTokens) {
            syncPaletteTokens(nextTokens);
            browseRendered = false;
            if (isOpen) syncInputsAndView();
          },
        };
      }
`;

export const THEME_TOGGLE_CLIENT_JS = `
      function initThemeToggle() {
        const btns = document.querySelectorAll("[data-theme-toggle]");
        if (!btns.length) return;
        const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
        const TAU = Math.PI * 2;
        const waveDyn = document.getElementById("theme-wave-dyn");
        let activeFallback = null;
        let activeVt = null;
        let activeTarget = null;

        function cellHash(c, r) {
          return (((c * 374761393) ^ (r * 668265263)) >>> 0) % 100;
        }

        function persistThemeCookie(next) {
          const secure = window.location.protocol === "https:" ? "; secure" : "";
          document.cookie =
            "${THEME_COOKIE_NAME}=" +
            next +
            "; path=/; max-age=31536000; samesite=lax" +
            secure;
        }

        function applyThemeAttr(next) {
          document.documentElement.dataset.theme = next;
        }

        function easeWave(t) {
          // Exact cubic-bezier(0.35, 0.65, 0.25, 1) matching CSS vtDotWave
          if (t <= 0) return 0;
          if (t >= 1) return 1;
          const x1 = 0.35, y1 = 0.65, x2 = 0.25, y2 = 1;
          const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
          const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
          let u = t;
          for (let i = 0; i < 6; i += 1) {
            const xErr = ((ax * u + bx) * u + cx) * u - t;
            const dx = (3 * ax * u + 2 * bx) * u + cx;
            if (Math.abs(xErr) < 1e-4 || Math.abs(dx) < 1e-5) break;
            u -= xErr / dx;
          }
          u = Math.max(0, Math.min(1, u));
          return ((ay * u + by) * u + cy) * u;
        }

        function buildDotAtlas(accents, cell) {
          const steps = 8;
          const tile = Math.max(8, Math.ceil(cell * 0.85));
          const atlas = document.createElement("canvas");
          atlas.width = tile * steps;
          atlas.height = tile * accents.length;
          const actx = atlas.getContext("2d");
          if (!actx) return null;
          for (let a = 0; a < accents.length; a += 1) {
            actx.fillStyle = accents[a];
            for (let s = 0; s < steps; s += 1) {
              const frac = (s + 1) / steps;
              const rad = frac * cell * 0.36;
              actx.beginPath();
              actx.arc(s * tile + tile * 0.5, a * tile + tile * 0.5, rad, 0, TAU);
              actx.fill();
            }
          }
          return { atlas, tile, steps };
        }

        function createDotFrontierWave(ox, oy, next, maxR, duration) {
          const canvas = document.createElement("canvas");
          canvas.className = "theme-dot-canvas";
          canvas.setAttribute("aria-hidden", "true");
          const w = Math.max(1, window.innerWidth);
          const h = Math.max(1, window.innerHeight);
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          const isDark = next === "dark";
          const accents = isDark
            ? ["#16c784", "#5b4ec4", "#2563c9", "#f1f1f1"]
            : ["#0b7a4d", "#5b4ec4", "#2563c9", "#1d1d1d"];
          const cell = w < 768 ? 14 : 16;
          const ringW = Math.max(100, Math.min(165, maxR * 0.12));
          const sprites = ctx ? buildDotAtlas(accents, cell) : null;
          let rafId = null;
          let done = false;
          let started = false;

          const mount = () => {
            if (!done && !canvas.parentNode && ctx && sprites) {
              document.body.appendChild(canvas);
            }
          };

          const cancel = () => {
            if (done) return;
            done = true;
            if (rafId !== null && typeof cancelAnimationFrame === "function") {
              cancelAnimationFrame(rafId);
              rafId = null;
            }
            if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
          };

          const start = () => {
            if (done || started || !ctx || !sprites) return;
            started = true;
            mount();
            const startTs = typeof performance !== "undefined" ? performance.now() : Date.now();
            const { atlas, tile, steps } = sprites;
            const halfTile = tile * 0.5;
            const tick = (nowTs) => {
              if (done) return;
              const now = typeof nowTs === "number"
                ? nowTs
                : (typeof performance !== "undefined" ? performance.now() : Date.now());
              const t = Math.min(1, Math.max(0, (now - startTs) / duration));
              const ease = easeWave(t);
              const rOuter = ease * maxR;
              const rInner = Math.max(0, rOuter - ringW);
              const fade = 1 - Math.pow(t, 2.4);

              ctx.clearRect(0, 0, w, h);
              ctx.globalAlpha = 0.52 * fade;

              const cMin = Math.max(0, Math.floor((ox - rOuter - cell) / cell));
              const cMax = Math.min(Math.ceil(w / cell), Math.ceil((ox + rOuter + cell) / cell));
              const rMin = Math.max(0, Math.floor((oy - rOuter - cell) / cell));
              const rMax = Math.min(Math.ceil(h / cell), Math.ceil((oy + rOuter + cell) / cell));

              for (let r = rMin; r <= rMax; r += 1) {
                const cy = r * cell + cell * 0.5;
                const dy = cy - oy;
                for (let c = cMin; c <= cMax; c += 1) {
                  const cx = c * cell + cell * 0.5;
                  const d = Math.hypot(cx - ox, dy);
                  if (d < rInner || d > rOuter) continue;
                  const u = 1 - Math.abs((d - (rInner + ringW * 0.5)) / (ringW * 0.5));
                  const b = BAYER4[((r & 3) << 2) | (c & 3)] / 16;
                  const s = Math.max(0, Math.min(1, (u * 1.25 - b * 0.5) / 0.75));
                  if (s <= 0.08) continue;
                  const sIdx = Math.min(steps - 1, Math.floor(s * steps));
                  const aIdx = cellHash(c + 7, r + 13) % accents.length;
                  ctx.drawImage(atlas, sIdx * tile, aIdx * tile, tile, tile, cx - halfTile, cy - halfTile, tile, tile);
                }
              }
              ctx.globalAlpha = 1;

              if (t >= 1) {
                cancel();
                return;
              }
              rafId = requestAnimationFrame(tick);
            };
            rafId = requestAnimationFrame(tick);
          };

          return { mount, start, cancel };
        }

        function runSingleRingFallback(ox, oy, next) {
          applyThemeAttr(next);
          const maxR = Math.ceil(Math.hypot(Math.max(ox, window.innerWidth - ox), Math.max(oy, window.innerHeight - oy)) + 40);
          const frontier = createDotFrontierWave(ox, oy, next, maxR, 1650);
          const finish = () => {
            frontier.cancel();
            if (activeFallback && activeFallback.cancel === finish) {
              activeFallback = null;
              activeTarget = null;
            }
          };
          activeFallback = { cancel: finish };
          activeTarget = next;
          frontier.mount();
          frontier.start();
        }

        function runSingleDotThemeWave(ox, oy, next) {
          if (activeFallback) activeFallback.cancel();
          if (typeof document.startViewTransition === "function" && waveDyn) {
            if (activeVt) {
              try { activeVt.skipTransition(); } catch {}
              activeVt = null;
            }
            const maxR = Math.ceil(
              Math.hypot(Math.max(ox, window.innerWidth - ox), Math.max(oy, window.innerHeight - oy)) + 40,
            );
            waveDyn.textContent =
              ":root.is-theme-waving::view-transition-new(root){--vt-x:" +
              Math.round(ox) + "px;--vt-y:" + Math.round(oy) +
              "px;--vt-max:" + maxR + "px;}";
            document.documentElement.classList.add("is-theme-waving");
            activeTarget = next;
            const frontier = createDotFrontierWave(ox, oy, next, maxR, 1850);
            let vt = null;
            try {
              vt = document.startViewTransition(() => {
                applyThemeAttr(next);
                frontier.mount();
              });
            } catch {
              frontier.cancel();
              document.documentElement.classList.remove("is-theme-waving");
              waveDyn.textContent = "";
              activeTarget = null;
              applyThemeAttr(next);
              return;
            }
            activeVt = vt;
            if (vt.ready && typeof vt.ready.then === "function") {
              vt.ready.then(() => {
                if (activeVt === vt) frontier.start();
              }).catch(() => {});
            } else {
              frontier.start();
            }
            vt.finished.finally(() => {
              frontier.cancel();
              if (activeVt === vt) {
                document.documentElement.classList.remove("is-theme-waving");
                waveDyn.textContent = "";
                activeVt = null;
                activeTarget = null;
              }
            });
            return;
          }
          runSingleRingFallback(ox, oy, next);
        }

        for (const btn of btns) {
          let popTimer = null;
          btn.addEventListener("click", () => {
            const prefersDark =
              typeof window.matchMedia === "function" &&
              window.matchMedia("(prefers-color-scheme: dark)").matches;
            const stored = document.documentElement.dataset.theme;
            const current = activeTarget
              ? activeTarget
              : stored === "light" || stored === "dark"
                ? stored
                : prefersDark
                  ? "dark"
                  : "light";
            const next = current === "dark" ? "light" : "dark";
            persistThemeCookie(next);

            btn.classList.remove("is-toggling");
            void btn.offsetWidth;
            btn.classList.add("is-toggling");
            if (popTimer !== null) clearTimeout(popTimer);
            popTimer = setTimeout(() => {
              btn.classList.remove("is-toggling");
              popTimer = null;
            }, 440);

            const reducedMotion =
              typeof window.matchMedia === "function" &&
              window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            if (reducedMotion || typeof requestAnimationFrame !== "function") {
              if (activeFallback) activeFallback.cancel();
              if (activeVt) {
                try { activeVt.skipTransition(); } catch {}
                activeVt = null;
              }
              activeTarget = null;
              applyThemeAttr(next);
              return;
            }

            const rect = btn.getBoundingClientRect();
            const hasRect = rect.width > 0 || rect.height > 0;
            const ox = hasRect ? rect.left + rect.width / 2 : window.innerWidth - 48;
            const oy = hasRect ? rect.top + rect.height / 2 : 32;
            runSingleDotThemeWave(ox, oy, next);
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
      --bg: #ffffff;
      --card: #ffffff;
      --surface: #f5f5f5;
      --surface-hover: #eaeaea;
      --well: #f5f5f5;
      --selected: #ffffff;
      --header-bg: rgba(255, 255, 255, 0.88);
      --thead-bg: rgba(255, 255, 255, 0.94);
      --row-hover: #f5f5f5;
      --overlay: rgba(10, 10, 10, 0.2);
      --border-light: #dedede;
      --border-medium: #c4c4c4;
      --text-extra-high: #000000;
      --brand-ink: #1d1d1d;
      --brand-ink-hover: #333333;
      --primary: #1d1d1d;
      --primary-hover: #333333;
      --on-primary: #ffffff;
      --accent: #1d1d1d;
      --accent-soft: #eaeaea;
      --text-high: #313131;
      --text-medium: #626262;
      --text-low: #626262;
      --text-extra-low: #767676;
      --price-ink: #000000;
      --muted-head: #626262;
      --pos: #0b7a4d;
      --pos-bright: #019e64;
      --pos-bg: rgba(22, 199, 132, 0.12);
      --pos-badge: rgba(22, 199, 132, 0.16);
      --neg: #c62831;
      --neg-bright: #c62831;
      --neg-bg: rgba(234, 57, 67, 0.12);
      --neg-badge: rgba(234, 57, 67, 0.16);
      --safe: #0f6e66;
      --safe-bg: #eaf5f3;
      --warn: #8a4b00;
      --warn-bg: #fdf3e1;
      --warn-border: #deb866;
      --warn-badge: #fdf3e1;
      --bookmark: #f59e0b;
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
      --chart-down: #c62831;
      --chart-axis: #8d8d8d;
      --chart-cursor: #bdbdbb;
      --chart-grid: #dedede;
      --gauge-track: #eaeaea;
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
        --overlay: rgba(0, 0, 0, 0.3);
        --border-light: #2a2a2a;
        --border-medium: #3f3f3f;
        --text-extra-high: #f1f1f1;
        --brand-ink: #f1f1f1;
        --brand-ink-hover: #d9d9d9;
        --primary: #f1f1f1;
        --primary-hover: #d9d9d9;
        --on-primary: #0f0f0f;
        --accent: #f1f1f1;
        --accent-soft: rgba(255, 255, 255, 0.1);
        --text-high: #d4d4d4;
        --text-medium: #aaaaaa;
        --text-low: #aaaaaa;
        --text-extra-low: #969696;
        --price-ink: #f1f1f1;
        --muted-head: #aaaaaa;
        --pos: #16c784;
        --pos-bright: #16c784;
        --pos-bg: rgba(22, 199, 132, 0.16);
        --pos-badge: rgba(22, 199, 132, 0.18);
        --neg: #f25c64;
        --neg-bright: #f25c64;
        --neg-bg: rgba(234, 57, 67, 0.16);
        --neg-badge: rgba(234, 57, 67, 0.18);
        --safe: #55c2b5;
        --safe-bg: rgba(85, 194, 181, 0.12);
        --warn: #f0b45a;
        --warn-bg: rgba(240, 180, 90, 0.12);
        --warn-border: rgba(240, 180, 90, 0.45);
        --warn-badge: rgba(240, 180, 90, 0.16);
        --bookmark: #f59e0b;
        --chart-up: #16c784;
        --chart-down: #f25c64;
        --chart-axis: #717171;
        --chart-cursor: #4a4a4a;
        --chart-grid: #2a2a2a;
        --gauge-track: #272727;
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
      --overlay: rgba(0, 0, 0, 0.3);
      --border-light: #2a2a2a;
      --border-medium: #3f3f3f;
      --text-extra-high: #f1f1f1;
      --brand-ink: #f1f1f1;
      --brand-ink-hover: #d9d9d9;
      --primary: #f1f1f1;
      --primary-hover: #d9d9d9;
      --on-primary: #0f0f0f;
      --accent: #f1f1f1;
      --accent-soft: rgba(255, 255, 255, 0.1);
      --text-high: #d4d4d4;
      --text-medium: #aaaaaa;
      --text-low: #aaaaaa;
      --text-extra-low: #969696;
      --price-ink: #f1f1f1;
      --muted-head: #aaaaaa;
      --pos: #16c784;
      --pos-bright: #16c784;
      --pos-bg: rgba(22, 199, 132, 0.16);
      --pos-badge: rgba(22, 199, 132, 0.18);
      --neg: #f25c64;
      --neg-bright: #f25c64;
      --neg-bg: rgba(234, 57, 67, 0.16);
      --neg-badge: rgba(234, 57, 67, 0.18);
      --safe: #55c2b5;
      --safe-bg: rgba(85, 194, 181, 0.12);
      --warn: #f0b45a;
      --warn-bg: rgba(240, 180, 90, 0.12);
      --warn-border: rgba(240, 180, 90, 0.45);
      --warn-badge: rgba(240, 180, 90, 0.16);
      --bookmark: #f59e0b;
      --chart-up: #16c784;
      --chart-down: #f25c64;
      --chart-axis: #717171;
      --chart-cursor: #4a4a4a;
      --chart-grid: #2a2a2a;
      --gauge-track: #272727;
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
    html { overflow-x: clip; scroll-behavior: smooth; }
    @media (prefers-reduced-motion: reduce) {
      html { scroll-behavior: auto; }
    }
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

    .header-search-wrap {
      position: relative;
      width: 100%;
      max-width: 380px;
      min-width: 0;
    }

    .header-search-pill {
      display: flex;
      align-items: center;
      gap: 9px;
      width: 100%;
      height: 40px;
      padding: 0 10px 0 14px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--surface);
      color: var(--text-low);
      cursor: text;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
    }

    .header-search-pill:hover,
    .header-search-pill:focus-within,
    .header-search-wrap.is-open .header-search-pill {
      background: var(--card);
      border-color: var(--border-medium);
      color: var(--text-extra-high);
    }

    :root[data-theme="dark"] .header-search-pill {
      background: color-mix(in srgb, var(--bg) 55%, var(--surface));
    }

    :root[data-theme="dark"] .header-search-pill:hover,
    :root[data-theme="dark"] .header-search-pill:focus-within,
    :root[data-theme="dark"] .header-search-wrap.is-open .header-search-pill {
      background: var(--card);
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) .header-search-pill {
        background: color-mix(in srgb, var(--bg) 55%, var(--surface));
      }
      :root:not([data-theme="light"]) .header-search-pill:hover,
      :root:not([data-theme="light"]) .header-search-pill:focus-within,
      :root:not([data-theme="light"]) .header-search-wrap.is-open .header-search-pill {
        background: var(--card);
      }
    }

    .header-search-input {
      flex: 1 1 auto;
      min-width: 0;
      height: 100%;
      padding: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--text-extra-high);
      font-family: inherit;
      font-size: 14px;
      font-weight: 500;
    }

    .header-search-input::placeholder {
      color: var(--text-extra-low);
      opacity: 1;
    }

    .header-search-input::-webkit-search-decoration,
    .header-search-input::-webkit-search-cancel-button {
      -webkit-appearance: none;
      appearance: none;
    }

    .header-search-clear {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      padding: 0;
      border: 0;
      border-radius: 9999px;
      background: var(--surface-hover);
      color: var(--text-low);
      cursor: pointer;
    }

    .header-search-clear:hover {
      color: var(--text-extra-high);
    }

    .header-search-clear[hidden],
    .kbd-group[hidden] {
      display: none;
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

    @keyframes themeIconPop {
      0% { transform: scale(0.76) rotate(-40deg); opacity: 0.4; }
      65% { transform: scale(1.1) rotate(8deg); opacity: 1; }
      100% { transform: scale(1) rotate(0deg); opacity: 1; }
    }

    .theme-toggle-btn.is-toggling svg {
      animation: themeIconPop 420ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .theme-dot-canvas {
      position: fixed;
      inset: 0;
      width: 100vw;
      height: 100vh;
      pointer-events: none;
      z-index: 9999;
    }

    ::view-transition-old(root),
    ::view-transition-new(root) {
      animation: none;
      mix-blend-mode: normal;
    }

    ::view-transition-old(root) { z-index: 1; }
    ::view-transition-new(root) { z-index: 2; }

    @keyframes vtDotWave {
      from { clip-path: circle(0px at var(--vt-x, 95%) var(--vt-y, 32px)); }
      to { clip-path: circle(var(--vt-max, 2200px) at var(--vt-x, 95%) var(--vt-y, 32px)); }
    }

    :root.is-theme-waving::view-transition-new(root) {
      animation: vtDotWave 1850ms cubic-bezier(0.35, 0.65, 0.25, 1) forwards;
    }

    :root.is-theme-waving .hero-globe-svg,
    :root.is-theme-waving .hero-globe-svg *,
    :root.is-theme-waving .live-dot-ring,
    :root.is-theme-waving .live-dot-halo,
    :root.is-theme-waving .live-dot-core {
      animation-play-state: paused !important;
    }

    @media (prefers-reduced-motion: reduce) {
      .theme-toggle-btn.is-toggling svg {
        animation: none;
      }
      :root.is-theme-waving::view-transition-new(root) {
        animation: none;
        clip-path: none;
      }
    }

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
      max-width: 1400px;
      margin: 0 auto;
      padding: 0 24px 64px;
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

    /* UPB-style GlobalSearch Dropdown & Compact Modal */
    @keyframes sp-pop-in {
      from {
        opacity: 0;
        transform: translateX(-50%) translateY(-6px) scale(0.99);
      }
      to {
        opacity: 1;
        transform: translateX(-50%) translateY(0) scale(1);
      }
    }

    .sp-pop {
      position: fixed;
      top: 76px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 120;
      width: min(960px, calc(100vw - 32px));
      height: min(640px, calc(100dvh - 92px));
      max-height: calc(100dvh - 92px);
      display: flex;
      flex-direction: column;
      border: 1px solid var(--border-medium);
      border-radius: 16px;
      background: var(--card);
      color: var(--text-extra-high);
      box-shadow: var(--shadow-3);
      overflow: hidden;
      animation: sp-pop-in 160ms cubic-bezier(0.16, 1, 0.3, 1);
    }

    .sp-pop[hidden] { display: none; }
    .sp-pop.is-results { height: auto; }

    .sp-mobile-head {
      display: none;
      align-items: center;
      gap: 10px;
      flex: none;
      width: 100%;
    }

    .sp-mobile-pill {
      flex: 1 1 auto;
      height: 44px;
    }

    .sp-mobile-cancel {
      flex: none;
      height: 40px;
      padding: 0 10px;
      border: 0;
      border-radius: 9999px;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
    }

    .sp-mobile-cancel:hover { color: var(--text-extra-high); }

    .sp-shell {
      flex: 1 1 auto;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .sp-browse {
      flex: 1 1 auto;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .sp-browse[hidden],
    .sp-results[hidden],
    .sp-show-all[hidden],
    .sp-clear-link[hidden] {
      display: none;
    }

    .sp-browse-split {
      flex: 1 1 auto;
      min-height: 0;
      display: grid;
      grid-template-columns: 188px minmax(0, 1fr);
      overflow: hidden;
    }

    .sp-cat-rail {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-height: 0;
      padding: 16px 12px;
      border-right: 1px solid var(--border-light);
      background: var(--surface);
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: none;
    }

    .sp-cat-rail-title {
      padding: 0 10px 4px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-low);
    }

    .sp-cat-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .sp-cat-item {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 9px 12px;
      border: 0;
      border-radius: 9999px;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 14px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease, box-shadow 120ms ease;
    }

    .sp-cat-item:hover {
      background: color-mix(in srgb, var(--selected) 55%, transparent);
      color: var(--text-extra-high);
    }

    .sp-cat-item.is-on,
    .sp-cat-item.is-on:hover {
      background: var(--selected);
      color: var(--text-extra-high);
      font-weight: 600;
      box-shadow: var(--shadow-1);
    }

    .sp-cat-ico {
      flex: none;
      display: block;
    }

    .sp-cat-label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .sp-browse-main {
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
      background: var(--bg);
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: none;
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding: 16px;
    }

    .sp-sec {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }

    .sp-sec[hidden] { display: none; }

    .sp-sec-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }

    .sp-feed-tabs {
      display: flex;
      align-items: center;
      flex: 1 1 auto;
      min-width: 0;
      gap: 4px;
      overflow-x: auto;
      overflow-y: hidden;
      scrollbar-width: none;
    }

    .sp-feed-tab {
      flex: none;
      white-space: nowrap;
      padding: 6px 12px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .sp-feed-tab:hover { color: var(--text-extra-high); }

    .sp-feed-tab.is-on {
      background: var(--surface-hover);
      color: var(--text-extra-high);
    }

    .sp-arrows {
      display: flex;
      flex: none;
      gap: 4px;
    }

    .sp-arrow {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: 9999px;
      background: transparent;
      color: var(--text-low);
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .sp-arrow:hover {
      background: var(--surface);
      color: var(--text-extra-high);
    }

    .sp-cards {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(244px, 1fr);
      gap: 10px;
      overflow-x: auto;
      scroll-snap-type: x mandatory;
      scrollbar-width: none;
    }

    .sp-card-slot {
      display: flex;
      min-width: 0;
      scroll-snap-align: start;
    }

    .sp-card {
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      min-width: 0;
      border: 1px solid var(--border-light);
      border-radius: 10px;
      background: var(--bg);
      color: var(--text-extra-high);
      text-decoration: none;
      overflow: hidden;
      transition: border-color 160ms ease, box-shadow 160ms ease;
    }

    .sp-card:hover {
      border-color: var(--border-medium);
      box-shadow: var(--shadow-2);
    }

    .sp-card-head {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 14px 14px 0;
      min-width: 0;
    }

    .sp-tok-36 {
      width: 36px;
      height: 36px;
      flex: 0 0 36px;
    }

    .sp-tok-32 {
      width: 32px;
      height: 32px;
      flex: 0 0 32px;
    }

    .sp-card-id {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-width: 0;
    }

    .sp-card-sym {
      font-size: 14.5px;
      font-weight: 600;
      line-height: 1.25;
      color: var(--text-extra-high);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .sp-card-name {
      font-size: 12.5px;
      line-height: 1.25;
      color: var(--text-low);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .sp-card-price-row {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 4px 8px;
      margin-top: 12px;
      padding: 0 14px;
    }

    .sp-card-price {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--price-ink);
    }

    .sp-card-change {
      font-size: 12.5px;
      font-weight: 500;
    }

    .sp-card-spark-slot {
      display: block;
      width: 100%;
      height: 68px;
      margin-top: 8px;
    }

    .sp-card-spark {
      display: block;
      width: 100%;
      height: 68px;
    }

    .sp-card-spark-empty {
      display: block;
      width: 100%;
      height: 68px;
      background-image: radial-gradient(circle, var(--chart-grid) 1.2px, transparent 1.5px);
      background-size: 7px 68px;
      background-repeat: repeat-x;
      background-position: center;
      opacity: 0.5;
    }

    .sp-mkt-sec {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }

    .sp-scope-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .sp-scope-pills {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .sp-scope-pill {
      padding: 5px 14px;
      border: 0;
      border-radius: 9999px;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .sp-scope-pill:hover { color: var(--text-extra-high); }

    .sp-scope-pill.is-on {
      background: var(--surface-hover);
      color: var(--text-extra-high);
      font-weight: 600;
    }

    .sp-clear-link {
      padding: 2px 8px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
    }

    .sp-clear-link:hover { color: var(--text-extra-high); }

    .sp-mkt-head {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 96px 88px 96px 32px;
      align-items: center;
      gap: 12px;
      padding: 0 8px 6px;
      border-bottom: 1px solid var(--border-light);
      font-size: 12px;
      color: var(--text-low);
    }

    .sp-mkt-col-market { font-weight: 500; }

    .sp-mkt-sort-btn {
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
      gap: 4px;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: color 120ms ease;
    }

    .sp-mkt-sort-btn:hover { color: var(--text-extra-high); }
    .sp-mkt-sort-btn.is-on { color: var(--text-extra-high); font-weight: 600; }

    .sp-mkt-col-star { width: 32px; }

    .sp-mkt-groups {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .sp-mkt-group {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .sp-mkt-group-title {
      margin: 0;
      padding: 0 8px 2px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-low);
    }

    .sp-mkt-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .sp-mkt-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 32px;
      align-items: center;
      gap: 12px;
      padding: 0 8px;
      border-radius: 10px;
      transition: background-color 120ms ease;
    }

    .sp-mkt-row:hover { background: var(--surface); }

    .sp-mkt-row-link {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 96px 88px 96px;
      align-items: center;
      gap: 12px;
      min-width: 0;
      padding: 9px 0;
      color: var(--text-extra-high);
      text-decoration: none;
    }

    .sp-mkt-identity {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }

    .sp-mkt-name-col {
      display: flex;
      flex-direction: column;
      min-width: 0;
      gap: 1px;
    }

    .sp-mkt-sym-line {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .sp-mkt-sym {
      font-size: 14px;
      font-weight: 600;
      color: var(--text-extra-high);
      white-space: nowrap;
    }

    .sp-cat-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 5px;
      background: var(--surface-hover);
      color: var(--text-low);
      font-size: 11px;
      font-weight: 500;
      line-height: 1.45;
      white-space: nowrap;
      flex: none;
    }

    .sp-mkt-name {
      font-size: 12px;
      color: var(--text-low);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .sp-mkt-price,
    .sp-mkt-change,
    .sp-mkt-vol {
      text-align: right;
      font-size: 13.5px;
      font-weight: 500;
      white-space: nowrap;
    }

    .sp-mkt-price,
    .sp-mkt-vol { color: var(--price-ink); }

    .sp-mkt-star-cell {
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .sp-star-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      padding: 0;
      border: 0;
      border-radius: 9999px;
      background: transparent;
      color: var(--text-extra-low);
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .sp-star-btn:hover {
      background: var(--surface-hover);
      color: var(--text-extra-high);
    }

    .sp-star-btn.is-saved {
      color: #f59e0b;
    }

    .sp-results {
      flex: 1 1 auto;
      min-height: 0;
      display: flex;
      flex-direction: column;
      background: var(--bg);
      overflow: hidden;
    }

    .sp-results-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 12px 14px;
      scrollbar-width: none;
    }

    .sp-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .sp-res-sec {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .sp-res-title {
      margin: 0;
      padding: 2px 8px 6px;
      font-size: 12px;
      font-weight: 500;
      color: var(--text-low);
    }

    .sp-opt {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 48px;
      padding: 8px 10px;
      border-radius: 10px;
      color: var(--text-extra-high);
      text-decoration: none;
      cursor: pointer;
      transition: background-color 80ms ease;
    }

    .sp-opt:hover,
    .sp-opt.is-selected {
      background: var(--surface);
    }

    .sp-opt-cat-ico {
      width: 32px;
      height: 32px;
      flex: 0 0 32px;
      border-radius: 9999px;
      background: var(--surface-hover);
      color: var(--text-medium);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .sp-opt-id {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }

    .sp-opt-name-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .sp-opt-sym {
      font-size: 14px;
      font-weight: 600;
      color: var(--text-extra-high);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .sp-opt-sub {
      font-size: 12px;
      color: var(--text-low);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .sp-opt-px {
      flex: none;
      text-align: right;
    }

    .sp-opt-price {
      font-size: 13.5px;
      font-weight: 500;
      color: var(--price-ink);
    }

    .sp-opt-change {
      font-size: 12px;
      font-weight: 500;
    }

    .sp-show-all {
      flex: none;
      width: 100%;
      padding: 10px 16px;
      border: 0;
      border-top: 1px solid var(--border-light);
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
    }

    .sp-show-all:hover { color: var(--text-extra-high); }

    .sp-empty {
      margin: 0;
      padding: 24px 12px;
      text-align: center;
      color: var(--text-low);
      font-size: 13.5px;
    }

    .sp-keys {
      flex: none;
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 10px 16px;
      border-top: 1px solid var(--border-light);
      background: var(--surface);
      color: var(--text-low);
      font-size: 12px;
    }

    .sp-key-hint {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .sp-keys-end {
      margin-left: auto;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .sp-key-kbd {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      height: 20px;
      padding: 0 5px;
      border-radius: 5px;
      background: var(--border-light);
      color: var(--text-extra-high);
      font-family: var(--font-sans);
      font-size: 11px;
      font-weight: 500;
      line-height: 1;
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
      max-width: 1400px;
      margin: 0 auto;
      padding: 24px 24px 32px;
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

    .footer-attr {
      flex-basis: 100%;
      font-size: 12px;
      color: var(--text-low);
    }

    .footer-attr a {
      color: var(--text-medium);
      text-decoration: underline;
      text-underline-offset: 2px;
      text-decoration-color: var(--border-medium);
      transition: color 120ms ease, text-decoration-color 120ms ease;
    }

    .footer-attr a:hover {
      color: var(--text-extra-high);
      text-decoration-color: var(--text-extra-high);
    }

    @media (hover: none), (max-width: 760px) {
      .kbd-group,
      .sp-keys {
        display: none;
      }
    }

    @media (max-width: 1080px), (hover: none) and (pointer: coarse) and (max-width: 1366px) {
      .header-inner {
        grid-template-columns: 1fr auto;
      }
      .header-center { display: none; }
      .mobile-search-btn { display: inline-flex; }
      .sp-pop {
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        transform: none;
        width: 100%;
        height: 100dvh;
        max-height: 100dvh;
        border: 0;
        border-radius: 0;
        background: var(--bg);
        box-shadow: none;
        padding: 16px 20px 20px;
        align-items: center;
        animation: none;
      }
      .sp-pop.is-results { height: 100dvh; }
      .sp-mobile-head {
        display: flex;
        max-width: 760px;
      }
      .sp-shell {
        width: 100%;
        max-width: 760px;
        margin-top: 12px;
      }
      .sp-browse-split {
        grid-template-columns: 1fr;
        grid-template-rows: auto minmax(0, 1fr);
      }
      .sp-cat-rail {
        flex-direction: row;
        align-items: center;
        padding: 0 0 10px;
        border-right: 0;
        border-bottom: 1px solid var(--border-light);
        background: transparent;
        overflow-x: auto;
        overflow-y: hidden;
      }
      .sp-cat-rail-title { display: none; }
      .sp-cat-list {
        flex-direction: row;
        gap: 6px;
      }
      .sp-cat-item {
        width: auto;
        flex: none;
        padding: 6px 12px;
        font-size: 13px;
      }
      .sp-browse-main { padding: 12px 0; }
      .sp-cards { grid-auto-columns: minmax(228px, 1fr); }
      .sp-results-body { padding: 6px 0 12px; }
    }

    @media (max-width: 760px) {
      .sp-pop { padding: 14px 16px 20px; }
      .sp-mkt-head {
        grid-template-columns: minmax(0, 1fr) 82px 72px 30px;
        gap: 8px;
        padding: 0 4px 6px;
      }
      .sp-mkt-col-vol,
      .sp-mkt-vol { display: none; }
      .sp-mkt-row {
        grid-template-columns: minmax(0, 1fr) 30px;
        gap: 8px;
        padding: 0 4px;
      }
      .sp-mkt-row-link {
        grid-template-columns: minmax(0, 1fr) 82px 72px;
        gap: 8px;
      }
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
    }
`;
