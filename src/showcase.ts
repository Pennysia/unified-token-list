import { isCommodityAsset } from "./filtration.js";
import {
  isSafeHttpsUrl,
  type PennysiaPrivateRegistryPayload,
  type RegistryToken,
  resolveUpbAppUrl,
  SOL_NATIVE_MINT,
} from "./types.js";
import {
  BRAND_ICON_SVGS,
  buildBrandLogoIndex,
  buildStrictCsp,
  COMMAND_PALETTE_CLIENT_JS,
  computeDuplicateSymbolSet,
  escapeHtml,
  formatChangePct,
  formatCompactNumber,
  formatCompactUsd,
  formatPriceUsd,
  formatSourceLabel,
  PENNYSIA_BRAND_HEAD_LINKS,
  renderBrandLogoHtml,
  renderCommandPaletteHtml,
  renderHtmlTagOpen,
  renderMiniSparklineSvg,
  renderSeoHeadMeta,
  renderSiteFooterHtml,
  renderStickyHeaderHtml,
  safeJsonForScript,
  SHARED_THEME_CSS,
  sliceSparkline24h,
  THEME_TOGGLE_CLIENT_JS,
  type ThemePreference,
} from "./ui-shared.js";

const PAGE_SIZE = 50;
const SSR_SPARKLINE_ROWS = 12;

export interface ShowcaseRenderInput {
  tokens: readonly RegistryToken[];
  sourcesActive?: readonly string[];
  updatedAt: number;
  nonce: string;
  tickToken?: string;
  upbAppUrl?: string;
  siteOrigin?: string;
  snapshot?: PennysiaPrivateRegistryPayload;
  theme?: ThemePreference | null;
}

export { escapeHtml };

export function buildShowcaseCsp(nonce: string): string {
  return buildStrictCsp(nonce, { connectSrc: "'self'" });
}

interface DirectoryTabSpec {
  id: string;
  label: string;
}

const DIRECTORY_TABS: readonly DirectoryTabSpec[] = [
  { id: "all", label: "All" },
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
  { id: "trending", label: "Trending" },
];

interface CompactClientToken {
  m: string; // mint
  s: string; // symbol
  n: string; // name
  st: string; // status
  l: string[]; // lists
  lg: string | null; // logoUrl
  a: string; // advisory
  pr: number | null; // priceUsd
  c24: number | null; // change24hPct
  mc: number | null; // marketCapUsd
  lq: number | null; // liquidityUsd
  v24: number | null; // volume24hUsd
  hd: number | null; // holders
  sp: readonly number[] | null; // compact real 24h sparkline points (null if unavailable)
  dup?: 1; // 1 when another active token shares this uppercase symbol
  lp?: 1; // 1 when token originated from a verified Solana launchpad
  is?: string; // structured issuer/provider id
  isn?: string; // structured issuer/provider display name
  src?: string[]; // active registry source ids
  sm?: "mr"; // "mr" when permissioned mint/redeem RWA without AMM liquidity pool
  th?: "wd"; // "wd" when equity/commodity follows Mon-Fri market hours
  cm?: 1; // 1 when token is a physical metal or commodity ETF/equity
}

const SOURCE_FILTER_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "all", label: "All Sources" },
  { id: "pennysia", label: "Pennysia Curated" },
  { id: "tokens.xyz", label: "tokens.xyz" },
  { id: "jupiter", label: "Jupiter" },
  { id: "coingecko", label: "CoinGecko" },
  { id: "orca", label: "Orca" },
  { id: "raydium", label: "Raydium" },
  { id: "launchpads", label: "Launchpads" },
];

function compactSig(value: number | null, sig: number): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Number(value.toPrecision(sig));
}

function compactInt(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value);
}

function compactFixed(value: number | null, digits: number): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Number(value.toFixed(digits));
}

function toCompactClientToken(
  token: RegistryToken,
  dupSymbols?: ReadonlySet<string>,
): CompactClientToken {
  const rawSpark24 = sliceSparkline24h(token.market.sparkline7d);
  const spark24 = rawSpark24
    ? rawSpark24.map((v) => (Number.isFinite(v) ? Number(v.toPrecision(4)) : v))
    : null;
  const isDup = dupSymbols?.has(token.symbol.trim().toUpperCase()) ?? false;
  const isLaunchpad =
    (token.launchpad !== null && token.launchpad !== "dex-native") ||
    token.origin?.category === "launchpad-graduated";
  const isMintRedeem =
    token.settlementMode === "mint-redeem" &&
    (token.market.liquidityUsd === null || token.market.liquidityUsd === 0);
  const cleanSources = token.sources.filter((s) => s !== "kv-override");
  const isCommodity = isCommodityAsset({
    symbol: token.symbol,
    name: token.name,
    lists: token.lists,
  });
  return {
    m: token.mint,
    s: token.symbol,
    n: token.name,
    st: token.status,
    l: token.lists,
    lg: token.logoUrl && isSafeHttpsUrl(token.logoUrl) ? token.logoUrl : null,
    a: token.advisory,
    pr: compactSig(token.market.priceUsd, 6),
    c24: compactFixed(token.market.change24hPct, 2),
    mc: compactInt(token.market.marketCapUsd),
    lq: compactInt(token.market.liquidityUsd),
    v24: compactInt(token.market.volume24hUsd),
    hd: compactInt(token.market.holders),
    sp: spark24,
    ...(isDup ? { dup: 1 as const } : {}),
    ...(isLaunchpad ? { lp: 1 as const } : {}),
    ...(token.issuer ? { is: token.issuer.id, isn: token.issuer.name } : {}),
    ...(cleanSources.length > 0 ? { src: cleanSources } : {}),
    ...(isMintRedeem ? { sm: "mr" as const } : {}),
    ...(token.tradingHours === "weekdays" ? { th: "wd" as const } : {}),
    ...(isCommodity ? { cm: 1 as const } : {}),
  };
}

export function buildCompactDirectoryTokens(
  tokens: readonly RegistryToken[],
): CompactClientToken[] {
  const dupSymbols = computeDuplicateSymbolSet(tokens);
  return tokens.map((t) => toCompactClientToken(t, dupSymbols));
}

function buildLogoMarkup(
  token: RegistryToken,
  size: "sm" | "md" = "sm",
): string {
  const monogram = escapeHtml(token.symbol.slice(0, 2).toUpperCase());
  const px = size === "md" ? 40 : 32;
  const cls = size === "md" ? "tok-avatar tok-avatar-md" : "tok-avatar";
  if (token.logoUrl && isSafeHttpsUrl(token.logoUrl)) {
    const safeSrc = escapeHtml(token.logoUrl);
    const safeAlt = escapeHtml(`${token.symbol} icon`);
    const loadMode = size === "md" ? "eager" : "lazy";
    return `<span class="${cls}" data-avatar><img class="tok-img" src="${safeSrc}" alt="${safeAlt}" width="${px}" height="${px}" loading="${loadMode}" decoding="async" referrerpolicy="no-referrer" /><span class="tok-mono" hidden>${monogram}</span></span>`;
  }
  return `<span class="${cls}"><span class="tok-mono">${monogram}</span></span>`;
}

const FLAME_ICON_SVG = `<svg class="tc-ico" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.5 2.2c.7 3.4 3.4 5.5 5 7.7 1.2 1.7 2 3.6 2 5.5a7.5 7.5 0 0 1-15 0c0-2.6 1.2-4.8 2.8-6.4.1 1.9.8 3.2 2.1 3.8-.5-3.9.9-7.5 3.1-10.6Z"/></svg>`;
const LIQUIDITY_ICON_SVG = `<svg class="tc-ico" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.4c-3.9 5.1-7 8.7-7 12.1a7 7 0 0 0 14 0c0-3.4-3.1-7-7-12.1Zm-1.4 15.1a3.6 3.6 0 0 1-2.6-3.3c0-.5.4-.8.8-.8s.8.3.8.8a2 2 0 0 0 1.5 1.8c.4.1.7.5.6 1-.1.4-.5.6-1.1.5Z"/></svg>`;
const HOLDERS_ICON_SVG = `<svg class="tc-ico" width="14" height="13" viewBox="0 0 26 24" aria-hidden="true"><circle cx="17.5" cy="8" r="3.4" fill="currentColor" opacity="0.6"/><path d="M11.6 20.5a6 6 0 0 1 12 0z" fill="currentColor" opacity="0.6"/><circle cx="9.5" cy="7.5" r="4" fill="currentColor"/><path d="M2 21a7.5 7.5 0 0 1 15 0z" fill="currentColor"/></svg>`;
const SORT_TRIANGLES_SVG = `<svg class="sort-triangles" width="8" height="12" viewBox="0 0 8 12" aria-hidden="true"><path class="sort-tri sort-tri-up" d="M4 1L7.2 4.6H0.8L4 1Z"/><path class="sort-tri sort-tri-down" d="M4 11L0.8 7.4H7.2L4 11Z"/></svg>`;
const INFO_ICON_SVG = `<svg class="hero-info-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.35"/><path d="M8 7.2v3.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="8" cy="4.9" r="0.85" fill="currentColor"/></svg>`;

/**
 * Generates a mathematically projected 3D Pennysia LED dot-matrix upper-hemisphere
 * SVG globe (zero wireframe lines — pure depth-graded dot-matrix matching DotSpark)
 * with twinkling jewel-toned constellations and an atmospheric glowing rim.
 * Computed once at module load; pure SVG attributes + CSS keyframes (100% CSP safe).
 */
function buildHeroHalfGlobeSvg(): string {
  const cx = 480;
  const cy = 468;
  const R = 440;
  const tilt = (15 * Math.PI) / 180;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const r1 = (n: number) => Math.round(n * 10) / 10;

  const project = (latDeg: number, lonDeg: number) => {
    const lat = (latDeg * Math.PI) / 180;
    const lon = (lonDeg * Math.PI) / 180;
    const x0 = Math.cos(lat) * Math.sin(lon);
    const y0 = Math.sin(lat);
    const z0 = Math.cos(lat) * Math.cos(lon);
    const y1 = y0 * cosT - z0 * sinT;
    const z1 = y0 * sinT + z0 * cosT;
    return {
      x: cx + R * x0,
      y: cy - R * y1,
      z: z1,
    };
  };

  // Organic multi-harmonic spherical land density (creates luminous continent clusters)
  const landDensity = (latDeg: number, lonDeg: number): number => {
    const la = (latDeg * Math.PI) / 180;
    const lo = (lonDeg * Math.PI) / 180;
    const w1 = Math.sin(lo * 2.4 + 0.6) * Math.cos(la * 2.1 - 0.3);
    const w2 = Math.cos(lo * 4.2 - la * 1.8) * 0.55;
    const w3 = Math.sin(lo * 1.3 + la * 3.1) * 0.35;
    return (w1 + w2 + w3 + 1.9) / 3.8; // ~0..1
  };

  // 1. Dense spherical Fibonacci / latitude-ring LED dot-matrix (5 depth/density tiers)
  const layersA = ["", "", "", "", ""];
  const layersB = ["", "", "", "", ""];
  let ledViolet = "";
  let ledBlue = "";
  let ledGreen = "";

  // Even angular spacing along parallels for a high-density, silky Pennysia LED dot-matrix
  const latStep = 2.4;
  let dotCounter = 0;
  for (let latDeg = 14; latDeg <= 86; latDeg += latStep) {
    const cosLat = Math.max(0.12, Math.cos((latDeg * Math.PI) / 180));
    const lonStep = Math.max(2.3, 2.3 / cosLat);
    const phase = (Math.round(latDeg / latStep) % 2) * (lonStep * 0.5);
    for (let lonDeg = -89 + phase; lonDeg <= 89; lonDeg += lonStep) {
      const p = project(latDeg, lonDeg);
      if (p.z <= 0.06 || p.y > 276 || p.y < 24) continue;

      const land = landDensity(latDeg, lonDeg);
      const limb = Math.max(0, Math.min(1, (p.z - 0.06) / 0.94));
      const score = limb * 0.65 + land * 0.35;
      const tier =
        score > 0.78
          ? 0
          : score > 0.62
            ? 1
            : score > 0.46
              ? 2
              : score > 0.3
                ? 3
                : 4;

      const cmd = `M${r1(p.x)} ${r1(p.y)}h0`;
      if (dotCounter % 2 === 0) {
        layersA[tier] += cmd;
      } else {
        layersB[tier] += cmd;
      }

      // Highlight select high-density constellation LEDs in the 3 jewel tones
      if (tier <= 1 && dotCounter % 23 === 0) {
        if (lonDeg < -18) ledViolet += cmd;
        else if (lonDeg > 18) ledGreen += cmd;
        else ledBlue += cmd;
      }
      dotCounter += 1;
    }
  }

  // 2. Dotted outer horizon silhouette arc (fine round LED dots tracing the upper dome)
  let rimDotsBright = "";
  let rimDotsOuter = "";
  for (let a = -72; a <= 72; a += 1.2) {
    const rad = (a * Math.PI) / 180;
    const x = cx + R * Math.sin(rad);
    const y = cy - R * Math.cos(rad);
    if (y <= 278) {
      rimDotsBright += `M${r1(x)} ${r1(y)}h0`;
    }
  }
  for (let a = -72; a <= 72; a += 2.1) {
    const rad = (a * Math.PI) / 180;
    const x = cx + (R + 11) * Math.sin(rad);
    const y = cy - (R + 11) * Math.cos(rad);
    if (y <= 278) {
      rimDotsOuter += `M${r1(x)} ${r1(y)}h0`;
    }
  }

  // Short pre-built dotted arcs centered at the apex, rotated via GPU transform
  let rimSweepArc1 = "";
  for (let i = 0; i < 6; i += 1) {
    const a = -6 + (i * 12) / 5;
    const rad = (a * Math.PI) / 180;
    rimSweepArc1 += `M${r1(cx + R * Math.sin(rad))} ${r1(cy - R * Math.cos(rad))}h0`;
  }
  let rimSweepArc2 = "";
  for (let i = 0; i < 5; i += 1) {
    const a = -5 + (i * 10) / 4;
    const rad = (a * Math.PI) / 180;
    rimSweepArc2 += `M${r1(cx + R * Math.sin(rad))} ${r1(cy - R * Math.cos(rad))}h0`;
  }

  const rimArc = `M${cx - R} ${cy} A${R} ${R} 0 0 1 ${cx + R} ${cy}`;

  return `<svg class="hero-globe-svg" viewBox="0 0 960 280" width="960" height="280" preserveAspectRatio="xMidYMax meet" fill="none" aria-hidden="true">
    <defs>
      <radialGradient id="globe-aurora-violet-grad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="var(--globe-aurora-violet)" stop-opacity="0.9" />
        <stop offset="42%" stop-color="var(--globe-aurora-violet)" stop-opacity="0.42" />
        <stop offset="72%" stop-color="var(--globe-aurora-violet)" stop-opacity="0.1" />
        <stop offset="100%" stop-color="var(--globe-aurora-violet)" stop-opacity="0" />
      </radialGradient>
      <radialGradient id="globe-aurora-blue-grad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="var(--globe-aurora-blue)" stop-opacity="0.9" />
        <stop offset="42%" stop-color="var(--globe-aurora-blue)" stop-opacity="0.42" />
        <stop offset="72%" stop-color="var(--globe-aurora-blue)" stop-opacity="0.1" />
        <stop offset="100%" stop-color="var(--globe-aurora-blue)" stop-opacity="0" />
      </radialGradient>
      <radialGradient id="globe-aurora-green-grad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="var(--globe-aurora-green)" stop-opacity="0.9" />
        <stop offset="42%" stop-color="var(--globe-aurora-green)" stop-opacity="0.42" />
        <stop offset="72%" stop-color="var(--globe-aurora-green)" stop-opacity="0.1" />
        <stop offset="100%" stop-color="var(--globe-aurora-green)" stop-opacity="0" />
      </radialGradient>
      <radialGradient id="globe-aura-grad" cx="50%" cy="100%" r="62%" fx="50%" fy="92%">
        <stop offset="0%" stop-color="var(--globe-glow-core)" stop-opacity="0.16" />
        <stop offset="46%" stop-color="var(--globe-glow-mid)" stop-opacity="0.06" />
        <stop offset="100%" stop-color="var(--globe-glow-mid)" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="globe-rim-glow-grad" x1="0%" y1="50%" x2="100%" y2="50%">
        <stop offset="0%" stop-color="var(--globe-aurora-violet)" stop-opacity="0" />
        <stop offset="22%" stop-color="var(--globe-aurora-violet)" stop-opacity="0.92" />
        <stop offset="50%" stop-color="var(--globe-aurora-blue)" stop-opacity="0.96" />
        <stop offset="78%" stop-color="var(--globe-aurora-green)" stop-opacity="0.92" />
        <stop offset="100%" stop-color="var(--globe-aurora-green)" stop-opacity="0" />
      </linearGradient>
      <linearGradient id="globe-sweep-grad" x1="0%" y1="50%" x2="100%" y2="50%">
        <stop offset="0%" stop-color="var(--globe-aurora-violet)" />
        <stop offset="50%" stop-color="var(--globe-sweep-bright)" />
        <stop offset="100%" stop-color="var(--globe-aurora-blue)" />
      </linearGradient>
      <linearGradient id="globe-sweep-grad-2" x1="0%" y1="50%" x2="100%" y2="50%">
        <stop offset="0%" stop-color="var(--globe-aurora-blue)" />
        <stop offset="50%" stop-color="var(--globe-sweep-bright)" />
        <stop offset="100%" stop-color="var(--globe-aurora-green)" />
      </linearGradient>
    </defs>
    <g>
      <g class="globe-aurora-group">
        <ellipse class="globe-aurora-blob aurora-violet" cx="310" cy="118" rx="250" ry="118" />
        <ellipse class="globe-aurora-blob aurora-blue" cx="480" cy="70" rx="285" ry="114" />
        <ellipse class="globe-aurora-blob aurora-green" cx="650" cy="118" rx="250" ry="118" />
      </g>
      <circle class="globe-aura-core" cx="${cx}" cy="${cy}" r="${R + 28}" fill="url(#globe-aura-grad)" />
      <g class="globe-rim-halo">
        <path class="globe-rim-halo-outer" d="${rimArc}" stroke="url(#globe-rim-glow-grad)" />
        <path class="globe-rim-halo-inner" d="${rimArc}" stroke="url(#globe-rim-glow-grad)" />
      </g>
      <path class="globe-rim-dots-outer" d="${rimDotsOuter}" />
      <path class="globe-rim-dots" d="${rimDotsBright}" stroke="url(#globe-rim-glow-grad)" />
      <path class="globe-rim-sweep" d="${rimSweepArc1}" stroke="url(#globe-sweep-grad)" />
      <path class="globe-rim-sweep globe-rim-sweep-2" d="${rimSweepArc2}" stroke="url(#globe-sweep-grad-2)" />
      <g class="globe-dots-layer-a">
        <path class="globe-dot-l4" d="${layersA[4]}" />
        <path class="globe-dot-l3" d="${layersA[3]}" />
        <path class="globe-dot-l2" d="${layersA[2]}" />
        <path class="globe-dot-l1" d="${layersA[1]}" />
        <path class="globe-dot-l0" d="${layersA[0]}" />
      </g>
      <g class="globe-dots-layer-b">
        <path class="globe-dot-l4" d="${layersB[4]}" />
        <path class="globe-dot-l3" d="${layersB[3]}" />
        <path class="globe-dot-l2" d="${layersB[2]}" />
        <path class="globe-dot-l1" d="${layersB[1]}" />
        <path class="globe-dot-l0" d="${layersB[0]}" />
      </g>
      <g class="globe-led-constellations">
        <path class="globe-led-dots led-violet" d="${ledViolet}" />
        <path class="globe-led-dots led-blue" d="${ledBlue}" />
        <path class="globe-led-dots led-green" d="${ledGreen}" />
      </g>
    </g>
  </svg>`;
}

const HERO_HALF_GLOBE_SVG = buildHeroHalfGlobeSvg();

function hasSparkline(token: RegistryToken): boolean {
  return Boolean(
    token.market.sparkline7d && token.market.sparkline7d.length >= 2,
  );
}

function pickHighlightCards(tokens: readonly RegistryToken[]): {
  featured: RegistryToken | null;
  highestVolume: RegistryToken | null;
  biggestGainer: RegistryToken | null;
  biggestLoser: RegistryToken | null;
} {
  if (tokens.length === 0) {
    return {
      featured: null,
      highestVolume: null,
      biggestGainer: null,
      biggestLoser: null,
    };
  }

  const verifiedTokens = tokens.filter((t) => t.status === "verified");
  const pool = verifiedTokens.length > 0 ? verifiedTokens : tokens;

  // 1. Featured Asset: prefer canonical SOL, else top verified asset with sparkline + price
  const featured =
    pool.find((t) => t.mint === SOL_NATIVE_MINT) ??
    pool.find((t) => hasSparkline(t) && t.market.priceUsd !== null) ??
    pool.find((t) => t.market.priceUsd !== null) ??
    pool[0] ??
    null;

  // 2. Highest Volume (24H): strictly highest verified volume24hUsd (preferring tokens with real sparklines)
  const volWithSpark = pool.filter(
    (t) =>
      t.market.volume24hUsd !== null &&
      t.market.volume24hUsd > 0 &&
      hasSparkline(t),
  );
  const volPool =
    volWithSpark.length > 0
      ? volWithSpark
      : pool.filter(
          (t) => t.market.volume24hUsd !== null && t.market.volume24hUsd > 0,
        );

  let highestVolume: RegistryToken | null = null;
  for (const t of volPool) {
    if (
      highestVolume === null ||
      (t.market.volume24hUsd ?? -1) > (highestVolume.market.volume24hUsd ?? -1)
    ) {
      highestVolume = t;
    }
  }
  if (!highestVolume) {
    highestVolume = pool.find((t) => t.mint !== featured?.mint) ?? featured;
  }

  // 3. Biggest Gainer (24H): highest positive verified change24hPct (preferring liquid tokens >= $500K vol & >= $100K liq with real sparkline)
  const sparkLiquidGainers = pool.filter(
    (t) =>
      t.mint !== featured?.mint &&
      t.mint !== highestVolume?.mint &&
      t.market.change24hPct !== null &&
      t.market.change24hPct > 0.05 &&
      (t.market.volume24hUsd ?? 0) >= 500_000 &&
      (t.market.liquidityUsd ?? 0) >= 100_000 &&
      hasSparkline(t),
  );
  const sparkAnyGainers = pool.filter(
    (t) =>
      t.market.change24hPct !== null &&
      t.market.change24hPct > 0.05 &&
      (t.market.volume24hUsd ?? 0) >= 100_000 &&
      hasSparkline(t),
  );
  const liquidGainers = pool.filter(
    (t) =>
      t.market.change24hPct !== null &&
      t.market.change24hPct > 0 &&
      (t.market.volume24hUsd ?? 0) >= 100_000,
  );
  const gainerPool =
    sparkLiquidGainers.length > 0
      ? sparkLiquidGainers
      : sparkAnyGainers.length > 0
        ? sparkAnyGainers
        : liquidGainers.length > 0
          ? liquidGainers
          : pool.filter(
              (t) =>
                t.market.change24hPct !== null && t.market.change24hPct > 0,
            );

  let biggestGainer: RegistryToken | null = null;
  for (const t of gainerPool) {
    if (
      biggestGainer === null ||
      (t.market.change24hPct ?? -Infinity) >
        (biggestGainer.market.change24hPct ?? -Infinity)
    ) {
      biggestGainer = t;
    }
  }
  if (!biggestGainer) {
    biggestGainer =
      pool.find(
        (t) => t.mint !== featured?.mint && t.mint !== highestVolume?.mint,
      ) ?? featured;
  }

  // 4. Biggest Loser (24H): sharpest negative verified change24hPct (preferring liquid tokens >= $500K vol & >= $100K liq with real sparkline)
  const sparkLiquidLosers = pool.filter(
    (t) =>
      t.mint !== featured?.mint &&
      t.mint !== highestVolume?.mint &&
      t.mint !== biggestGainer?.mint &&
      t.market.change24hPct !== null &&
      t.market.change24hPct < -0.05 &&
      (t.market.volume24hUsd ?? 0) >= 500_000 &&
      (t.market.liquidityUsd ?? 0) >= 100_000 &&
      hasSparkline(t),
  );
  const sparkAnyLosers = pool.filter(
    (t) =>
      t.mint !== biggestGainer?.mint &&
      t.market.change24hPct !== null &&
      t.market.change24hPct < -0.05 &&
      (t.market.volume24hUsd ?? 0) >= 100_000 &&
      hasSparkline(t),
  );
  const liquidLosers = pool.filter(
    (t) =>
      t.market.change24hPct !== null &&
      t.market.change24hPct < 0 &&
      (t.market.volume24hUsd ?? 0) >= 100_000,
  );
  const loserPool =
    sparkLiquidLosers.length > 0
      ? sparkLiquidLosers
      : sparkAnyLosers.length > 0
        ? sparkAnyLosers
        : liquidLosers.length > 0
          ? liquidLosers
          : pool.filter(
              (t) =>
                t.market.change24hPct !== null && t.market.change24hPct < 0,
            );

  let biggestLoser: RegistryToken | null = null;
  for (const t of loserPool) {
    if (
      biggestLoser === null ||
      (t.market.change24hPct ?? Infinity) <
        (biggestLoser.market.change24hPct ?? Infinity)
    ) {
      biggestLoser = t;
    }
  }
  if (!biggestLoser) {
    biggestLoser =
      pool.find(
        (t) =>
          t.mint !== featured?.mint &&
          t.mint !== highestVolume?.mint &&
          t.mint !== biggestGainer?.mint,
      ) ?? featured;
  }

  return { featured, highestVolume, biggestGainer, biggestLoser };
}

type HeroPromoTone = "blue" | "violet" | "green" | "red";

/**
 * Renders a hero highlight card wrapped in the main Pennysia web app's
 * institutional jewel two-tone gradient shell (`HeroPromoShell.module.css`),
 * with symbol-first identity, price + 24h change, and edge-to-edge 88px LED DotSpark.
 */
function buildHighlightCardHtml(options: {
  label: string;
  tone: HeroPromoTone;
  token: RegistryToken | null;
  gradId: string;
}): string {
  const { label, tone, token, gradId } = options;
  const toneClass = `hl-tone-${tone}`;
  if (!token) {
    return `<div class="hl-shell ${toneClass}" data-promo-tone="${tone}">
      <div class="hl-strip">
        <span class="hl-strip-title">${escapeHtml(label)}</span>
      </div>
      <div class="tc-card tc-card-empty">
        <div class="hl-empty-note">Unavailable</div>
      </div>
    </div>`;
  }

  const href = `/token/${encodeURIComponent(token.mint)}`;
  const safeName = escapeHtml(token.name);
  const safeSymbol = escapeHtml(token.symbol);
  const priceText = escapeHtml(formatPriceUsd(token.market.priceUsd));
  const change24 = formatChangePct(token.market.change24hPct);

  const sparkPoints = sliceSparkline24h(token.market.sparkline7d);
  const sparkTone: "pos" | "neg" | "flat" =
    change24.tone !== "flat"
      ? change24.tone
      : sparkPoints && sparkPoints.length >= 2
        ? sparkPoints[sparkPoints.length - 1]! >= sparkPoints[0]!
          ? "pos"
          : "neg"
        : "flat";

  const sparkMarkup =
    sparkPoints && sparkPoints.length >= 2
      ? renderMiniSparklineSvg(sparkPoints, {
          width: 315,
          height: 88,
          tone: sparkTone,
          className: "tc-spark",
          variant: "card",
          gradId,
        })
      : `<div class="tc-spark-empty"><span class="dot-empty-track"><span class="dot-empty-pill">Chart unavailable</span></span></div>`;

  return `<div class="hl-shell ${toneClass}" data-promo-tone="${tone}">
    <div class="hl-strip">
      <span class="hl-strip-title">${escapeHtml(label)}</span>
    </div>
    <a class="tc-card" href="${href}" data-mint="${escapeHtml(token.mint)}">
      <span class="tc-head">
        ${buildLogoMarkup(token, "md")}
        <span class="tc-id">
          <span class="tc-name-row">
            <span class="tc-name">${safeSymbol}</span>
          </span>
          <span class="tc-sym">${safeName}</span>
        </span>
      </span>
      <span class="tc-price-row">
        <span class="tc-price tnum">${priceText}</span>
        <span class="tc-change tnum tone-${change24.tone}">${escapeHtml(change24.text)}</span>
      </span>
      <span class="tc-spark-slot">${sparkMarkup}</span>
    </a>
  </div>`;
}

function buildTokenRow(token: RegistryToken, rowIdx: number): string {
  const safeSymbol = escapeHtml(token.symbol);
  const safeName = escapeHtml(token.name);
  const detailHref = `/token/${encodeURIComponent(token.mint)}`;

  const flaggedMark =
    token.advisory === "flagged"
      ? `<span class="flag-pill" title="Operator advisory flagged">Caution</span>`
      : "";
  const hoursMark =
    token.tradingHours === "weekdays"
      ? `<span class="market-hours-pill" title="Traditional equity and commodity market hours (Mon-Fri; primary liquidity pauses on weekends)">Weekdays</span>`
      : "";

  const priceText = escapeHtml(formatPriceUsd(token.market.priceUsd));
  const change24 = formatChangePct(token.market.change24hPct);
  const mcapText = escapeHtml(formatCompactUsd(token.market.marketCapUsd));
  const volText = escapeHtml(formatCompactUsd(token.market.volume24hUsd));
  const isMintRedeem =
    token.settlementMode === "mint-redeem" &&
    (token.market.liquidityUsd === null || token.market.liquidityUsd === 0);
  const liqCellHtml = isMintRedeem
    ? `<span class="liq-mr" title="Primary issuer mint and redeem settlement (no AMM pool)">Mint/Redeem</span>`
    : escapeHtml(formatCompactUsd(token.market.liquidityUsd));
  const holdersText = escapeHtml(formatCompactNumber(token.market.holders));

  const sparkPoints = sliceSparkline24h(token.market.sparkline7d);
  const hasSpark = sparkPoints !== null && sparkPoints.length >= 2;
  const sparkHtml = hasSpark
    ? rowIdx < SSR_SPARKLINE_ROWS
      ? renderMiniSparklineSvg(sparkPoints, {
          width: 255,
          height: 44,
          tone: change24.tone,
          className: "row-spark-svg",
          variant: "list",
          gradId: `row-sp-${rowIdx}`,
        })
      : `<svg class="row-spark-svg" viewBox="0 0 300 100" width="255" height="44" preserveAspectRatio="none" fill="none" aria-hidden="true" data-lazy-spark="1"></svg>`
    : "";

  return `<tr class="dir-row" data-href="${detailHref}" data-mint="${escapeHtml(token.mint)}">
  <td class="col-rank tnum">${rowIdx + 1}</td>
  <td class="col-name">
    <a class="row-token-link" href="${detailHref}">
      <span class="row-token-lead">${buildLogoMarkup(token)}</span>
      ${sparkHtml}
      <span class="row-token-id${hasSpark ? " over-spark" : ""}">
        <span class="row-sym-line">
          <span class="row-sym-primary">${safeSymbol}</span>
          ${flaggedMark}
          ${hoursMark}
        </span>
        <span class="row-name-sub" title="${safeName}">${safeName}</span>
      </span>
    </a>
  </td>
  <td class="col-num col-price tnum">${priceText}</td>
  <td class="col-num col-change tnum tone-${change24.tone}">${escapeHtml(change24.text)}</td>
  <td class="col-num col-mcap tnum">${mcapText}</td>
  <td class="col-num col-vol tnum">${volText}</td>
  <td class="col-num col-liq tnum">${liqCellHtml}</td>
  <td class="col-num col-holders tnum">${holdersText}</td>
</tr>`;
}

export function renderShowcaseHtml(input: ShowcaseRenderInput): string {
  const tokens = input.tokens;
  const nonce = input.nonce;
  const tradeBaseUrl = resolveUpbAppUrl(input.upbAppUrl);
  const safeNonce = escapeHtml(nonce);

  const activeSourceSet = new Set<string>(input.sourcesActive ?? []);
  if (!input.sourcesActive) {
    for (const token of tokens) {
      for (const src of token.sources) activeSourceSet.add(src);
    }
  }
  const activeSourceList = Array.from(activeSourceSet);
  const sourceCount = Math.max(1, activeSourceList.length);
  const sourceSummary = activeSourceList.map(formatSourceLabel).join(" · ");

  // Compute live, 100% observed verified-only registry stats for the 3-column hero strip
  let verifiedCount = 0;
  let splCount = 0;
  let token2022Count = 0;
  let liquidCount = 0;
  let totalLiquidityUsd = 0;

  for (const token of tokens) {
    if (token.status === "verified") {
      verifiedCount += 1;
      if (token.program === "token-2022") token2022Count += 1;
      else splCount += 1;
    }
    if (token.market.liquidityUsd !== null && token.market.liquidityUsd > 0) {
      liquidCount += 1;
      totalLiquidityUsd += token.market.liquidityUsd;
    }
  }

  const verifiedSub = `${splCount.toLocaleString("en-US")} SPL · ${token2022Count.toLocaleString("en-US")} Token-2022`;
  const liquidityValue =
    liquidCount > 0 ? formatCompactUsd(totalLiquidityUsd) : "—";
  const liquiditySub =
    liquidCount > 0
      ? `On-chain pool & venue liquidity across ${liquidCount.toLocaleString("en-US")} Solana assets (excludes idle wallet & exchange supply)`
      : "Live on-chain pool & venue liquidity";

  const { featured, highestVolume, biggestGainer, biggestLoser } =
    pickHighlightCards(tokens);

  const highlightsHtml = [
    buildHighlightCardHtml({
      label: "Featured Asset",
      tone: "violet",
      token: featured,
      gradId: "hl-grad-featured",
    }),
    buildHighlightCardHtml({
      label: "Highest Volume (24H)",
      tone: "blue",
      token: highestVolume,
      gradId: "hl-grad-volume",
    }),
    buildHighlightCardHtml({
      label: "Biggest Gainer (24H)",
      tone: "green",
      token: biggestGainer,
      gradId: "hl-grad-gainer",
    }),
    buildHighlightCardHtml({
      label: "Biggest Loser (24H)",
      tone: "red",
      token: biggestLoser,
      gradId: "hl-grad-loser",
    }),
  ].join("\n        ");

  const brandLogos = buildBrandLogoIndex(tokens);
  const { sourceLogoUrls, issuerLogos } = brandLogos;

  const tabsHtml = DIRECTORY_TABS.map(
    (tab, idx) =>
      `<button type="button" class="${idx === 0 ? "cat-tab is-active" : "cat-tab"}" data-tab="${escapeHtml(tab.id)}" aria-pressed="${idx === 0 ? "true" : "false"}">${escapeHtml(tab.label)}</button>`,
  ).join("\n            ");

  const sourcesHtml = SOURCE_FILTER_OPTIONS.map((opt, idx) => {
    const cnt =
      opt.id === "all"
        ? tokens.length
        : tokens.filter((t) => t.sources.includes(opt.id)).length;
    const logoHtml = renderBrandLogoHtml(
      opt.id,
      opt.label,
      sourceLogoUrls[opt.id] ?? null,
      18,
    );
    return `<button type="button" class="${idx === 0 ? "side-opt is-active" : "side-opt"}" data-source="${escapeHtml(opt.id)}" aria-pressed="${idx === 0 ? "true" : "false"}">${logoHtml}<span class="side-opt-label">${escapeHtml(opt.label)}</span><span class="side-opt-count tnum" data-source-count="${escapeHtml(opt.id)}">${escapeHtml(cnt.toLocaleString("en-US"))}</span></button>`;
  }).join("\n            ");

  const FILTER_SLIDERS_SVG = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="M2.5 4h11M4.5 8h7M6.5 12h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;

  const dupSymbols = computeDuplicateSymbolSet(tokens);
  const initialTokens = tokens.slice(0, PAGE_SIZE);
  const rowsHtml = initialTokens
    .map((token, idx) => buildTokenRow(token, idx))
    .join("\n");
  const remainingInitial = Math.max(0, tokens.length - initialTokens.length);
  const nextBatch = Math.min(PAGE_SIZE, remainingInitial);

  const countTokensText = `${tokens.length.toLocaleString("en-US")} ${tokens.length === 1 ? "token" : "tokens"}`;
  const countSourcesText = ` · ${sourceCount} ${sourceCount === 1 ? "source" : "sources"}`;

  const catalogDeferred = tokens.length > 250 && Boolean(input.tickToken);
  const inlineTokenList: RegistryToken[] = [];
  if (catalogDeferred) {
    const seenInline = new Set<string>();
    for (const t of initialTokens) {
      if (!seenInline.has(t.mint)) {
        seenInline.add(t.mint);
        inlineTokenList.push(t);
      }
    }
    for (const hl of [featured, highestVolume, biggestGainer, biggestLoser]) {
      if (hl && !seenInline.has(hl.mint)) {
        seenInline.add(hl.mint);
        inlineTokenList.push(hl);
      }
    }
  }
  const serializedTokens = (catalogDeferred ? inlineTokenList : tokens).map(
    (t) => toCompactClientToken(t, dupSymbols),
  );

  const clientDataPayload = safeJsonForScript({
    pageSize: PAGE_SIZE,
    sourceCount,
    totalTokens: tokens.length,
    catalogDeferred,
    tickToken: input.tickToken ?? "",
    featuredMint:
      tokens[0]?.mint === SOL_NATIVE_MINT ? SOL_NATIVE_MINT : null,
    issuerLogos,
    brandSvgs: BRAND_ICON_SVGS,
    tokens: serializedTokens,
  });

  return `<!doctype html>
${renderHtmlTagOpen(input.theme)}
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Pennysia Tokens | Verified Solana Token Directory</title>
  ${PENNYSIA_BRAND_HEAD_LINKS}
  ${renderSeoHeadMeta({
    title: "Pennysia Tokens | Verified Solana Token Directory",
    description:
      "Verified Solana token directory unifying trusted registries, regulated issuers, and live DEX venues with on-chain RPC audits, RugCheck safety verification, and real-time market data.",
    canonicalPath: "/",
    siteOrigin: input.siteOrigin,
    ogType: "website",
    imageAlt: "Pennysia Tokens | Verified Solana Token Directory",
    nonce: input.nonce,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Pennysia Tokens",
      url: `${(input.siteOrigin || "https://tokens.pennysia.com").replace(/\/+$/, "")}/`,
      description:
        "Verified Solana token directory unifying trusted registries, regulated issuers, and live DEX venues with on-chain RPC audits, RugCheck safety verification, and real-time market data.",
      publisher: {
        "@type": "Organization",
        name: "Pennysia",
        url: "https://pennysia.com",
      },
    },
  })}
  <meta name="color-scheme" content="light dark" />
  <style nonce="${safeNonce}">
${SHARED_THEME_CSS}
    /* Hero Stage — Animated 3D Half-Globe wrapping centered 3-stat band */
    :root {
      --globe-wire: rgba(17, 17, 17, 0.11);
      --globe-wire-strong: rgba(17, 17, 17, 0.18);
      --globe-dot: var(--text-high);
      --globe-rim: rgba(17, 17, 17, 0.24);
      --globe-glow-core: var(--promo-violet);
      --globe-glow-mid: var(--promo-blue);
      --globe-sweep-bright: var(--promo-violet);
      --globe-aurora-violet: var(--promo-violet);
      --globe-aurora-blue: var(--promo-blue);
      --globe-aurora-green: var(--chart-up);
      --globe-aurora-opacity: 0.3;
      --globe-rim-halo-opacity: 0.62;
      --globe-rim-stroke-w: 14;
      --globe-rim-dots-opacity: 0.92;
      --globe-glow-blend: multiply;
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --globe-wire: rgba(255, 255, 255, 0.1);
        --globe-wire-strong: rgba(255, 255, 255, 0.18);
        --globe-dot: #d4d4d8;
        --globe-rim: rgba(255, 255, 255, 0.34);
        --globe-glow-core: #8b5cf6;
        --globe-glow-mid: #2563eb;
        --globe-sweep-bright: #e0e7ff;
        --globe-aurora-violet: var(--promo-violet);
        --globe-aurora-blue: var(--promo-blue);
        --globe-aurora-green: var(--chart-up);
        --globe-aurora-opacity: 0.18;
        --globe-rim-halo-opacity: 0.36;
        --globe-rim-stroke-w: 9;
        --globe-rim-dots-opacity: 0.68;
        --globe-glow-blend: normal;
      }
    }

    :root[data-theme="dark"] {
      --globe-wire: rgba(255, 255, 255, 0.1);
      --globe-wire-strong: rgba(255, 255, 255, 0.18);
      --globe-dot: #d4d4d8;
      --globe-rim: rgba(255, 255, 255, 0.34);
      --globe-glow-core: #8b5cf6;
      --globe-glow-mid: #2563eb;
      --globe-sweep-bright: #e0e7ff;
      --globe-aurora-violet: var(--promo-violet);
      --globe-aurora-blue: var(--promo-blue);
      --globe-aurora-green: var(--chart-up);
      --globe-aurora-opacity: 0.18;
      --globe-rim-halo-opacity: 0.36;
      --globe-rim-stroke-w: 9;
      --globe-rim-dots-opacity: 0.68;
      --globe-glow-blend: normal;
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    .hero-stage {
      position: relative;
      margin: 0 auto 52px;
      padding-top: 6px;
    }

    .hero-globe-wrap {
      position: absolute;
      inset: 0 -28px -28px;
      display: flex;
      align-items: flex-start;
      justify-content: center;
      overflow: hidden;
      isolation: isolate;
      contain: layout paint;
      pointer-events: none;
      z-index: 0;
      -webkit-mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.98) 0%, rgba(0, 0, 0, 0.84) 70%, rgba(0, 0, 0, 0.22) 93%, transparent 100%);
      mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.98) 0%, rgba(0, 0, 0, 0.84) 70%, rgba(0, 0, 0, 0.22) 93%, transparent 100%);
    }

    .hero-globe-wrap.is-paused .hero-globe-svg,
    .hero-globe-wrap.is-paused .hero-globe-svg * {
      animation-play-state: paused !important;
    }

    .hero-globe-svg {
      position: relative;
      display: block;
      flex: 0 0 auto;
      width: 1180px;
      max-width: none;
      height: 345px;
      margin-top: 2px;
    }

    .globe-aurora-group {
      opacity: var(--globe-aurora-opacity);
      mix-blend-mode: var(--globe-glow-blend);
      animation: globeAuroraBreathe 8s ease-in-out infinite alternate;
    }

    .aurora-violet { fill: url(#globe-aurora-violet-grad); }
    .aurora-blue { fill: url(#globe-aurora-blue-grad); }
    .aurora-green { fill: url(#globe-aurora-green-grad); }

    .globe-aura-core {
      mix-blend-mode: var(--globe-glow-blend);
      animation: globeAuraBreathe 6.5s ease-in-out infinite alternate;
    }

    .globe-rim-halo {
      opacity: var(--globe-rim-halo-opacity);
      mix-blend-mode: var(--globe-glow-blend);
      animation: globeRimGlowBreathe 5.5s ease-in-out infinite alternate;
    }

    .globe-rim-halo-outer {
      fill: none;
      stroke-width: 15;
      stroke-opacity: 0.24;
    }

    .globe-rim-halo-inner {
      fill: none;
      stroke-width: 5.5;
      stroke-opacity: 0.56;
    }

    .globe-rim-dots {
      fill: none;
      stroke-width: 2.1;
      stroke-linecap: round;
      opacity: var(--globe-rim-dots-opacity);
    }

    .globe-rim-dots-outer {
      fill: none;
      stroke: var(--globe-dot);
      stroke-width: 1.25;
      stroke-opacity: 0.2;
      stroke-linecap: round;
    }

    .globe-rim-sweep {
      fill: none;
      stroke-width: 2.6;
      stroke-linecap: round;
      transform-origin: 480px 468px;
      will-change: transform, opacity;
      animation: globeRimSweep 8.2s cubic-bezier(0.4, 0, 0.2, 1) infinite;
    }

    .globe-rim-sweep-2 {
      stroke-width: 2.1;
      animation: globeRimSweepRev 10.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;
      animation-delay: -4.2s;
    }

    .globe-dots-layer-a {
      transform-origin: 480px 468px;
      animation: globeRockA 16s ease-in-out infinite alternate;
    }

    .globe-dots-layer-b {
      transform-origin: 480px 468px;
      animation: globeRockB 20s ease-in-out infinite alternate;
    }

    .globe-dot-l0 {
      stroke: var(--globe-dot);
      stroke-width: 2.45;
      stroke-opacity: 0.52;
      stroke-linecap: round;
    }

    .globe-dot-l1 {
      stroke: var(--globe-dot);
      stroke-width: 2.05;
      stroke-opacity: 0.39;
      stroke-linecap: round;
    }

    .globe-dot-l2 {
      stroke: var(--globe-dot);
      stroke-width: 1.7;
      stroke-opacity: 0.28;
      stroke-linecap: round;
    }

    .globe-dot-l3 {
      stroke: var(--globe-dot);
      stroke-width: 1.35;
      stroke-opacity: 0.19;
      stroke-linecap: round;
    }

    .globe-dot-l4 {
      stroke: var(--globe-dot);
      stroke-width: 1.05;
      stroke-opacity: 0.11;
      stroke-linecap: round;
    }

    .globe-led-dots {
      fill: none;
      stroke-width: 2.55;
      stroke-linecap: round;
      animation: globeLedTwinkle 4.2s ease-in-out infinite;
    }

    .led-violet {
      stroke: var(--globe-aurora-violet);
      animation-delay: 0s;
    }

    .led-blue {
      stroke: var(--globe-aurora-blue);
      animation-delay: -1.4s;
    }

    .led-green {
      stroke: var(--globe-aurora-green);
      animation-delay: -2.8s;
    }

    @keyframes globeAuroraBreathe {
      0% { opacity: calc(var(--globe-aurora-opacity) * 0.72); }
      100% { opacity: calc(var(--globe-aurora-opacity) * 1.18); }
    }

    @keyframes globeAuraBreathe {
      0% { opacity: 0.75; }
      100% { opacity: 1; }
    }

    @keyframes globeRimGlowBreathe {
      0% { opacity: calc(var(--globe-rim-halo-opacity) * 0.65); }
      100% { opacity: calc(var(--globe-rim-halo-opacity) * 1.15); }
    }

    @keyframes globeRimSweep {
      0% { transform: rotate(-76deg); opacity: 0; }
      12% { opacity: 0.95; }
      84% { opacity: 0.95; }
      100% { transform: rotate(76deg); opacity: 0; }
    }

    @keyframes globeRimSweepRev {
      0% { transform: rotate(76deg); opacity: 0; }
      15% { opacity: 0.75; }
      82% { opacity: 0.75; }
      100% { transform: rotate(-76deg); opacity: 0; }
    }

    @keyframes globeRockA {
      0% { transform: rotate(-2.4deg); }
      100% { transform: rotate(2.4deg); }
    }

    @keyframes globeRockB {
      0% { transform: rotate(1.8deg); opacity: 0.78; }
      100% { transform: rotate(-1.8deg); opacity: 1; }
    }

    @keyframes globeLedTwinkle {
      0%, 100% { opacity: 0.25; }
      50% { opacity: 0.92; }
    }

    @keyframes globeMobileBreathe {
      0% { opacity: 0.88; }
      100% { opacity: 1; }
    }

    @media (prefers-reduced-motion: reduce) {
      .globe-aurora-group,
      .globe-aura-core,
      .globe-rim-halo,
      .globe-rim-sweep,
      .globe-rim-sweep-2,
      .globe-dots-layer-a,
      .globe-dots-layer-b,
      .globe-led-dots {
        animation: none;
      }
    }

    /* Registry Stats Hero Strip — centered single row, fluidly scaled on mobile to fit without overflow */
    .hero-stats {
      position: relative;
      z-index: 10;
      margin: 0 auto;
      padding: 130px 0 54px;
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      justify-content: center;
      gap: 0;
      transform: translateZ(0);
      backface-visibility: hidden;
    }

    .hero-stats::before {
      content: "";
      position: absolute;
      left: 50%;
      top: 64%;
      width: min(680px, 92vw);
      height: 136px;
      transform: translate(-50%, -50%);
      background: radial-gradient(
        ellipse 52% 54% at 50% 50%,
        color-mix(in srgb, var(--bg) 48%, transparent) 0%,
        color-mix(in srgb, var(--bg) 20%, transparent) 55%,
        transparent 100%
      );
      pointer-events: none;
      z-index: 0;
    }

    @keyframes heroPopIn {
      0% {
        opacity: 0;
        transform: translateY(18px) scale(0.95);
      }
      65% {
        opacity: 1;
        transform: translateY(-2px) scale(1.008);
      }
      100% {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }

    .hero-stat {
      position: relative;
      z-index: 1;
      padding: 8px 40px;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      text-align: left;
      gap: 6px;
      min-width: 0;
      animation: heroPopIn 520ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
    }

    .hero-stat:nth-child(1) { animation-delay: 40ms; }
    .hero-stat:nth-child(2) { animation-delay: 140ms; }
    .hero-stat:nth-child(3) { animation-delay: 240ms; }

    .hero-stat:hover,
    .hero-stat:focus-within {
      z-index: 5;
    }

    .hero-stat + .hero-stat::before {
      content: "";
      position: absolute;
      left: 0;
      top: 50%;
      width: 1px;
      height: 30px;
      transform: translateY(-50%);
      background: var(--border-medium);
    }

    .hero-stat-label {
      display: inline-flex;
      align-items: center;
      justify-content: flex-start;
      gap: 5px;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--text-medium);
      letter-spacing: -0.005em;
    }

    .hero-info {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--text-extra-low);
      cursor: help;
      outline: none;
      transition: color 120ms ease;
    }

    .hero-info:hover,
    .hero-info:focus-visible {
      color: var(--text-high);
    }

    .hero-info-ico {
      display: block;
    }

    .hero-tooltip {
      position: absolute;
      top: calc(100% + 9px);
      left: 50%;
      transform: translateX(-50%) translateY(-4px);
      width: max-content;
      max-width: 240px;
      padding: 7px 10px;
      border-radius: 9px;
      border: 1px solid var(--border-medium);
      background: var(--card);
      color: var(--text-high);
      box-shadow: var(--shadow-2);
      font-size: 11.5px;
      font-weight: 400;
      line-height: 1.4;
      letter-spacing: 0;
      text-align: center;
      white-space: normal;
      pointer-events: none;
      opacity: 0;
      visibility: hidden;
      z-index: 30;
      transition: opacity 140ms ease, transform 140ms ease, visibility 140ms ease;
    }

    .hero-info:hover .hero-tooltip,
    .hero-info:focus-visible .hero-tooltip {
      opacity: 1;
      visibility: visible;
      transform: translateX(-50%) translateY(0);
    }

    .hero-stat-val {
      font-size: 34px;
      font-weight: 600;
      letter-spacing: -0.03em;
      line-height: 1.12;
      color: var(--text-extra-high);
    }

    /* 4 Institutional Jewel Hero Cards (HeroPromoShell.module.css + TokenCard.module.css) */
    .highlights {
      position: relative;
      z-index: 2;
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
      margin: 0;
    }

    .hl-shell {
      --hl-top: var(--promo-tone);
      --hl-mid: var(--promo-tone-end);
      display: flex;
      flex-direction: column;
      min-width: 0;
      padding: 0 2px 2px;
      border-radius: 16px;
      overflow: hidden;
      background: linear-gradient(
        180deg,
        var(--hl-top) 0px,
        var(--hl-mid) 36px,
        transparent 100%
      );
      animation: heroPopIn 560ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
    }

    .hl-shell:nth-child(1) { animation-delay: 320ms; }
    .hl-shell:nth-child(2) { animation-delay: 410ms; }
    .hl-shell:nth-child(3) { animation-delay: 500ms; }
    .hl-shell:nth-child(4) { animation-delay: 590ms; }

    .hl-tone-blue {
      --promo-tone: var(--promo-blue);
      --promo-tone-end: var(--promo-blue-end);
    }

    .hl-tone-violet {
      --promo-tone: var(--promo-violet);
      --promo-tone-end: var(--promo-violet-end);
    }

    .hl-tone-green {
      --promo-tone: var(--promo-green);
      --promo-tone-end: var(--promo-green-end);
    }

    .hl-tone-red {
      --promo-tone: var(--promo-red);
      --promo-tone-end: var(--promo-red-end);
    }

    .hl-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex: none;
      min-height: 36px;
      padding: 0 14px;
      color: #ffffff;
      background: transparent;
    }

    .hl-strip-title {
      color: #ffffff;
      font-size: 13.5px;
      font-weight: 600;
      letter-spacing: -0.015em;
      line-height: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Inner TokenCard surface matching HeroPromoShell.module.css (.inner) */
    .tc-card {
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      min-width: 0;
      border: 0;
      border-radius: 14px;
      background: var(--bg);
      color: var(--text-extra-high);
      text-decoration: none;
      overflow: hidden;
      transition: box-shadow 180ms ease;
    }

    .tc-card:hover {
      box-shadow: var(--shadow-2);
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) .hl-shell {
        --hl-top: color-mix(in oklab, var(--promo-tone) 88%, #0c0c0d);
        --hl-mid: color-mix(in oklab, var(--promo-tone-end) 86%, #0c0c0d);
      }

      :root:not([data-theme="light"]) .tc-card {
        background: var(--bg);
      }
    }

    :root[data-theme="dark"] .hl-shell {
      --hl-top: color-mix(in oklab, var(--promo-tone) 88%, #0c0c0d);
      --hl-mid: color-mix(in oklab, var(--promo-tone-end) 86%, #0c0c0d);
    }

    :root[data-theme="dark"] .tc-card {
      background: var(--bg);
    }

    .tc-card-empty {
      align-items: center;
      justify-content: center;
      min-height: 210px;
    }

    .hl-empty-note {
      font-size: 12.5px;
      color: var(--text-extra-low);
    }

    .tc-head {
      display: flex;
      align-items: center;
      gap: 11px;
      padding: 15px 15px 0;
      min-width: 0;
    }

    .tc-id {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-width: 0;
    }

    .tc-name-row {
      display: flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
    }

    .tc-name {
      font-size: 15px;
      font-weight: 500;
      line-height: 1.25;
      letter-spacing: -0.015em;
      color: var(--text-extra-high);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .tc-sym {
      margin-top: 1px;
      font-size: 13.5px;
      line-height: 1.25;
      color: var(--text-low);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .tc-price-row {
      display: flex;
      align-items: baseline;
      justify-content: flex-start;
      flex-wrap: wrap;
      gap: 3px 9px;
      margin-top: 14px;
      padding: 0 15px;
    }

    .tc-price {
      font-size: 20px;
      font-weight: 600;
      letter-spacing: -0.02em;
      line-height: 1.2;
      color: var(--text-extra-high);
    }

    .tc-change {
      font-size: 13.5px;
      font-weight: 500;
      line-height: 1.2;
    }

    .tc-change.tone-pos { color: var(--chart-up); }
    .tc-change.tone-neg { color: var(--chart-down); }
    .tc-change.tone-flat { color: var(--text-low); }

    .tc-spark-slot {
      display: block;
      width: 100%;
      margin-top: auto;
      padding: 20px 0 8px;
      cursor: crosshair;
    }

    .spark-scrub-line {
      stroke: var(--chart-cursor);
      stroke-width: 1;
      stroke-dasharray: 2 2;
      pointer-events: none;
    }

    .spark-scrub-halo,
    .spark-scrub-core,
    .spark-reveal-halo,
    .spark-reveal-core {
      pointer-events: none;
    }

    .tc-price.is-scrubbing,
    td.col-price.is-scrubbing {
      color: var(--text-extra-high);
    }

    .tc-spark {
      display: block;
      width: 100%;
      height: 88px;
      overflow: visible;
    }

    .tc-spark-empty {
      width: 100%;
      height: 88px;
      padding: 0 15px;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .tc-ico {
      flex: none;
      display: block;
      color: var(--text-extra-low);
    }

    /* Directory Two-Column Sidebar Layout (sticky desktop rail + mobile slide-over drawer) */
    body.drawer-open { overflow: hidden; }

    .directory-layout {
      display: grid;
      grid-template-columns: 0px minmax(0, 1fr);
      gap: 0px;
      align-items: start;
      transition: grid-template-columns 1500ms cubic-bezier(0.37, 0.65, 0.25, 1), gap 1500ms cubic-bezier(0.37, 0.65, 0.25, 1);
    }

    .directory-layout.is-sidebar-visible {
      grid-template-columns: 236px minmax(0, 1fr);
      gap: 24px;
    }

    .directory-layout.is-sidebar-animating .dir-sidebar {
      will-change: transform, opacity;
    }

    .directory-main {
      min-width: 0;
    }

    .dir-drawer-backdrop {
      display: none;
    }

    .dir-sidebar {
      position: sticky;
      top: 80px;
      max-height: calc(100vh - 96px);
      overflow-y: auto;
      overflow-x: hidden;
      scrollbar-width: none;
      border: none;
      border-radius: 0;
      background: transparent;
      padding: 4px 0 16px;
      min-width: 0;
      opacity: 0;
      transform: translateX(-16px);
      pointer-events: none;
      visibility: hidden;
      transition: opacity 1100ms cubic-bezier(0.37, 0.65, 0.25, 1), transform 1450ms cubic-bezier(0.37, 0.65, 0.25, 1), visibility 0s linear 1450ms;
    }

    .directory-layout.is-sidebar-visible .dir-sidebar {
      opacity: 1;
      transform: translateX(0);
      pointer-events: auto;
      visibility: visible;
      transition: opacity 1250ms cubic-bezier(0.37, 0.65, 0.25, 1) 180ms, transform 1500ms cubic-bezier(0.37, 0.65, 0.25, 1), visibility 0s linear 0s;
    }

    .dir-sidebar-inner {
      width: 236px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .dir-sidebar::-webkit-scrollbar { display: none; }

    .side-head {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 0 4px 10px;
      border-bottom: 1px solid var(--border-light);
    }

    .side-head-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .side-head .count-caption {
      font-size: 12px;
      color: var(--text-low);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .side-opt.is-active .brand-mono,
    .side-opt.is-active .filter-mono {
      background: rgba(255, 255, 255, 0.16);
      border-color: transparent;
      color: var(--on-primary);
    }

    .dir-cat-bar {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 12px;
    }

    .cat-tabs-shell {
      position: relative;
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      align-items: center;
    }

    .cat-tabs {
      position: relative;
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 4px;
      overflow-x: auto;
      scrollbar-width: none;
      padding: 2px 4px;
    }

    .cat-scroll-fade {
      position: absolute;
      top: 0;
      bottom: 0;
      z-index: 3;
      width: 54px;
      display: flex;
      align-items: center;
      pointer-events: none;
      opacity: 0;
      transition: opacity 220ms ease;
    }

    .cat-scroll-fade-prev {
      left: 0;
      justify-content: flex-start;
      background: linear-gradient(to right, var(--bg) 58%, transparent);
    }

    .cat-scroll-fade-next {
      right: 0;
      justify-content: flex-end;
      background: linear-gradient(to left, var(--bg) 58%, transparent);
    }

    .cat-tabs-shell.can-scroll-left .cat-scroll-fade-prev { opacity: 1; }
    .cat-tabs-shell.can-scroll-right .cat-scroll-fade-next { opacity: 1; }

    .cat-scroll-btn {
      pointer-events: none;
      width: 30px;
      height: 30px;
      border-radius: 9999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--border-medium);
      background: var(--card);
      color: var(--text-extra-high);
      box-shadow: var(--shadow-2);
      cursor: pointer;
      padding: 0;
      transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease, box-shadow 160ms ease;
    }

    .cat-tabs-shell.can-scroll-left .cat-scroll-prev,
    .cat-tabs-shell.can-scroll-right .cat-scroll-next {
      pointer-events: auto;
    }

    .cat-scroll-btn:hover {
      background: var(--surface-hover);
      border-color: var(--text-low);
      color: var(--text-extra-high);
    }

    .cat-scroll-btn:focus-visible {
      outline: 2px solid var(--primary);
      outline-offset: 2px;
    }

    .cat-tabs::-webkit-scrollbar { display: none; }

    .cat-tab-pill {
      position: absolute;
      top: 2px;
      left: 0;
      height: 36px;
      border-radius: 9999px;
      background: var(--primary);
      pointer-events: none;
      z-index: 0;
      opacity: 0;
      will-change: transform, width;
      transition: transform 460ms cubic-bezier(0.25, 0.85, 0.3, 1), width 460ms cubic-bezier(0.25, 0.85, 0.3, 1), opacity 200ms ease;
    }

    .cat-tab-pill.no-anim { transition: none; }

    .cat-tab {
      position: relative;
      z-index: 1;
      flex: 0 0 auto;
      height: 36px;
      padding: 0 14px;
      border: 1px solid transparent;
      border-radius: 9999px;
      background: transparent;
      color: var(--text-high);
      font-family: inherit;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 120ms ease, color 180ms ease;
    }

    .cat-tab:hover {
      background: var(--surface);
      color: var(--text-extra-high);
    }

    .cat-tab.is-active,
    .cat-tab.is-active:hover {
      background: var(--primary);
      color: var(--on-primary);
      font-weight: 500;
    }

    .cat-tabs.has-pill .cat-tab.is-active,
    .cat-tabs.has-pill .cat-tab.is-active:hover {
      background: transparent;
      color: var(--on-primary);
    }

    .side-title {
      font-size: 13px;
      font-weight: 600;
      letter-spacing: -0.01em;
      color: var(--text-extra-high);
    }

    .side-head-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .side-reset-btn {
      padding: 3px 8px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
    }

    .side-reset-btn:hover {
      border-color: var(--border-medium);
      background: var(--surface);
      color: var(--text-extra-high);
    }

    .side-close-btn {
      display: none;
      width: 28px;
      height: 28px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: transparent;
      color: var(--text-high);
      font-family: inherit;
      font-size: 18px;
      line-height: 1;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }

    .side-section {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .side-section + .side-section,
    .side-group {
      padding-top: 12px;
      border-top: 1px solid var(--border-light);
    }

    .side-label {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-extra-low);
      padding: 0 6px;
    }

    .side-group-trigger {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      padding: 2px 6px;
      border: none;
      background: transparent;
      cursor: pointer;
      font-family: inherit;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-extra-low);
      user-select: none;
      transition: color 140ms ease;
    }

    .side-group-trigger:hover {
      color: var(--text-medium);
    }

    .side-group-chev {
      width: 6px;
      height: 6px;
      border-right: 1.5px solid currentColor;
      border-bottom: 1.5px solid currentColor;
      transform: rotate(-45deg);
      transition: transform 460ms cubic-bezier(0.25, 0.85, 0.3, 1);
    }

    .side-group.is-open .side-group-chev {
      transform: rotate(45deg);
    }

    .side-group-body {
      display: grid;
      grid-template-rows: 0fr;
      opacity: 0;
      transition: grid-template-rows 560ms cubic-bezier(0.25, 0.85, 0.3, 1), opacity 420ms ease;
    }

    .side-group.is-open .side-group-body {
      grid-template-rows: 1fr;
      opacity: 1;
    }

    .side-group-inner {
      overflow: hidden;
      min-height: 0;
      padding-top: 6px;
    }

    .side-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .side-opt {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-height: 31px;
      padding: 4px 8px;
      border: 1px solid transparent;
      border-radius: 9px;
      background: transparent;
      color: var(--text-high);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .side-opt:hover {
      background: var(--surface);
      color: var(--text-extra-high);
    }

    .side-opt.is-active,
    .side-opt.is-active:hover {
      background: var(--primary);
      color: var(--on-primary);
    }

    .side-opt-label {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .side-opt-count {
      flex: 0 0 auto;
      font-size: 11.5px;
      font-weight: 500;
      opacity: 0.68;
      font-variant-numeric: tabular-nums;
    }

    .side-opt.is-active .side-opt-count {
      opacity: 0.85;
    }

    .side-sub-label {
      font-size: 11.5px;
      font-weight: 500;
      color: var(--text-low);
      padding: 2px 6px 0;
    }

    .side-seg {
      position: relative;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 3px;
      padding: 3px;
      border-radius: 10px;
      border: 1px solid var(--border-light);
      background: var(--surface);
    }

    .side-seg-thumb {
      position: absolute;
      top: 3px;
      bottom: 3px;
      left: 3px;
      width: calc((100% - 12px) / 3);
      border-radius: 7px;
      background: var(--primary);
      pointer-events: none;
      z-index: 0;
      will-change: transform;
      transition: transform 480ms cubic-bezier(0.25, 0.85, 0.3, 1);
    }

    .side-seg[data-active-idx="0"] .side-seg-thumb { transform: translateX(0); }
    .side-seg[data-active-idx="1"] .side-seg-thumb { transform: translateX(calc(100% + 3px)); }
    .side-seg[data-active-idx="2"] .side-seg-thumb { transform: translateX(calc(200% + 6px)); }

    .side-seg-btn {
      position: relative;
      z-index: 1;
      min-height: 26px;
      padding: 0 4px;
      border: none;
      border-radius: 7px;
      background: transparent;
      color: var(--text-medium);
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: color 180ms ease;
    }

    .side-seg-btn:hover {
      color: var(--text-extra-high);
    }

    .side-seg-btn.is-active {
      background: transparent;
      color: var(--on-primary);
    }

    .side-more-btn {
      margin-top: 4px;
      padding: 4px 8px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
    }

    .side-more-btn:hover {
      background: var(--surface);
      color: var(--text-extra-high);
    }

    .side-mobile-footer {
      display: none;
    }

    .filter-drawer-btn {
      display: none;
      align-items: center;
      gap: 6px;
      height: 34px;
      padding: 0 12px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--card);
      color: var(--text-extra-high);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: border-color 120ms ease, background-color 120ms ease;
    }

    .filter-drawer-btn:hover {
      border-color: var(--border-medium);
      background: var(--surface);
    }

    .filter-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: 9999px;
      background: var(--primary);
      color: var(--on-primary);
      font-size: 11px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }

    .active-chips {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 14px;
    }

    .active-chips[hidden] { display: none; }

    .active-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 28px;
      padding: 0 9px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--surface);
      color: var(--text-extra-high);
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: border-color 120ms ease;
    }

    .active-chip:hover {
      border-color: var(--border-medium);
    }

    .active-chip-x {
      color: var(--text-low);
      font-size: 13px;
      line-height: 1;
    }

    .active-clear-link {
      border: none;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      padding: 4px 6px;
      text-decoration: underline;
    }

    .active-clear-link:hover {
      color: var(--text-extra-high);
    }

    .count-caption {
      flex: 0 0 auto;
      font-size: 13px;
      color: var(--text-low);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .liq-mr {
      display: inline-flex;
      align-items: center;
      height: 22px;
      padding: 0 8px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--surface);
      color: var(--text-low);
      font-size: 11.5px;
      font-weight: 500;
      white-space: nowrap;
      cursor: help;
    }

    /* Rounded bordered table frame with transparent content canvas & distinct header band */
    .table-card {
      border: 1px solid var(--border-light);
      border-radius: 16px;
      background: transparent;
      overflow: clip;
    }

    .table-scroll {
      width: 100%;
      overflow-x: clip;
    }

    .table-scroll.is-hscroll {
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      overscroll-behavior-x: contain;
      scrollbar-width: none;
    }

    .table-scroll::-webkit-scrollbar { display: none; }

    table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      text-align: left;
    }

    thead th {
      position: sticky;
      top: 64px;
      z-index: 15;
      background-clip: padding-box;
      font-size: 13px;
      font-weight: 500;
      letter-spacing: 0.01em;
      color: var(--muted-head);
      padding: 11px 10px;
      border-bottom: 1px solid var(--border-light);
      background: var(--surface);
      white-space: nowrap;
    }

    .table-scroll.is-hscroll thead th {
      position: static;
    }

    thead th:first-child,
    td:first-child {
      padding-left: 14px;
    }

    thead th:last-child,
    td:last-child {
      padding-right: 14px;
    }

    thead th.col-num,
    td.col-num {
      text-align: right;
      white-space: nowrap;
    }

    thead th.col-rank,
    td.col-rank {
      width: 36px;
      padding-right: 6px;
      text-align: left;
      white-space: nowrap;
    }

    td.col-rank {
      color: var(--text-low);
      font-size: 13.5px;
      font-weight: 400;
    }

    thead th.col-name,
    td.col-name {
      width: 30%;
      min-width: 220px;
      padding-right: 4px;
    }

    thead th.col-price,
    td.col-price {
      min-width: 88px;
      padding-left: 8px;
    }

    thead th.col-change,
    td.col-change {
      min-width: 82px;
    }

    thead th.col-mcap,
    td.col-mcap {
      min-width: 96px;
    }

    thead th.col-vol,
    td.col-vol {
      min-width: 88px;
    }

    thead th.col-liq,
    td.col-liq {
      min-width: 92px;
    }

    thead th.col-holders,
    td.col-holders {
      min-width: 80px;
    }

    .sort-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 0;
      border: none;
      background: transparent;
      color: inherit;
      font-family: inherit;
      font-size: inherit;
      font-weight: inherit;
      cursor: pointer;
      transition: color 120ms ease;
    }

    .sort-btn:hover { color: var(--text-extra-high); }
    .sort-btn.is-sorted { color: var(--text-extra-high); }

    .sort-btn .tc-ico {
      color: var(--text-extra-low);
      transition: color 120ms ease;
    }

    .sort-btn:hover .tc-ico,
    .sort-btn.is-sorted .tc-ico {
      color: var(--text-high);
    }

    .sort-triangles {
      flex: none;
      display: inline-block;
      vertical-align: middle;
      margin-left: 1px;
    }

    .sort-tri {
      fill: var(--text-extra-low);
      opacity: 0.65;
      transition: fill 120ms ease, opacity 120ms ease;
    }

    .sort-btn[data-sort-dir="asc"] .sort-tri-up,
    .sort-btn[data-sort-dir="desc"] .sort-tri-down {
      fill: var(--text-extra-high);
      opacity: 1;
    }

    tbody tr.dir-row {
      height: 64px;
      background: transparent;
      cursor: pointer;
      transition: background-color 120ms ease;
    }

    tbody tr.dir-row td {
      border-bottom: 1px solid var(--border-light);
    }

    tbody tr.dir-row:last-child td { border-bottom: none; }
    tbody tr.dir-row:hover td { background: var(--row-hover); }

    td {
      padding: 0 10px;
      vertical-align: middle;
    }

    .row-token-link {
      position: relative;
      isolation: isolate;
      contain: layout style paint;
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      min-width: 0;
      min-height: 58px;
      overflow: hidden;
      text-decoration: none;
      color: var(--text-extra-high);
    }

    .row-token-lead {
      position: relative;
      z-index: 2;
      flex: none;
      display: inline-flex;
      align-items: center;
    }

    /* Inline gradient-masked LED DotSpark matching apps/web Explore TokenList (255x44 / 60x16 @ 0.52) */
    .row-spark-svg {
      position: absolute;
      top: calc(50% + 2px);
      left: auto;
      right: 0;
      width: min(calc(100% - 44px), 196px);
      height: 44px;
      transform: translateY(-50%);
      display: block;
      pointer-events: none;
      z-index: 0;
      overflow: visible;
      -webkit-mask-image: linear-gradient(
        90deg,
        transparent 0%,
        transparent 24%,
        rgba(0, 0, 0, 0.22) 38%,
        rgba(0, 0, 0, 0.78) 52%,
        #000 62%,
        #000 90%,
        rgba(0, 0, 0, 0.6) 96%,
        transparent 100%
      );
      mask-image: linear-gradient(
        90deg,
        transparent 0%,
        transparent 24%,
        rgba(0, 0, 0, 0.22) 38%,
        rgba(0, 0, 0, 0.78) 52%,
        #000 62%,
        #000 90%,
        rgba(0, 0, 0, 0.6) 96%,
        transparent 100%
      );
    }

    .row-token-id {
      position: relative;
      z-index: 2;
      display: flex;
      flex-direction: column;
      width: fit-content;
      max-width: min(calc(100% - 48px), 220px);
      min-width: 0;
    }

    @media (min-width: 1081px) {
      .row-spark-svg {
        width: 196px;
      }
    }

    @media (min-width: 1081px) and (max-width: 1360px) {
      thead th { padding: 11px 7px; }
      td { padding: 0 7px; }
      thead th:first-child, td:first-child { padding-left: 12px; }
      thead th:last-child, td:last-child { padding-right: 12px; }
      thead th.col-rank, td.col-rank { width: 32px; padding-right: 4px; }
      thead th.col-name, td.col-name { width: 25%; min-width: 192px; padding-right: 4px; }
      .row-spark-svg { width: 152px; }
      .row-token-id { max-width: min(calc(100% - 44px), 170px); }
      thead th.col-price, td.col-price { min-width: 78px; padding-left: 6px; }
      thead th.col-change, td.col-change { min-width: 74px; }
      thead th.col-mcap, td.col-mcap { min-width: 82px; }
      thead th.col-vol, td.col-vol { min-width: 76px; }
      thead th.col-liq, td.col-liq { min-width: 84px; }
      thead th.col-holders, td.col-holders { min-width: 74px; }
    }

    .row-token-id.over-spark::before {
      content: "";
      position: absolute;
      inset: -6px -22px -6px -6px;
      z-index: -1;
      pointer-events: none;
      background: linear-gradient(90deg, var(--bg) 0%, var(--bg) calc(100% - 22px), transparent 100%);
    }

    tbody tr.dir-row:hover .row-token-id.over-spark::before {
      background: linear-gradient(90deg, var(--row-hover) 0%, var(--row-hover) calc(100% - 22px), transparent 100%);
    }

    .row-sym-line {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .row-sym-primary {
      font-size: 15px;
      font-weight: 500;
      line-height: 1.25;
      color: var(--text-extra-high);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .row-name-sub {
      font-size: 13px;
      font-weight: 400;
      line-height: 1.25;
      color: var(--text-low);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .flag-pill {
      display: inline-flex;
      align-items: center;
      height: 19px;
      padding: 0 7px;
      border-radius: 9999px;
      background: var(--warn-badge);
      color: var(--warn);
      font-size: 11px;
      font-weight: 600;
      flex: none;
    }

    .market-hours-pill {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      height: 18px;
      padding: 0 6px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--surface);
      color: var(--text-low);
      font-size: 10.5px;
      font-weight: 500;
      letter-spacing: 0.01em;
      white-space: nowrap;
    }

    td.col-price {
      font-size: 15px;
      font-weight: 500;
      color: var(--price-ink);
    }

    td.col-change {
      font-size: 15px;
      font-weight: 400;
    }

    td.col-mcap,
    td.col-vol,
    td.col-liq,
    td.col-holders {
      font-size: 15px;
      font-weight: 400;
      color: var(--text-extra-high);
    }

    .empty-state {
      padding: 48px 20px;
      text-align: center;
      color: var(--text-low);
      font-size: 15px;
    }

    .pager {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px 12px 20px;
      border-top: 1px solid var(--border-light);
      background: transparent;
    }

    .show-more-btn {
      height: 38px;
      padding: 0 20px;
      border-radius: 9999px;
      border: 1px solid var(--border-medium);
      background: transparent;
      color: var(--text-extra-high);
      font-family: inherit;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease;
    }

    .show-more-btn:hover {
      background: var(--surface);
      border-color: var(--text-extra-high);
    }

    @media (max-width: 1080px) {
      .highlights { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .col-holders { display: none; }
      .directory-layout { display: block; transition: none; }
      .filter-drawer-btn { display: inline-flex; }
      .side-close-btn { display: inline-flex; }
      .dir-drawer-backdrop {
        display: block;
        position: fixed;
        inset: 0;
        z-index: 60;
        background: rgba(0, 0, 0, 0.5);
        opacity: 0;
        pointer-events: none;
        transition: opacity 180ms ease;
      }
      .dir-drawer-backdrop.is-open {
        opacity: 1;
        pointer-events: auto;
      }
      .dir-sidebar {
        position: fixed;
        top: 0;
        left: 0;
        bottom: 0;
        z-index: 70;
        width: min(320px, 86vw);
        max-height: 100vh;
        background: var(--card);
        border-right: 1px solid var(--border-light);
        border-radius: 0 16px 16px 0;
        border-left: none;
        border-top: none;
        border-bottom: none;
        padding: 16px 14px 80px;
        opacity: 1;
        visibility: hidden;
        pointer-events: none;
        transform: translateX(-104%);
        transition: transform 440ms cubic-bezier(0.25, 0.85, 0.3, 1), visibility 0s linear 440ms;
      }
      .dir-sidebar.is-open {
        visibility: visible;
        pointer-events: auto;
        transform: translateX(0);
        transition: transform 440ms cubic-bezier(0.25, 0.85, 0.3, 1), visibility 0s linear 0s;
      }
      .dir-sidebar-inner {
        width: 100%;
      }
      .side-mobile-footer {
        display: block;
        position: fixed;
        left: 0;
        bottom: 0;
        z-index: 75;
        width: min(320px, 86vw);
        padding: 12px 14px;
        background: var(--card);
        border-top: 1px solid var(--border-light);
        border-right: 1px solid var(--border-light);
        visibility: hidden;
        pointer-events: none;
        transform: translateX(-104%);
        transition: transform 440ms cubic-bezier(0.25, 0.85, 0.3, 1), visibility 0s linear 440ms;
      }
      .side-mobile-footer.is-open {
        visibility: visible;
        pointer-events: auto;
        transform: translateX(0);
        transition: transform 440ms cubic-bezier(0.25, 0.85, 0.3, 1), visibility 0s linear 0s;
      }
      .side-apply-btn {
        width: 100%;
        height: 40px;
        border: none;
        border-radius: 9999px;
        background: var(--primary);
        color: var(--on-primary);
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 600;
        cursor: pointer;
      }
    }

    @media (max-width: 900px) {
      .hero-stat { padding: 8px 24px; }
      .col-liq { display: none; }
    }

    @media (max-width: 760px) {
      .col-mcap,
      .col-vol { display: none; }
      table {
        table-layout: fixed;
        width: 100%;
      }
      thead th {
        padding: 10px 6px;
      }
      td {
        padding: 0 6px;
      }
      thead th.col-name,
      td.col-name {
        width: auto;
        min-width: 0;
        padding-left: 12px;
      }
      thead th.col-price,
      td.col-price {
        width: 88px;
        min-width: 0;
        padding-right: 4px;
      }
      td.col-price { font-size: 14px; }
      thead th.col-change,
      td.col-change {
        width: 80px;
        min-width: 0;
        padding-left: 8px;
        padding-right: 12px;
      }
      td.col-change { font-size: 13.5px; }
      .row-token-link { gap: 10px; }
      .row-token-id { max-width: min(calc(100% - 42px), 130px); }
      .row-spark-svg {
        right: -2px;
        width: min(calc(100% - 42px), 230px);
        height: 44px;
      }
    }

    @media (max-width: 680px) {
      .hero-stage { margin: 0 auto 32px; padding-top: 2px; }
      .highlights {
        display: flex;
        flex-wrap: nowrap;
        gap: 12px;
        overflow-x: auto;
        overscroll-behavior-x: contain;
        scroll-snap-type: x mandatory;
        scroll-padding-left: 16px;
        -webkit-overflow-scrolling: touch;
        will-change: scroll-position;
        margin: 0 -16px;
        padding: 0 16px 4px;
      }
      .hl-shell {
        flex: 0 0 min(82vw, 310px);
        scroll-snap-align: start;
      }
      .hero-globe-wrap { inset: 0 -16px -16px; }
      .hero-globe-svg {
        width: 640px;
        height: 188px;
        margin-top: 0;
        animation: globeMobileBreathe 6s ease-in-out infinite alternate;
      }
      /* Keep mobile hero globe calm so horizontal hero carousel cards paint instantaneously. */
      .globe-aurora-group,
      .globe-aura-core,
      .globe-rim-halo,
      .globe-rim-sweep,
      .globe-rim-sweep-2,
      .globe-dots-layer-a,
      .globe-dots-layer-b,
      .globe-led-dots {
        animation: none;
      }
      .hero-stats {
        width: 100%;
        padding: 56px 0 32px;
        justify-content: center;
      }
      .hero-stats::before {
        top: 58%;
        height: 92px;
      }
      .hero-stat {
        flex: 0 1 auto;
        padding: 4px clamp(6px, 2.5vw, 18px);
        gap: 4px;
      }
      .hero-stat:first-child { padding-left: 0; }
      .hero-stat:last-child { padding-right: 0; }
      .hero-stat + .hero-stat::before { height: 20px; }
      .hero-stat-val {
        font-size: clamp(17px, 5.2vw, 24px);
        white-space: nowrap;
      }
      .hero-stat-label {
        font-size: clamp(9px, 2.65vw, 11.5px);
        gap: 3px;
        white-space: nowrap;
      }
      .hero-info-ico {
        width: clamp(10px, 2.8vw, 12px);
        height: clamp(10px, 2.8vw, 12px);
      }
      .hero-stat:first-child .hero-tooltip {
        left: 0;
        transform: translateY(-4px);
      }
      .hero-stat:first-child .hero-info:hover .hero-tooltip,
      .hero-stat:first-child .hero-info:focus-visible .hero-tooltip {
        transform: translateY(0);
      }
      .hero-stat:last-child .hero-tooltip {
        left: auto;
        right: 0;
        transform: translateY(-4px);
      }
      .hero-stat:last-child .hero-info:hover .hero-tooltip,
      .hero-stat:last-child .hero-info:focus-visible .hero-tooltip {
        transform: translateY(0);
      }
    }

    @media (max-width: 600px) {
      thead th { top: 58px; }
      .hero-globe-wrap { inset: 0 -14px -16px; }
      .highlights {
        margin: 0 -14px;
        padding: 0 14px 4px;
        scroll-padding-left: 14px;
      }
      .col-rank { display: none; }
    }

    @media (max-width: 560px) {
      .row-spark-svg {
        right: -2px;
        width: min(calc(100% - 40px), 175px);
        height: 40px;
      }
    }

    @media (max-width: 420px) {
      thead th.col-price,
      td.col-price {
        width: 84px;
        padding-right: 4px;
      }
      td.col-price { font-size: 13.5px; }
      thead th.col-change,
      td.col-change {
        width: 78px;
        padding-left: 8px;
        padding-right: 12px;
      }
      td.col-change { font-size: 13px; }
      .row-sym-primary { font-size: 14px; }
      .row-name-sub { font-size: 12px; }
    }

    @media (prefers-reduced-motion: reduce) {
      .hero-stat,
      .hl-shell,
      .is-tick-up,
      .is-tick-down {
        animation: none;
      }
    }

    @keyframes tickUpFlash {
      0% { color: var(--chart-up); }
      100% { color: inherit; }
    }
    @keyframes tickDownFlash {
      0% { color: var(--chart-down); }
      100% { color: inherit; }
    }
    .is-tick-up { animation: tickUpFlash 900ms ease-out; }
    .is-tick-down { animation: tickDownFlash 900ms ease-out; }
  </style>
  <style id="cat-pill-dyn" nonce="${safeNonce}"></style>
  <style id="theme-wave-dyn" nonce="${safeNonce}"></style>
</head>
<body>
  ${renderStickyHeaderHtml(tradeBaseUrl)}

  <div class="page-shell">
    <section class="hero-stage" aria-label="Registry overview and market highlights">
      <h1 class="sr-only">Pennysia Tokens | Verified Solana Token Directory</h1>
      <div class="hero-globe-wrap" aria-hidden="true">
        ${HERO_HALF_GLOBE_SVG}
      </div>
      <div class="hero-stats">
        <div class="hero-stat">
          <div class="hero-stat-val tnum">${escapeHtml(verifiedCount.toLocaleString("en-US"))}+</div>
          <div class="hero-stat-label">
            <span>Verified Tokens</span>
            <span class="hero-info" tabindex="0" aria-label="${escapeHtml(verifiedSub)}">
              ${INFO_ICON_SVG}
              <span class="hero-tooltip" role="tooltip">${escapeHtml(verifiedSub)}</span>
            </span>
          </div>
        </div>
        <div class="hero-stat">
          <div class="hero-stat-val tnum">${escapeHtml(liquidityValue)}</div>
          <div class="hero-stat-label">
            <span>Tracked Liquidity</span>
            <span class="hero-info" tabindex="0" aria-label="${escapeHtml(liquiditySub)}">
              ${INFO_ICON_SVG}
              <span class="hero-tooltip" role="tooltip">${escapeHtml(liquiditySub)}</span>
            </span>
          </div>
        </div>
        <div class="hero-stat">
          <div class="hero-stat-val tnum">${escapeHtml(String(sourceCount))}+</div>
          <div class="hero-stat-label">
            <span>Trusted Sources</span>
            <span class="hero-info" tabindex="0" aria-label="${escapeHtml(sourceSummary)}">
              ${INFO_ICON_SVG}
              <span class="hero-tooltip" role="tooltip">${escapeHtml(sourceSummary)}</span>
            </span>
          </div>
        </div>
      </div>

      <div class="highlights" aria-label="Market highlights">
        ${highlightsHtml}
      </div>
    </section>

    <div class="dir-drawer-backdrop" id="filter-drawer-backdrop" aria-hidden="true"></div>
    <div class="directory-layout" id="directory-layout">
      <aside class="dir-sidebar" id="filter-sidebar" aria-label="Token directory filters">
        <div class="dir-sidebar-inner">
          <div class="side-head">
            <div class="side-head-row">
              <span class="side-title">Filters</span>
              <div class="side-head-actions">
                <button type="button" class="side-reset-btn" id="filter-reset-btn" hidden>Reset</button>
                <button type="button" class="side-close-btn" id="filter-drawer-close" aria-label="Close filters">&times;</button>
              </div>
            </div>
            <div class="count-caption" id="count-caption" aria-live="polite"><span id="count-tokens">${escapeHtml(countTokensText)}</span><span class="count-sources">${escapeHtml(countSourcesText)}</span></div>
          </div>

          <div class="side-section" aria-label="Market hours and settlement filters">
            <div class="side-label">Market</div>
            <div class="side-sub-label">Trading Hours</div>
            <div class="side-seg" data-seg="hours" data-active-idx="0" role="group" aria-label="Trading hours">
              <span class="side-seg-thumb" aria-hidden="true"></span>
              <button type="button" class="side-seg-btn is-active" data-hours="all" aria-pressed="true">All</button>
              <button type="button" class="side-seg-btn" data-hours="24-7" aria-pressed="false">24/7</button>
              <button type="button" class="side-seg-btn" data-hours="weekdays" aria-pressed="false">Weekdays</button>
            </div>
            <div class="side-sub-label">Settlement</div>
            <div class="side-seg" data-seg="settlement" data-active-idx="0" role="group" aria-label="Settlement mode">
              <span class="side-seg-thumb" aria-hidden="true"></span>
              <button type="button" class="side-seg-btn is-active" data-settlement="all" aria-pressed="true">All</button>
              <button type="button" class="side-seg-btn" data-settlement="amm" aria-pressed="false">AMM</button>
              <button type="button" class="side-seg-btn" data-settlement="mint-redeem" aria-pressed="false">Mint/Redeem</button>
            </div>
          </div>

          <div class="side-group is-open" id="provider-row" data-collapsible>
            <button type="button" class="side-group-trigger" aria-expanded="true" aria-controls="issuer-panel">
              <span>Asset Issuer</span>
              <span class="side-group-chev" aria-hidden="true"></span>
            </button>
            <div class="side-group-body" id="issuer-panel">
              <div class="side-group-inner">
                <div class="side-list" id="issuer-pills" role="group" aria-label="Asset issuers"></div>
              </div>
            </div>
          </div>

          <div class="side-group is-open" data-collapsible>
            <button type="button" class="side-group-trigger" aria-expanded="true" aria-controls="source-panel">
              <span>Data Source</span>
              <span class="side-group-chev" aria-hidden="true"></span>
            </button>
            <div class="side-group-body" id="source-panel">
              <div class="side-group-inner">
                <div class="side-list" id="source-filter" role="group" aria-label="Filter by data source">
                  ${sourcesHtml}
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <div class="side-mobile-footer" id="filter-drawer-footer">
        <button type="button" class="side-apply-btn" id="filter-drawer-apply">View ${escapeHtml(countTokensText)}</button>
      </div>

      <div class="directory-main">
        <div class="dir-cat-bar">
          <button type="button" class="filter-drawer-btn" id="filter-drawer-btn" aria-controls="filter-sidebar" aria-expanded="false">
            ${FILTER_SLIDERS_SVG}
            <span>Filters</span>
            <span class="filter-badge" id="active-filter-badge" hidden>0</span>
          </button>
          <div class="cat-tabs-shell" id="cat-tabs-shell">
            <div class="cat-scroll-fade cat-scroll-fade-prev" id="cat-scroll-fade-prev">
              <button type="button" class="cat-scroll-btn cat-scroll-prev" id="cat-scroll-prev" aria-label="Scroll categories left" tabindex="-1" disabled>
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
            <div class="cat-tabs" id="cat-tabs" role="group" aria-label="Token categories">
              <span class="cat-tab-pill" id="cat-tab-pill" aria-hidden="true"></span>
              ${tabsHtml}
            </div>
            <div class="cat-scroll-fade cat-scroll-fade-next" id="cat-scroll-fade-next">
              <button type="button" class="cat-scroll-btn cat-scroll-next" id="cat-scroll-next" aria-label="Scroll categories right" tabindex="-1" disabled>
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
          </div>
        </div>
        <div class="active-chips" id="active-filter-chips" hidden aria-label="Active filters"></div>

        <main class="table-card">
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th class="col-rank" aria-sort="ascending">
                    <button type="button" class="sort-btn is-sorted" data-sort="rank" data-sort-dir="asc" title="Reset to default rank order"># ${SORT_TRIANGLES_SVG}</button>
                  </th>
                  <th class="col-name" aria-sort="none">
                    <button type="button" class="sort-btn" data-sort="name">Token ${SORT_TRIANGLES_SVG}</button>
                  </th>
                  <th class="col-num col-price" aria-sort="none">
                    <button type="button" class="sort-btn" data-sort="price">Price ${SORT_TRIANGLES_SVG}</button>
                  </th>
                  <th class="col-num col-change" aria-sort="none">
                    <button type="button" class="sort-btn" data-sort="change24h">24h ${SORT_TRIANGLES_SVG}</button>
                  </th>
                  <th class="col-num col-mcap" aria-sort="none">
                    <button type="button" class="sort-btn" data-sort="mcap" title="Market Cap">MCap ${SORT_TRIANGLES_SVG}</button>
                  </th>
                  <th class="col-num col-vol" aria-sort="none">
                    <button type="button" class="sort-btn" data-sort="vol24h" title="24h Volume">${FLAME_ICON_SVG}<span>Vol</span> ${SORT_TRIANGLES_SVG}</button>
                  </th>
                  <th class="col-num col-liq" aria-sort="none">
                    <button type="button" class="sort-btn" data-sort="liq">${LIQUIDITY_ICON_SVG}<span>Liquidity</span> ${SORT_TRIANGLES_SVG}</button>
                  </th>
                  <th class="col-num col-holders" aria-sort="none">
                    <button type="button" class="sort-btn" data-sort="holders">${HOLDERS_ICON_SVG}<span>Holders</span> ${SORT_TRIANGLES_SVG}</button>
                  </th>
                </tr>
              </thead>
              <tbody id="token-tbody">
${rowsHtml}
              </tbody>
            </table>
          </div>
          <div class="empty-state" id="empty-state" ${tokens.length > 0 ? "hidden" : ""}>No tokens match your filter.</div>
          <div class="pager" id="pager" ${remainingInitial > 0 ? "" : "hidden"}>
            <button type="button" class="show-more-btn" id="show-more-btn">Show ${nextBatch} more</button>
          </div>
        </main>
      </div>
    </div>
  </div>

  ${renderSiteFooterHtml(tradeBaseUrl)}
  ${renderCommandPaletteHtml()}

  <script type="application/json" id="directory-data" nonce="${safeNonce}">${clientDataPayload}</script>
  <script nonce="${safeNonce}">
    (() => {
      const dataEl = document.getElementById("directory-data");
      const payload = dataEl && dataEl.textContent ? JSON.parse(dataEl.textContent) : null;
      const allTokens = payload && Array.isArray(payload.tokens) ? payload.tokens : [];
      const pageSize = (payload && payload.pageSize) || 50;
      const sourceCount = (payload && payload.sourceCount) || 1;
      const featuredMint = (payload && payload.featuredMint) || null;
      let catalogDeferred = Boolean(payload && payload.catalogDeferred);
      let userInteracted = false;
      let paletteHandle = null;
      const tickToken = payload && payload.tickToken ? payload.tickToken : "";

      const tbody = document.getElementById("token-tbody");
      const searchInput = document.getElementById("token-search");
      const tabs = Array.from(document.querySelectorAll("[data-tab]"));
      const sourceBtns = Array.from(document.querySelectorAll("[data-source]"));
      const hoursBtns = Array.from(document.querySelectorAll("[data-hours]"));
      const settlementBtns = Array.from(document.querySelectorAll("[data-settlement]"));
      const sortBtns = Array.from(document.querySelectorAll("[data-sort]"));
      const countTokensEl = document.getElementById("count-tokens");
      const issuerPillsEl = document.getElementById("issuer-pills");
      const resetBtn = document.getElementById("filter-reset-btn");
      const activeChipsEl = document.getElementById("active-filter-chips");
      const activeBadgeEl = document.getElementById("active-filter-badge");
      const drawerBtn = document.getElementById("filter-drawer-btn");
      const drawerCloseBtn = document.getElementById("filter-drawer-close");
      const drawerApplyBtn = document.getElementById("filter-drawer-apply");
      const drawerBackdrop = document.getElementById("filter-drawer-backdrop");
      const directoryLayoutEl = document.getElementById("directory-layout");
      const tableScrollEl = document.querySelector(".table-scroll");
      const dirTableEl = tableScrollEl ? tableScrollEl.querySelector("table") : null;
      const syncTableOverflow = () => {
        if (!tableScrollEl || !dirTableEl) return;
        const overflows = dirTableEl.scrollWidth > tableScrollEl.clientWidth + 1;
        tableScrollEl.classList.toggle("is-hscroll", overflows);
      };
      const sidebarEl = document.getElementById("filter-sidebar");
      const hoursSeg = document.querySelector('.side-seg[data-seg="hours"]');
      const settlementSeg = document.querySelector('.side-seg[data-seg="settlement"]');
      const drawerFooterEl = document.getElementById("filter-drawer-footer");
      const emptyState = document.getElementById("empty-state");
      const pager = document.getElementById("pager");
      const showMoreBtn = document.getElementById("show-more-btn");

      const CRYPTO_LISTS = new Set(["majors", "defi", "lsts", "memes", "ai", "depin"]);
      const VALID_SOURCES = new Set([
        ...sourceBtns.map((b) => b.getAttribute("data-source") || "all"),
        "sanctum",
        "sunrise",
        "backpack",
      ]);
      const VALID_HOURS = new Set(["all", "24-7", "weekdays"]);
      const VALID_SETTLEMENTS = new Set(["all", "amm", "mint-redeem"]);
      const SVG_NS = "http://www.w3.org/2000/svg";

      const issuerLogos = (payload && payload.issuerLogos) || {};
      const ISSUER_BRAND_SVGS = (payload && payload.brandSvgs) || {};
      const catTabsShell = document.getElementById("cat-tabs-shell");
      const catTabsWrap = document.getElementById("cat-tabs");
      const catScrollPrev = document.getElementById("cat-scroll-prev");
      const catScrollNext = document.getElementById("cat-scroll-next");
      const catTabPill = document.getElementById("cat-tab-pill");
      const catPillDyn = document.getElementById("cat-pill-dyn");

      function createFilterLogoNode(id, label) {
        const wrap = el("span", "brand-ico-wrap filter-ico-wrap");
        if (Object.prototype.hasOwnProperty.call(ISSUER_BRAND_SVGS, id)) {
          const svgMarkup = ISSUER_BRAND_SVGS[id];
          if (svgMarkup && typeof DOMParser !== "undefined") {
            const doc = new DOMParser().parseFromString(svgMarkup, "image/svg+xml");
            const svgNode = doc.documentElement;
            if (svgNode && svgNode.nodeName.toLowerCase() === "svg" && svgNode.namespaceURI === SVG_NS) {
              wrap.appendChild(document.importNode(svgNode, true));
              return wrap;
            }
          }
        }
        const monoText = String(label || id).replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "?";
        const mono = el("span", "filter-mono", monoText);
        const url = issuerLogos[id];
        if (url && url.startsWith("https://")) {
          const img = el("img", "filter-logo");
          img.src = url;
          img.alt = "";
          img.width = 18;
          img.height = 18;
          img.decoding = "async";
          img.referrerPolicy = "no-referrer";
          img.setAttribute("aria-hidden", "true");
          mono.hidden = true;
          img.addEventListener("load", () => {
            img.hidden = false;
            mono.hidden = true;
          });
          img.addEventListener("error", () => {
            img.hidden = true;
            mono.hidden = false;
          });
          wrap.appendChild(img);
        }
        wrap.appendChild(mono);
        return wrap;
      }

      // Bind fallback handler for SSR filter source logos
      for (const box of document.querySelectorAll("[data-filter-avatar]")) {
        const img = box.querySelector(".filter-logo");
        const mono = box.querySelector(".filter-mono");
        if (img && mono) {
          img.addEventListener("load", () => {
            img.hidden = false;
            mono.hidden = true;
          });
          img.addEventListener("error", () => {
            img.hidden = true;
            mono.hidden = false;
          });
          if (img.loading !== "lazy" && img.complete && img.naturalWidth === 0 && img.currentSrc) {
            img.hidden = true;
            mono.hidden = false;
          }
        }
      }

      let lastPillLeft = -1;
      let lastPillWidth = -1;
      function updateCatPill(activeEl, animate) {
        if (!catTabsWrap || !catTabPill || !catPillDyn || !activeEl) return;
        const left = activeEl.offsetLeft;
        const width = activeEl.offsetWidth;
        if (width <= 0) return;
        if (left === lastPillLeft && width === lastPillWidth && catTabsWrap.classList.contains("has-pill")) {
          return;
        }
        lastPillLeft = left;
        lastPillWidth = width;
        if (!animate) catTabPill.classList.add("no-anim");
        catPillDyn.textContent =
          ".cat-tab-pill { transform: translateX(" + left + "px); width: " + width + "px; opacity: 1; }";
        catTabsWrap.classList.add("has-pill");
        if (!animate) {
          void catTabPill.offsetWidth;
          catTabPill.classList.remove("no-anim");
        }
      }

      function scrollCatTabIntoView(tabEl, smooth) {
        if (!catTabsWrap || !tabEl) return;
        const targetLeft =
          tabEl === tabs[0]
            ? 0
            : Math.max(0, tabEl.offsetLeft - (catTabsWrap.clientWidth - tabEl.offsetWidth) / 2);
        if (smooth) {
          catTabsWrap.scrollTo({ left: targetLeft, behavior: "smooth" });
        } else {
          catTabsWrap.scrollLeft = targetLeft;
        }
      }

      const tabLabels = new Map();
      for (const b of tabs) {
        const id = b.getAttribute("data-tab") || "";
        if (id) tabLabels.set(id, b.textContent || id);
      }
      const sourceLabels = new Map();
      for (const b of sourceBtns) {
        const id = b.getAttribute("data-source") || "";
        const lbl = b.querySelector(".side-opt-label");
        if (id && lbl) sourceLabels.set(id, lbl.textContent || id);
      }

      let activeTab = "all";
      let activeIssuer = "all";
      let activeSource = "all";
      let activeHours = "all";
      let activeSettlement = "all";
      let issuersExpanded = false;
      let sortKey = "default";
      let sortDir = "desc";
      let visibleLimit = pageSize;
      let filteredTokens = allTokens.slice();

      const SUBS = ["\u2080","\u2081","\u2082","\u2083","\u2084","\u2085","\u2086","\u2087","\u2088","\u2089"];
      function fmtPrice(v) {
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

      function fmtPct(v) {
        if (typeof v !== "number" || !Number.isFinite(v)) return { text: "\u2014", tone: "flat" };
        const a = Math.abs(v);
        if (a < 0.005) return { text: "0.00%", tone: "flat" };
        const s = a >= 100 ? a.toFixed(1) : a.toFixed(2);
        if (v > 0) return { text: "\u25b2 " + s + "%", tone: "pos" };
        if (v < 0) return { text: "\u25bc " + s + "%", tone: "neg" };
        return { text: "0.00%", tone: "flat" };
      }

      function fmtCompactUsd(v) {
        if (typeof v !== "number" || !Number.isFinite(v)) return "\u2014";
        const a = Math.abs(v);
        const sign = v < 0 ? "-" : "";
        if (a >= 1e12) return sign + "$" + (a / 1e12).toFixed(2) + "T";
        if (a >= 1e9) return sign + "$" + (a / 1e9).toFixed(2) + "B";
        if (a >= 1e6) return sign + "$" + (a / 1e6).toFixed(2) + "M";
        if (a >= 1e3) return sign + "$" + (a / 1e3).toFixed(1) + "K";
        return sign + "$" + a.toFixed(a < 10 ? 2 : 0);
      }

      function fmtCompactCount(v) {
        if (typeof v !== "number" || !Number.isFinite(v)) return "\u2014";
        const a = Math.abs(v);
        const sign = v < 0 ? "-" : "";
        if (a >= 1e12) return sign + (a / 1e12).toFixed(2) + "T";
        if (a >= 1e9) return sign + (a / 1e9).toFixed(2) + "B";
        if (a >= 1e6) return sign + (a / 1e6).toFixed(2) + "M";
        if (a >= 1e3) return sign + (a / 1e3).toFixed(1) + "K";
        return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
      }

      function cmpNum(a, b, dir) {
        const aOk = typeof a === "number" && Number.isFinite(a);
        const bOk = typeof b === "number" && Number.isFinite(b);
        if (aOk && bOk) return dir === "asc" ? a - b : b - a;
        if (aOk) return -1;
        if (bOk) return 1;
        return 0;
      }

      function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
      }

      function createSparklineNode(points, tone) {
        if (!Array.isArray(points) || points.length < 2) {
          return null;
        }
        // Exact 1:1 mirror of apps/web Explore TokenList physical pitch (255x44 / 60x16 @ 0.52)
        const cols = 60;
        const rows = 16;
        const scale = 0.52;
        const nLevels = 8;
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
        const at = (f) => {
          const pos = f * (smooth.length - 1);
          const idx = Math.floor(pos);
          const a = smooth[idx];
          const b = smooth[Math.min(idx + 1, smooth.length - 1)];
          return a + (b - a) * (pos - idx);
        };
        const pitchY = 100 / rows;
        const levels = Array.from({ length: nLevels }, () => "");
        let endX = 0;
        let endY = 50;
        for (let c = 0; c < cols; c += 1) {
          const x = Math.round(((c + 0.5) / cols) * 300);
          const lineY = 10 + (1 - (at(c / (cols - 1)) - lo) / span) * 62;
          const first = Math.max(0, Math.min(rows - 1, Math.ceil((lineY - pitchY / 2) / pitchY - 0.5)));
          for (let r = first; r < rows; r += 1) {
            const y = Math.round((r + 0.5) * pitchY);
            const depth = (r - first - 1) / Math.max(1, rows - 2 - first);
            const lvl = r === first ? 0 : 1 + Math.min(nLevels - 2, Math.floor(depth * (nLevels - 1)));
            levels[lvl] += "M" + x + " " + y + "h0";
          }
          if (c === cols - 1) {
            endX = x;
            endY = Math.round((first + 0.5) * pitchY);
          }
        }
        const color = tone === "neg" ? "var(--chart-down)" : "var(--chart-up)";
        const svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("class", "row-spark-svg");
        svg.setAttribute("viewBox", "0 0 300 100");
        svg.setAttribute("width", "255");
        svg.setAttribute("height", "44");
        svg.setAttribute("preserveAspectRatio", "none");
        svg.setAttribute("fill", "none");
        svg.setAttribute("aria-hidden", "true");
        for (let i = 0; i < nLevels; i += 1) {
          if (!levels[i]) continue;
          const p = document.createElementNS(SVG_NS, "path");
          p.setAttribute("d", levels[i]);
          p.setAttribute("fill", "none");
          p.setAttribute("stroke", color);
          p.setAttribute("stroke-width", String(Math.round((4.4 - (3 * i) / (nLevels - 1)) * scale * 100) / 100));
          const op = i === 0 ? 1 : Math.round((0.34 - (0.29 * (i - 1)) / (nLevels - 2)) * 100) / 100;
          p.setAttribute("stroke-opacity", String(op));
          p.setAttribute("stroke-linecap", "round");
          p.setAttribute("vector-effect", "non-scaling-stroke");
          svg.appendChild(p);
        }
        const halo = document.createElementNS(SVG_NS, "path");
        halo.setAttribute("d", "M" + endX + " " + endY + "h0");
        halo.setAttribute("fill", "none");
        halo.setAttribute("stroke", color);
        halo.setAttribute("stroke-width", String(Math.round(13 * scale * 100) / 100));
        halo.setAttribute("stroke-opacity", "0.22");
        halo.setAttribute("stroke-linecap", "round");
        halo.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(halo);
        const core = document.createElementNS(SVG_NS, "path");
        core.setAttribute("d", "M" + endX + " " + endY + "h0");
        core.setAttribute("fill", "none");
        core.setAttribute("stroke", color);
        core.setAttribute("stroke-width", String(Math.round(6.5 * scale * 100) / 100));
        core.setAttribute("stroke-linecap", "round");
        core.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(core);
        return svg;
      }

      function buildRowNode(t, rowIdx, totalCount) {
        const detailHref = "/token/" + encodeURIComponent(t.m);
        const tr = el("tr", "dir-row");
        tr.setAttribute("data-href", detailHref);
        tr.setAttribute("data-mint", t.m);

        const rankNum = sortKey === "rank" && sortDir === "desc" ? totalCount - rowIdx : rowIdx + 1;
        tr.appendChild(el("td", "col-rank tnum", String(rankNum)));

        const ch = fmtPct(t.c24);
        const tdName = el("td", "col-name");
        const link = el("a", "row-token-link");
        link.href = detailHref;

        const lead = el("span", "row-token-lead");
        const avatar = el("span", "tok-avatar");
        const mono = el("span", "tok-mono", t.s.slice(0, 2).toUpperCase());
        if (t.lg) {
          const img = el("img", "tok-img");
          img.src = t.lg;
          img.alt = t.s + " icon";
          img.width = 32;
          img.height = 32;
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
        lead.appendChild(avatar);
        link.appendChild(lead);

        const hasSparkData = Array.isArray(t.sp) && t.sp.length >= 2;
        if (hasSparkData) {
          if (rowIdx < 12) {
            const sparkNode = createSparklineNode(t.sp, ch.tone);
            if (sparkNode) link.appendChild(sparkNode);
          } else {
            const lazySvg = document.createElementNS(SVG_NS, "svg");
            lazySvg.setAttribute("class", "row-spark-svg");
            lazySvg.setAttribute("viewBox", "0 0 300 100");
            lazySvg.setAttribute("width", "255");
            lazySvg.setAttribute("height", "44");
            lazySvg.setAttribute("preserveAspectRatio", "none");
            lazySvg.setAttribute("fill", "none");
            lazySvg.setAttribute("aria-hidden", "true");
            lazySvg.setAttribute("data-lazy-spark", "1");
            link.appendChild(lazySvg);
          }
        }

        const idWrap = el("span", hasSparkData ? "row-token-id over-spark" : "row-token-id");
        const symLine = el("span", "row-sym-line");
        symLine.appendChild(el("span", "row-sym-primary", t.s));
        if (t.a === "flagged") {
          const fl = el("span", "flag-pill", "Caution");
          fl.title = "Operator advisory flagged";
          symLine.appendChild(fl);
        }
        if (t.th === "wd") {
          const mh = el("span", "market-hours-pill", "Weekdays");
          mh.title = "Traditional equity and commodity market hours (Mon-Fri; primary liquidity pauses on weekends)";
          symLine.appendChild(mh);
        }
        idWrap.appendChild(symLine);
        const nameSub = el("span", "row-name-sub", t.n);
        nameSub.title = t.n;
        idWrap.appendChild(nameSub);
        link.appendChild(idWrap);
        tdName.appendChild(link);
        tr.appendChild(tdName);

        tr.appendChild(el("td", "col-num col-price tnum", fmtPrice(t.pr)));
        tr.appendChild(el("td", "col-num col-change tnum tone-" + ch.tone, ch.text));
        tr.appendChild(el("td", "col-num col-mcap tnum", fmtCompactUsd(t.mc)));
        tr.appendChild(el("td", "col-num col-vol tnum", fmtCompactUsd(t.v24)));
        const tdLiq = el("td", "col-num col-liq tnum");
        if ((t.lq === null || t.lq === 0) && t.sm === "mr") {
          const mrSpan = el("span", "liq-mr", "Mint/Redeem");
          mrSpan.title = "Primary issuer mint and redeem settlement (no AMM pool)";
          tdLiq.appendChild(mrSpan);
        } else {
          tdLiq.textContent = fmtCompactUsd(t.lq);
        }
        tr.appendChild(tdLiq);
        tr.appendChild(el("td", "col-num col-holders tnum", fmtCompactCount(t.hd)));

        return tr;
      }

      function matchesTab(t, tab) {
        if (tab === "all") return true;
        if (tab === "crypto") return t.l.some((id) => CRYPTO_LISTS.has(id));
        if (tab === "currencies") return t.l.includes("stablecoins");
        if (tab === "launchpads") return t.lp === 1;
        if (tab === "commodities") return t.cm === 1;
        if (tab === "ai-depin") return t.l.includes("ai") || t.l.includes("depin");
        if (tab === "trending") return typeof t.v24 === "number" || typeof t.c24 === "number";
        return t.l.includes(tab);
      }

      const tokenByMint = new Map();
      for (const t of allTokens) {
        tokenByMint.set(t.m, t);
      }

      function resolveSparkColor(token) {
        const tone = fmtPct(token.c24).tone;
        if (tone === "neg") return "var(--chart-down)";
        if (tone === "pos") return "var(--chart-up)";
        if (Array.isArray(token.sp) && token.sp.length >= 2 && token.sp[token.sp.length - 1] < token.sp[0]) {
          return "var(--chart-down)";
        }
        return "var(--chart-up)";
      }

      // --- Left-to-right sliding-dot chart reveal animations ---
      const prefersReducedMotion =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const pageBootMs = typeof performance !== "undefined" ? performance.now() : Date.now();
      let revealClipSeq = 0;
      const activeSparkReveals = new WeakMap();
      const activeRevealTasks = new Set();
      let sparkRevealRafId = null;
      const revealedRowMints = new Set();

      function tickAllSparkReveals(nowTs) {
        sparkRevealRafId = null;
        const nowVal = typeof nowTs === "number"
          ? nowTs
          : (typeof performance !== "undefined" ? performance.now() : Date.now());
        for (const task of Array.from(activeRevealTasks)) {
          task(nowVal);
        }
        if (activeRevealTasks.size > 0 && typeof requestAnimationFrame === "function") {
          sparkRevealRafId = requestAnimationFrame(tickAllSparkReveals);
        }
      }

      function scheduleSparkRevealTick() {
        if (sparkRevealRafId === null && activeRevealTasks.size > 0 && typeof requestAnimationFrame === "function") {
          sparkRevealRafId = requestAnimationFrame(tickAllSparkReveals);
        }
      }

      function finishSparkReveal(svg) {
        if (!svg) return;
        const state = activeSparkReveals.get(svg);
        if (state) state.finish();
      }

      function prepareSparkRevealDom(svg, color, scale) {
        if (!svg) return null;
        finishSparkReveal(svg);
        const paths = Array.from(svg.children).filter((ch) => {
          if (ch.tagName.toLowerCase() !== "path") return false;
          return (
            !ch.classList.contains("spark-scrub-halo") &&
            !ch.classList.contains("spark-scrub-core") &&
            !ch.classList.contains("spark-reveal-halo") &&
            !ch.classList.contains("spark-reveal-core")
          );
        });
        if (paths.length === 0) return null;

        revealClipSeq += 1;
        const clipId = "spark-reveal-" + revealClipSeq;
        const defs = document.createElementNS(SVG_NS, "defs");
        defs.setAttribute("data-reveal-defs", "1");
        const clipPath = document.createElementNS(SVG_NS, "clipPath");
        clipPath.setAttribute("id", clipId);
        const rect = document.createElementNS(SVG_NS, "rect");
        rect.setAttribute("x", "0");
        rect.setAttribute("y", "-14");
        rect.setAttribute("width", "0");
        rect.setAttribute("height", "128");
        clipPath.appendChild(rect);
        defs.appendChild(clipPath);

        const group = document.createElementNS(SVG_NS, "g");
        group.setAttribute("data-reveal-group", "1");
        group.setAttribute("clip-path", "url(#" + clipId + ")");
        for (const p of paths) {
          group.appendChild(p);
        }

        const dotGroup = document.createElementNS(SVG_NS, "g");
        dotGroup.setAttribute("class", "spark-reveal-dot");
        dotGroup.setAttribute("hidden", "");

        const halo = document.createElementNS(SVG_NS, "path");
        halo.setAttribute("class", "spark-reveal-halo");
        halo.setAttribute("d", "M0 0h0");
        halo.setAttribute("fill", "none");
        halo.setAttribute("stroke", color);
        halo.setAttribute("stroke-width", String(Math.round(15 * scale * 100) / 100));
        halo.setAttribute("stroke-opacity", "0.32");
        halo.setAttribute("stroke-linecap", "round");
        halo.setAttribute("vector-effect", "non-scaling-stroke");

        const core = document.createElementNS(SVG_NS, "path");
        core.setAttribute("class", "spark-reveal-core");
        core.setAttribute("d", "M0 0h0");
        core.setAttribute("fill", "none");
        core.setAttribute("stroke", color);
        core.setAttribute("stroke-width", String(Math.round(7.5 * scale * 100) / 100));
        core.setAttribute("stroke-linecap", "round");
        core.setAttribute("vector-effect", "non-scaling-stroke");

        dotGroup.appendChild(halo);
        dotGroup.appendChild(core);

        svg.insertBefore(group, svg.firstChild);
        svg.insertBefore(defs, group);
        svg.appendChild(dotGroup);

        const state = {
          done: false,
          started: false,
          taskFn: null,
          timerId: null,
          rect,
          dotGroup,
          halo,
          core,
          finish() {
            if (state.done) return;
            state.done = true;
            if (state.timerId !== null) {
              clearTimeout(state.timerId);
              state.timerId = null;
            }
            if (state.taskFn) {
              activeRevealTasks.delete(state.taskFn);
              state.taskFn = null;
            }
            if (activeRevealTasks.size === 0 && sparkRevealRafId !== null && typeof cancelAnimationFrame === "function") {
              cancelAnimationFrame(sparkRevealRafId);
              sparkRevealRafId = null;
            }
            if (group.parentNode === svg) {
              while (group.firstChild) {
                svg.insertBefore(group.firstChild, group);
              }
              svg.removeChild(group);
            }
            if (defs.parentNode === svg) svg.removeChild(defs);
            if (dotGroup.parentNode === svg) svg.removeChild(dotGroup);
            activeSparkReveals.delete(svg);
          },
        };
        activeSparkReveals.set(svg, state);
        return state;
      }

      function animateDotSparkReveal(svg, points, color, cols, rows, scale, delayMs, durationMs) {
        if (prefersReducedMotion || !svg || !Array.isArray(points) || points.length < 2) {
          return;
        }
        const state = activeSparkReveals.get(svg) || prepareSparkRevealDom(svg, color, scale);
        if (!state || state.done || state.started) return;
        state.started = true;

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
        const lastVal = smooth[smooth.length - 1];
        const endLineY = 10 + (1 - (lastVal - lo) / span) * 62;
        const endFirst = Math.max(0, Math.min(rows - 1, Math.ceil((endLineY - pitchY / 2) / pitchY - 0.5)));
        const endX = Math.round((((cols - 0.5) / cols) * 300) * 10) / 10;
        const endY = Math.round(((endFirst + 0.5) * pitchY) * 10) / 10;

        const startSweep = () => {
          if (state.done) return;
          state.timerId = null;
          if (typeof requestAnimationFrame !== "function") {
            state.finish();
            return;
          }
          const startTs = typeof performance !== "undefined" ? performance.now() : Date.now();
          let shown = false;
          const tick = (nowVal) => {
            if (state.done) return;
            const t = Math.min(1, Math.max(0, (nowVal - startTs) / durationMs));
            const ease = 1 - Math.pow(1 - t, 1.75);
            let x = endX;
            let y = endY;
            if (t < 1) {
              const colF = ease * (cols - 1);
              x = Math.round((((colF + 0.5) / cols) * 300) * 10) / 10;
              const pos = ease * (smooth.length - 1);
              const idx = Math.floor(pos);
              const a = smooth[idx];
              const b = smooth[Math.min(idx + 1, smooth.length - 1)];
              const val = a + (b - a) * (pos - idx);
              const lineY = 10 + (1 - (val - lo) / span) * 62;
              y = Math.round(Math.max(pitchY * 0.5, Math.min(100 - pitchY * 0.5, lineY)) * 10) / 10;
            }
            const clipW = t >= 1 ? 308 : Math.min(308, Math.max(0, x + 2));
            state.rect.setAttribute("width", String(clipW));
            if (!shown) {
              state.dotGroup.removeAttribute("hidden");
              shown = true;
            }
            state.dotGroup.setAttribute("transform", "translate(" + x + " " + y + ")");
            if (t >= 1) {
              state.finish();
            }
          };
          state.taskFn = tick;
          activeRevealTasks.add(tick);
          scheduleSparkRevealTick();
        };

        if (delayMs > 0) {
          state.timerId = setTimeout(startSweep, delayMs);
        } else {
          startSweep();
        }
      }

      const rowChartObserver =
        !prefersReducedMotion && typeof IntersectionObserver !== "undefined"
          ? new IntersectionObserver(
              (entries) => {
                const visible = entries
                  .filter((e) => e.isIntersecting)
                  .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
                if (visible.length === 0) return;
                const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
                const isInitialWindow = nowMs - pageBootMs < 1100;
                for (let i = 0; i < visible.length; i += 1) {
                  const row = visible[i].target;
                  rowChartObserver.unobserve(row);
                  const mint = row.getAttribute("data-mint");
                  if (!mint || revealedRowMints.has(mint)) continue;
                  revealedRowMints.add(mint);
                  const token = tokenByMint.get(mint);
                  const svg = row.querySelector(".row-spark-svg");
                  if (!token || !svg || !Array.isArray(token.sp) || token.sp.length < 2) continue;
                  hydrateLazySparkSvg(svg, token);
                  const delay = isInitialWindow
                    ? 220 + Math.min(i, 6) * 55
                    : Math.min(i, 6) * 45;
                  animateDotSparkReveal(svg, token.sp, resolveSparkColor(token), 60, 16, 0.52, delay, 950);
                }
              },
              { rootMargin: "0px 0px -16px 0px", threshold: 0.12 },
            )
          : null;

      function hydrateLazySparkSvg(svg, token) {
        if (!svg || svg.getAttribute("data-lazy-spark") !== "1") return;
        svg.removeAttribute("data-lazy-spark");
        const built = createSparklineNode(token.sp, fmtPct(token.c24).tone);
        if (!built) return;
        while (built.firstChild) svg.appendChild(built.firstChild);
      }

      function hydrateAllLazySparksIdle() {
        if (!tbody) return;
        for (const row of tbody.querySelectorAll("tr.dir-row[data-mint]")) {
          const svg = row.querySelector('.row-spark-svg[data-lazy-spark="1"]');
          if (!svg) continue;
          const token = tokenByMint.get(row.getAttribute("data-mint"));
          if (token) hydrateLazySparkSvg(svg, token);
        }
      }

      function observeDirectoryRowCharts() {
        if (!tbody) return;
        if (prefersReducedMotion || !rowChartObserver) {
          if (typeof requestIdleCallback === "function") {
            requestIdleCallback(hydrateAllLazySparksIdle, { timeout: 600 });
          } else {
            window.setTimeout(hydrateAllLazySparksIdle, 60);
          }
          return;
        }
        const rows = tbody.querySelectorAll("tr.dir-row[data-mint]");
        for (const row of rows) {
          const mint = row.getAttribute("data-mint");
          if (!mint || revealedRowMints.has(mint)) continue;
          const svg = row.querySelector(".row-spark-svg");
          const token = tokenByMint.get(mint);
          if (!svg || !token || !Array.isArray(token.sp) || token.sp.length < 2) continue;
          if (!activeSparkReveals.has(svg) && svg.getAttribute("data-lazy-spark") !== "1") {
            prepareSparkRevealDom(svg, resolveSparkColor(token), 0.52);
          }
          rowChartObserver.observe(row);
        }
      }

      function renderRows() {
        if (!tbody) return;
        if (rowChartObserver) rowChartObserver.disconnect();
        for (const oldSvg of tbody.querySelectorAll(".row-spark-svg")) {
          finishSparkReveal(oldSvg);
        }
        const slice = filteredTokens.slice(0, visibleLimit);
        const frag = document.createDocumentFragment();
        const totalFiltered = filteredTokens.length;
        for (let i = 0; i < slice.length; i += 1) {
          frag.appendChild(buildRowNode(slice[i], i, totalFiltered));
        }
        tbody.replaceChildren(frag);
        observeDirectoryRowCharts();

        if (countTokensEl) {
          const total = filteredTokens.length;
          countTokensEl.textContent =
            total.toLocaleString("en-US") +
            (total === 1 ? " token" : " tokens");
        }
        if (emptyState) {
          emptyState.hidden = filteredTokens.length > 0;
        }
        const remaining = Math.max(0, filteredTokens.length - slice.length);
        if (pager) {
          pager.hidden = remaining === 0;
        }
        if (showMoreBtn && remaining > 0) {
          const batch = Math.min(pageSize, remaining);
          showMoreBtn.textContent = "Show " + batch + " more";
        }
        syncTableOverflow();
      }

      function syncSortIndicators() {
        for (const btn of sortBtns) {
          const key = btn.getAttribute("data-sort");
          const isRankDefault = key === "rank" && sortKey === "default";
          const active = key === sortKey || isRankDefault;
          const th = btn.closest("th");
          btn.classList.toggle("is-sorted", active);
          if (isRankDefault) {
            btn.setAttribute("data-sort-dir", "asc");
            if (th) th.setAttribute("aria-sort", "ascending");
          } else if (active) {
            btn.setAttribute("data-sort-dir", sortDir);
            if (th) th.setAttribute("aria-sort", sortDir === "asc" ? "ascending" : "descending");
          } else {
            btn.removeAttribute("data-sort-dir");
            if (th) th.setAttribute("aria-sort", "none");
          }
        }
      }

      function matchesHours(t, hrs) {
        if (hrs === "all") return true;
        if (hrs === "weekdays") return t.th === "wd";
        if (hrs === "24-7") return t.th !== "wd";
        return true;
      }

      function matchesSettlement(t, st) {
        if (st === "all") return true;
        if (st === "mint-redeem") return t.sm === "mr";
        if (st === "amm") return t.sm !== "mr";
        return true;
      }

      function matchesSource(t, src) {
        if (src === "all") return true;
        return Array.isArray(t.src) && t.src.includes(src);
      }

      function matchesSearch(t, q) {
        if (!q) return true;
        return (
          t.s.toLowerCase().includes(q) ||
          t.n.toLowerCase().includes(q) ||
          t.m.toLowerCase().includes(q)
        );
      }

      function setDrawerOpen(open) {
        if (sidebarEl) {
          sidebarEl.classList.toggle("is-open", open);
          if (window.innerWidth <= 1080) sidebarEl.inert = !open;
        }
        if (drawerBackdrop) drawerBackdrop.classList.toggle("is-open", open);
        if (drawerFooterEl) {
          drawerFooterEl.classList.toggle("is-open", open);
          if (window.innerWidth <= 1080) drawerFooterEl.inert = !open;
        }
        if (drawerBtn) drawerBtn.setAttribute("aria-expanded", open ? "true" : "false");
        document.body.classList.toggle("drawer-open", open);
      }

      function resetAllFilters() {
        userInteracted = true;
        const tabChanged = activeTab !== "all";
        activeTab = "all";
        activeIssuer = "all";
        activeSource = "all";
        activeHours = "all";
        activeSettlement = "all";
        syncFilterButtonStates(tabChanged);
        if (tabChanged && tabs[0]) scrollCatTabIntoView(tabs[0], true);
        syncUrlState();
        recompute(true);
      }

      function syncFilterButtonStates(animatePill) {
        let activeTabEl = null;
        for (const b of tabs) {
          const isAct = b.getAttribute("data-tab") === activeTab;
          b.classList.toggle("is-active", isAct);
          b.setAttribute("aria-pressed", isAct ? "true" : "false");
          if (isAct) activeTabEl = b;
        }
        if (activeTabEl) {
          updateCatPill(activeTabEl, Boolean(animatePill));
        }
        for (const b of sourceBtns) {
          const isAct = b.getAttribute("data-source") === activeSource;
          b.classList.toggle("is-active", isAct);
          b.setAttribute("aria-pressed", isAct ? "true" : "false");
        }
        for (const b of hoursBtns) {
          const isAct = b.getAttribute("data-hours") === activeHours;
          b.classList.toggle("is-active", isAct);
          b.setAttribute("aria-pressed", isAct ? "true" : "false");
        }
        if (hoursSeg) {
          hoursSeg.setAttribute("data-active-idx", activeHours === "24-7" ? "1" : activeHours === "weekdays" ? "2" : "0");
        }
        for (const b of settlementBtns) {
          const isAct = b.getAttribute("data-settlement") === activeSettlement;
          b.classList.toggle("is-active", isAct);
          b.setAttribute("aria-pressed", isAct ? "true" : "false");
        }
        if (settlementSeg) {
          settlementSeg.setAttribute("data-active-idx", activeSettlement === "amm" ? "1" : activeSettlement === "mint-redeem" ? "2" : "0");
        }
      }

      function renderSidebarCounts(q) {
        const tabCounts = new Map();
        const srcCounts = new Map();
        for (const t of allTokens) {
          if (!matchesSearch(t, q)) continue;
          const okH = matchesHours(t, activeHours);
          const okSt = matchesSettlement(t, activeSettlement);
          const okIss = activeIssuer === "all" || t.is === activeIssuer;
          const okSrc = matchesSource(t, activeSource);
          if (okH && okSt && okIss && okSrc) {
            for (const b of tabs) {
              const id = b.getAttribute("data-tab") || "all";
              if (matchesTab(t, id)) tabCounts.set(id, (tabCounts.get(id) || 0) + 1);
            }
          }
          if (okH && okSt && okIss && matchesTab(t, activeTab)) {
            srcCounts.set("all", (srcCounts.get("all") || 0) + 1);
            if (Array.isArray(t.src)) {
              for (const s of t.src) srcCounts.set(s, (srcCounts.get(s) || 0) + 1);
            }
          }
        }
        for (const b of tabs) {
          const id = b.getAttribute("data-tab") || "all";
          const cEl = b.querySelector("[data-tab-count]");
          if (cEl) cEl.textContent = (tabCounts.get(id) || 0).toLocaleString("en-US");
        }
        for (const b of sourceBtns) {
          const id = b.getAttribute("data-source") || "all";
          const cEl = b.querySelector("[data-source-count]");
          if (cEl) cEl.textContent = (srcCounts.get(id) || 0).toLocaleString("en-US");
        }
      }

      function renderActiveChips(issuerNames) {
        const chips = [];
        if (activeTab !== "all") {
          chips.push({ label: tabLabels.get(activeTab) || activeTab, clear: () => { activeTab = "all"; } });
        }
        if (activeHours !== "all") {
          chips.push({ label: activeHours === "weekdays" ? "Weekdays" : "24/7", clear: () => { activeHours = "all"; } });
        }
        if (activeSettlement !== "all") {
          chips.push({ label: activeSettlement === "mint-redeem" ? "Mint/Redeem" : "AMM", clear: () => { activeSettlement = "all"; } });
        }
        if (activeIssuer !== "all") {
          chips.push({ label: issuerNames.get(activeIssuer) || activeIssuer, clear: () => { activeIssuer = "all"; } });
        }
        if (activeSource !== "all") {
          chips.push({ label: sourceLabels.get(activeSource) || activeSource, clear: () => { activeSource = "all"; } });
        }
        if (resetBtn) resetBtn.hidden = chips.length === 0;
        if (activeBadgeEl) {
          activeBadgeEl.hidden = chips.length === 0;
          activeBadgeEl.textContent = String(chips.length);
        }
        if (!activeChipsEl) return;
        if (chips.length === 0) {
          activeChipsEl.hidden = true;
          activeChipsEl.replaceChildren();
          return;
        }
        activeChipsEl.hidden = false;
        const frag = document.createDocumentFragment();
        for (const ch of chips) {
          const btn = el("button", "active-chip");
          btn.type = "button";
          btn.appendChild(el("span", "", ch.label));
          btn.appendChild(el("span", "active-chip-x", "\u00d7"));
          btn.addEventListener("click", () => {
            userInteracted = true;
            const prevTab = activeTab;
            ch.clear();
            const tabChanged = activeTab !== prevTab;
            syncFilterButtonStates(tabChanged);
            if (tabChanged) {
              const nextTabEl = tabs.find((b) => b.getAttribute("data-tab") === activeTab) || tabs[0];
              if (nextTabEl) scrollCatTabIntoView(nextTabEl, true);
            }
            syncUrlState();
            recompute(true);
          });
          frag.appendChild(btn);
        }
        if (chips.length >= 2) {
          const clr = el("button", "active-clear-link", "Clear all");
          clr.type = "button";
          clr.addEventListener("click", resetAllFilters);
          frag.appendChild(clr);
        }
        activeChipsEl.replaceChildren(frag);
      }

      function renderIssuerPills(q) {
        const counts = new Map();
        const names = new Map();
        let poolTotal = 0;
        for (const t of allTokens) {
          if (!matchesSearch(t, q)) continue;
          if (!matchesTab(t, activeTab)) continue;
          if (!matchesHours(t, activeHours)) continue;
          if (!matchesSettlement(t, activeSettlement)) continue;
          if (!matchesSource(t, activeSource)) continue;
          poolTotal += 1;
          if (t.is && t.isn) {
            counts.set(t.is, (counts.get(t.is) || 0) + 1);
            if (!names.has(t.is)) names.set(t.is, t.isn);
          }
        }
        if (activeIssuer !== "all" && !names.has(activeIssuer)) {
          const fallbackTok = allTokens.find((t) => t.is === activeIssuer);
          if (fallbackTok && fallbackTok.isn) names.set(activeIssuer, fallbackTok.isn);
        }
        if (!issuerPillsEl) return names;

        const allRanked = Array.from(counts.entries()).sort(
          (a, b) => b[1] - a[1] || String(names.get(a[0])).localeCompare(String(names.get(b[0]))),
        );
        const LIMIT = 10;
        const shown = issuersExpanded ? allRanked : allRanked.slice(0, LIMIT);
        if (activeIssuer !== "all" && !shown.some(([id]) => id === activeIssuer)) {
          shown.unshift([activeIssuer, counts.get(activeIssuer) || 0]);
        }

        const frag = document.createDocumentFragment();
        const allBtn = el("button", activeIssuer === "all" ? "side-opt is-active" : "side-opt");
        allBtn.type = "button";
        allBtn.setAttribute("aria-pressed", activeIssuer === "all" ? "true" : "false");
        allBtn.appendChild(createFilterLogoNode("all", "All"));
        allBtn.appendChild(el("span", "side-opt-label", "All Issuers"));
        allBtn.appendChild(el("span", "side-opt-count tnum", poolTotal.toLocaleString("en-US")));
        allBtn.addEventListener("click", () => {
          userInteracted = true;
          activeIssuer = "all";
          syncUrlState();
          recompute(true);
        });
        frag.appendChild(allBtn);

        for (const [id, count] of shown) {
          const isAct = activeIssuer === id;
          const label = names.get(id) || id;
          const btn = el("button", isAct ? "side-opt is-active" : "side-opt");
          btn.type = "button";
          btn.setAttribute("aria-pressed", isAct ? "true" : "false");
          btn.appendChild(createFilterLogoNode(id, label));
          btn.appendChild(el("span", "side-opt-label", label));
          btn.appendChild(el("span", "side-opt-count tnum", count.toLocaleString("en-US")));
          btn.addEventListener("click", () => {
            userInteracted = true;
            activeIssuer = activeIssuer === id ? "all" : id;
            syncUrlState();
            recompute(true);
          });
          frag.appendChild(btn);
        }

        if (allRanked.length > LIMIT) {
          const moreBtn = el(
            "button",
            "side-more-btn",
            issuersExpanded ? "Show fewer" : "Show all (" + allRanked.length + ")",
          );
          moreBtn.type = "button";
          moreBtn.addEventListener("click", () => {
            issuersExpanded = !issuersExpanded;
            renderIssuerPills(q);
          });
          frag.appendChild(moreBtn);
        }
        issuerPillsEl.replaceChildren(frag);
        return names;
      }

      function recompute(resetPage) {
        if (resetPage) visibleLimit = pageSize;
        revealedRowMints.clear();
        const q = (searchInput && searchInput.value ? searchInput.value : "").trim().toLowerCase();

        renderSidebarCounts(q);
        const issuerNames = renderIssuerPills(q);
        renderActiveChips(issuerNames);

        filteredTokens = allTokens.filter((t) => {
          if (!matchesTab(t, activeTab)) return false;
          if (!matchesHours(t, activeHours)) return false;
          if (!matchesSettlement(t, activeSettlement)) return false;
          if (activeIssuer !== "all" && t.is !== activeIssuer) return false;
          if (!matchesSource(t, activeSource)) return false;
          return matchesSearch(t, q);
        });

        if (sortKey === "rank") {
          if (activeTab === "trending") {
            filteredTokens.sort((a, b) => {
              if (featuredMint && a.m === featuredMint && b.m !== featuredMint) return -1;
              if (featuredMint && b.m === featuredMint && a.m !== featuredMint) return 1;
              return cmpNum(a.v24, b.v24, "desc") || cmpNum(a.c24, b.c24, "desc");
            });
          }
          if (sortDir === "desc") {
            filteredTokens.reverse();
          }
        } else if (sortKey === "name") {
          filteredTokens.sort((a, b) => {
            const diff = a.s.localeCompare(b.s, "en", { sensitivity: "base" });
            return sortDir === "asc" ? diff : -diff;
          });
        } else if (sortKey === "price") {
          filteredTokens.sort((a, b) => cmpNum(a.pr, b.pr, sortDir));
        } else if (sortKey === "change24h") {
          filteredTokens.sort((a, b) => cmpNum(a.c24, b.c24, sortDir));
        } else if (sortKey === "mcap") {
          filteredTokens.sort((a, b) => cmpNum(a.mc, b.mc, sortDir));
        } else if (sortKey === "vol24h") {
          filteredTokens.sort((a, b) => cmpNum(a.v24, b.v24, sortDir));
        } else if (sortKey === "liq") {
          filteredTokens.sort((a, b) => cmpNum(a.lq, b.lq, sortDir));
        } else if (sortKey === "holders") {
          filteredTokens.sort((a, b) => cmpNum(a.hd, b.hd, sortDir));
        } else if (activeTab === "trending") {
          filteredTokens.sort((a, b) => {
            if (featuredMint && a.m === featuredMint && b.m !== featuredMint) return -1;
            if (featuredMint && b.m === featuredMint && a.m !== featuredMint) return 1;
            return cmpNum(a.v24, b.v24, "desc") || cmpNum(a.c24, b.c24, "desc");
          });
        }

        if (drawerApplyBtn) {
          const total = filteredTokens.length;
          drawerApplyBtn.textContent =
            "View " + total.toLocaleString("en-US") + (total === 1 ? " token" : " tokens");
        }
        syncSortIndicators();
        renderRows();
      }

      const VALID_TABS = new Set(tabs.map((t) => t.getAttribute("data-tab") || ""));
      const VALID_SORTS = new Set(["rank", "name", "price", "change24h", "mcap", "vol24h", "liq", "holders"]);

      function syncUrlState() {
        try {
          const params = new URLSearchParams(window.location.search);
          if (activeTab !== "all") params.set("tab", activeTab);
          else params.delete("tab");
          if (activeHours !== "all") params.set("hours", activeHours);
          else params.delete("hours");
          if (activeSettlement !== "all") params.set("settlement", activeSettlement);
          else params.delete("settlement");
          if (activeIssuer !== "all") params.set("issuer", activeIssuer);
          else params.delete("issuer");
          if (activeSource !== "all") params.set("source", activeSource);
          else params.delete("source");
          if (sortKey !== "default") {
            params.set("sort", sortKey);
            params.set("dir", sortDir);
          } else {
            params.delete("sort");
            params.delete("dir");
          }
          params.delete("verified");
          const qs = params.toString();
          const nextUrl = window.location.pathname + (qs ? "?" + qs : "");
          window.history.replaceState(null, "", nextUrl);
        } catch {}
      }

      for (const tab of tabs) {
        tab.addEventListener("click", () => {
          userInteracted = true;
          activeTab = tab.getAttribute("data-tab") || "all";
          syncFilterButtonStates(true);
          scrollCatTabIntoView(tab, true);
          syncUrlState();
          recompute(true);
        });
      }

      for (const btn of sourceBtns) {
        btn.addEventListener("click", () => {
          userInteracted = true;
          const val = btn.getAttribute("data-source") || "all";
          activeSource = VALID_SOURCES.has(val) ? val : "all";
          syncFilterButtonStates();
          syncUrlState();
          recompute(true);
        });
      }

      for (const btn of hoursBtns) {
        btn.addEventListener("click", () => {
          userInteracted = true;
          const val = btn.getAttribute("data-hours") || "all";
          activeHours = VALID_HOURS.has(val) ? val : "all";
          syncFilterButtonStates();
          syncUrlState();
          recompute(true);
        });
      }

      for (const btn of settlementBtns) {
        btn.addEventListener("click", () => {
          userInteracted = true;
          const val = btn.getAttribute("data-settlement") || "all";
          activeSettlement = VALID_SETTLEMENTS.has(val) ? val : "all";
          syncFilterButtonStates();
          syncUrlState();
          recompute(true);
        });
      }

      if (resetBtn) resetBtn.addEventListener("click", resetAllFilters);
      if (drawerBtn) drawerBtn.addEventListener("click", () => setDrawerOpen(true));
      if (drawerCloseBtn) drawerCloseBtn.addEventListener("click", () => setDrawerOpen(false));
      if (drawerApplyBtn) drawerApplyBtn.addEventListener("click", () => setDrawerOpen(false));
      if (drawerBackdrop) drawerBackdrop.addEventListener("click", () => setDrawerOpen(false));
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && sidebarEl && sidebarEl.classList.contains("is-open")) {
          setDrawerOpen(false);
        }
      });

      for (const btn of sortBtns) {
        btn.addEventListener("click", () => {
          userInteracted = true;
          const key = btn.getAttribute("data-sort") || "default";
          if (key === "rank") {
            if (sortKey === "default") {
              sortKey = "rank";
              sortDir = "desc";
            } else {
              sortKey = "default";
              sortDir = "desc";
            }
          } else if (key === "name") {
            if (sortKey !== "name") {
              sortKey = "name";
              sortDir = "asc";
            } else if (sortDir === "asc") {
              sortDir = "desc";
            } else {
              sortKey = "default";
              sortDir = "desc";
            }
          } else {
            if (sortKey !== key) {
              sortKey = key;
              sortDir = "desc";
            } else if (sortDir === "desc") {
              sortDir = "asc";
            } else {
              sortKey = "default";
              sortDir = "desc";
            }
          }
          syncUrlState();
          recompute(true);
        });
      }

      // Hydrate shareable URL filter/sort state (?tab=rwas&hours=weekdays&settlement=mint-redeem&issuer=ondo&source=jupiter&sort=vol24h&dir=desc)
      try {
        const initParams = new URLSearchParams(window.location.search);
        const initTab = initParams.get("tab");
        const initHours = initParams.get("hours");
        const initSettlement = initParams.get("settlement");
        const initIssuer = initParams.get("issuer");
        const initSource = initParams.get("source");
        const initSort = initParams.get("sort");
        const initDir = initParams.get("dir");
        if (initTab && VALID_TABS.has(initTab)) { activeTab = initTab; if (initTab !== "all") userInteracted = true; }
        if (initHours && VALID_HOURS.has(initHours)) { activeHours = initHours; if (initHours !== "all") userInteracted = true; }
        if (initSettlement && VALID_SETTLEMENTS.has(initSettlement)) { activeSettlement = initSettlement; if (initSettlement !== "all") userInteracted = true; }
        if (initIssuer && /^[a-z0-9-]+$/i.test(initIssuer)) { activeIssuer = initIssuer.toLowerCase(); if (activeIssuer !== "all") userInteracted = true; }
        if (initSource && VALID_SOURCES.has(initSource)) { activeSource = initSource; if (initSource !== "all") userInteracted = true; }
        if (initSort && VALID_SORTS.has(initSort)) {
          sortKey = initSort;
          sortDir = initDir === "asc" ? "asc" : "desc";
          userInteracted = true;
        }
      } catch {}
      syncFilterButtonStates();
      if (catalogDeferred && !userInteracted) {
        filteredTokens = allTokens.slice();
        syncSortIndicators();
        renderIssuerPills("");
        observeDirectoryRowCharts();
      } else {
        recompute(true);
      }
      function syncCatScrollControls() {
        if (!catTabsShell || !catTabsWrap || !catScrollPrev || !catScrollNext) return;
        const canLeft = catTabsWrap.scrollLeft > 2;
        const canRight = catTabsWrap.scrollLeft + catTabsWrap.clientWidth < catTabsWrap.scrollWidth - 2;
        catTabsShell.classList.toggle("can-scroll-left", canLeft);
        catTabsShell.classList.toggle("can-scroll-right", canRight);
        catScrollPrev.disabled = !canLeft;
        catScrollPrev.tabIndex = canLeft ? 0 : -1;
        catScrollNext.disabled = !canRight;
        catScrollNext.tabIndex = canRight ? 0 : -1;
      }

      if (catTabsWrap) {
        catTabsWrap.addEventListener("scroll", syncCatScrollControls, { passive: true });
      }
      if (catScrollPrev && catTabsWrap) {
        catScrollPrev.addEventListener("click", () => {
          const step = Math.max(180, Math.round(catTabsWrap.clientWidth * 0.6));
          catTabsWrap.scrollBy({ left: -step, behavior: "smooth" });
        });
      }
      if (catScrollNext && catTabsWrap) {
        catScrollNext.addEventListener("click", () => {
          const step = Math.max(180, Math.round(catTabsWrap.clientWidth * 0.6));
          catTabsWrap.scrollBy({ left: step, behavior: "smooth" });
        });
      }

      const initialActiveTab = tabs.find((t) => t.classList.contains("is-active")) || tabs[0];
      if (initialActiveTab) {
        updateCatPill(initialActiveTab, false);
        if (catTabsWrap && initialActiveTab !== tabs[0]) {
          const tabLeft = initialActiveTab.offsetLeft;
          const tabRight = tabLeft + initialActiveTab.offsetWidth;
          if (tabLeft < catTabsWrap.scrollLeft || tabRight > catTabsWrap.scrollLeft + catTabsWrap.clientWidth) {
            const targetLeft = tabLeft - (catTabsWrap.clientWidth - initialActiveTab.offsetWidth) / 2;
            catTabsWrap.scrollLeft = Math.max(0, targetLeft);
          }
        }
      }
      // Animated collapsible dropdowns (Asset Issuer & Data Source)
      for (const group of document.querySelectorAll("[data-collapsible]")) {
        const trigger = group.querySelector(".side-group-trigger");
        if (!trigger) continue;
        trigger.addEventListener("click", () => {
          const willOpen = !group.classList.contains("is-open");
          group.classList.toggle("is-open", willOpen);
          trigger.setAttribute("aria-expanded", willOpen ? "true" : "false");
        });
      }

      // Pause hero globe animations whenever hero scrolls out of viewport
      const heroStageEl = document.querySelector(".hero-stage");
      const heroGlobeWrapEl = document.querySelector(".hero-globe-wrap");
      if (heroStageEl && heroGlobeWrapEl && typeof IntersectionObserver !== "undefined") {
        const heroGlobeObserver = new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            if (!entry) return;
            heroGlobeWrapEl.classList.toggle("is-paused", !entry.isIntersecting);
          },
          { threshold: 0 },
        );
        heroGlobeObserver.observe(heroStageEl);
      }

      // Scroll-driven desktop sidebar reveal/collapse with hysteresis & hover guard
      let desktopSidebarOpen = false;
      let lastSidebarOpen = null;
      let sidebarHovered = false;
      let sidebarAnimTimer = null;
      function finishSidebarAnim() {
        if (sidebarAnimTimer !== null) {
          window.clearTimeout(sidebarAnimTimer);
          sidebarAnimTimer = null;
        }
        if (directoryLayoutEl) {
          directoryLayoutEl.classList.remove("is-sidebar-animating");
        }
        const cur = tabs.find((t) => t.classList.contains("is-active"));
        if (cur) updateCatPill(cur, false);
        syncCatScrollControls();
        syncTableOverflow();
      }
      function syncDesktopSidebarVisibility() {
        if (!directoryLayoutEl) return;
        if (window.innerWidth <= 1080) {
          desktopSidebarOpen = false;
          lastSidebarOpen = null;
          if (sidebarAnimTimer !== null) {
            window.clearTimeout(sidebarAnimTimer);
            sidebarAnimTimer = null;
          }
          directoryLayoutEl.classList.remove("is-sidebar-visible", "is-sidebar-animating");
          const drawerOpen = Boolean(sidebarEl && sidebarEl.classList.contains("is-open"));
          if (sidebarEl) sidebarEl.inert = !drawerOpen;
          if (drawerFooterEl) drawerFooterEl.inert = !drawerOpen;
          return;
        }
        const y = window.scrollY || window.pageYOffset || 0;
        if (y >= 120) {
          desktopSidebarOpen = true;
        } else if (y <= 48 && !sidebarHovered) {
          desktopSidebarOpen = false;
        }
        if (desktopSidebarOpen === lastSidebarOpen) return;
        const hadPrev = lastSidebarOpen !== null;
        lastSidebarOpen = desktopSidebarOpen;
        if (hadPrev) {
          directoryLayoutEl.classList.add("is-sidebar-animating");
          if (sidebarAnimTimer !== null) window.clearTimeout(sidebarAnimTimer);
          sidebarAnimTimer = window.setTimeout(finishSidebarAnim, 1650);
        }
        directoryLayoutEl.classList.toggle("is-sidebar-visible", desktopSidebarOpen);
        if (sidebarEl) sidebarEl.inert = !desktopSidebarOpen;
        if (drawerFooterEl) drawerFooterEl.inert = true;
      }

      if (sidebarEl) {
        sidebarEl.addEventListener("mouseenter", () => {
          sidebarHovered = true;
        });
        sidebarEl.addEventListener("mouseleave", () => {
          sidebarHovered = false;
          syncDesktopSidebarVisibility();
        });
      }
      window.addEventListener("scroll", syncDesktopSidebarVisibility, { passive: true });
      syncDesktopSidebarVisibility();

      let catRoPending = false;
      if (catTabsWrap && typeof ResizeObserver !== "undefined") {
        const catRo = new ResizeObserver(() => {
          if (directoryLayoutEl && directoryLayoutEl.classList.contains("is-sidebar-animating")) return;
          if (catRoPending) return;
          catRoPending = true;
          const run = () => {
            catRoPending = false;
            if (directoryLayoutEl && directoryLayoutEl.classList.contains("is-sidebar-animating")) return;
            const cur = tabs.find((t) => t.classList.contains("is-active"));
            if (cur) updateCatPill(cur, false);
            syncCatScrollControls();
          };
          if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
          else run();
        });
        catRo.observe(catTabsWrap);
      }
      let tableRoPending = false;
      if (tableScrollEl && typeof ResizeObserver !== "undefined") {
        const tableRo = new ResizeObserver(() => {
          if (directoryLayoutEl && directoryLayoutEl.classList.contains("is-sidebar-animating")) return;
          if (tableRoPending) return;
          tableRoPending = true;
          const run = () => {
            tableRoPending = false;
            if (directoryLayoutEl && directoryLayoutEl.classList.contains("is-sidebar-animating")) return;
            syncTableOverflow();
          };
          if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
          else run();
        });
        tableRo.observe(tableScrollEl);
        if (dirTableEl) tableRo.observe(dirTableEl);
      }
      if (directoryLayoutEl) {
        directoryLayoutEl.addEventListener("transitionend", (event) => {
          if (event.target === directoryLayoutEl && (event.propertyName === "grid-template-columns" || event.propertyName === "gap")) {
            finishSidebarAnim();
          }
        });
      }

      syncCatScrollControls();
      syncTableOverflow();
      window.addEventListener("resize", () => {
        syncDesktopSidebarVisibility();
        const cur = tabs.find((t) => t.classList.contains("is-active"));
        if (cur) updateCatPill(cur, false);
        syncCatScrollControls();
        syncTableOverflow();
      });
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
          const cur = tabs.find((t) => t.classList.contains("is-active"));
          if (cur) updateCatPill(cur, false);
          syncCatScrollControls();
        });
      }

      // --- Interactive Dot-Matrix Chart Scrubbing (Hero Cards + Token List Rows) ---
      function sampleDotPoint(points, frac, cols, rows) {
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
        const f = Math.max(0, Math.min(1, frac));
        const col = Math.max(0, Math.min(cols - 1, Math.round(f * (cols - 1))));
        const cFrac = col / (cols - 1);
        const pos = cFrac * (smooth.length - 1);
        const idx = Math.floor(pos);
        const a = smooth[idx];
        const b = smooth[Math.min(idx + 1, smooth.length - 1)];
        const val = a + (b - a) * (pos - idx);
        const rawPos = cFrac * (points.length - 1);
        const rIdx = Math.floor(rawPos);
        const ra = points[rIdx];
        const rb = points[Math.min(rIdx + 1, points.length - 1)];
        const rawVal = ra + (rb - ra) * (rawPos - rIdx);
        const pitchY = 100 / rows;
        const lineY = 10 + (1 - (val - lo) / span) * 62;
        const firstRow = Math.max(0, Math.min(rows - 1, Math.ceil((lineY - pitchY / 2) / pitchY - 0.5)));
        const x = Math.round((((col + 0.5) / cols) * 300) * 10) / 10;
        const y = Math.round(((firstRow + 0.5) * pitchY) * 10) / 10;
        return { val: rawVal, firstVal: points[0], x, y };
      }

      function renderScrubMarker(svg, x, y, color, scale) {
        let line = svg.querySelector(".spark-scrub-line");
        let halo = svg.querySelector(".spark-scrub-halo");
        let core = svg.querySelector(".spark-scrub-core");
        if (!line) {
          line = document.createElementNS(SVG_NS, "line");
          line.setAttribute("class", "spark-scrub-line");
          line.setAttribute("y1", "0");
          line.setAttribute("y2", "100");
          line.setAttribute("vector-effect", "non-scaling-stroke");
          svg.appendChild(line);
        }
        if (!halo) {
          halo = document.createElementNS(SVG_NS, "path");
          halo.setAttribute("class", "spark-scrub-halo");
          halo.setAttribute("fill", "none");
          halo.setAttribute("stroke-opacity", "0.28");
          halo.setAttribute("stroke-linecap", "round");
          halo.setAttribute("vector-effect", "non-scaling-stroke");
          svg.appendChild(halo);
        }
        if (!core) {
          core = document.createElementNS(SVG_NS, "path");
          core.setAttribute("class", "spark-scrub-core");
          core.setAttribute("fill", "none");
          core.setAttribute("stroke-linecap", "round");
          core.setAttribute("vector-effect", "non-scaling-stroke");
          svg.appendChild(core);
        }
        line.removeAttribute("hidden");
        halo.removeAttribute("hidden");
        core.removeAttribute("hidden");
        line.setAttribute("x1", String(x));
        line.setAttribute("x2", String(x));
        const ptD = "M" + x + " " + y + "h0";
        halo.setAttribute("d", ptD);
        halo.setAttribute("stroke", color);
        halo.setAttribute("stroke-width", String(Math.round(14 * scale * 100) / 100));
        core.setAttribute("d", ptD);
        core.setAttribute("stroke", color);
        core.setAttribute("stroke-width", String(Math.round(7 * scale * 100) / 100));
      }

      function hideScrubMarker(svg) {
        if (!svg) return;
        for (const cls of [".spark-scrub-line", ".spark-scrub-halo", ".spark-scrub-core"]) {
          const elNode = svg.querySelector(cls);
          if (elNode) elNode.setAttribute("hidden", "");
        }
      }

      // 1) Hero Token Cards responsive dot frequency (matching apps/web ResponsiveDotSpark) + chart scrubbing
      const CARD_PITCH_X = 5.0;
      const CARD_ROWS = 22;
      const CARD_SCALE = 0.63;

      function rebuildCardSparkSvg(svg, points, color, cols, rows, scale) {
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
        const nLevels = 8;
        const levels = new Array(nLevels).fill("");
        const pitchY = 100 / rows;
        let endX = 0;
        let endY = 0;
        for (let c = 0; c < cols; c += 1) {
          const x = Math.round((((c + 0.5) / cols) * 300) * 10) / 10;
          const pos = (c / (cols - 1)) * (smooth.length - 1);
          const idx = Math.floor(pos);
          const a = smooth[idx];
          const b = smooth[Math.min(idx + 1, smooth.length - 1)];
          const val = a + (b - a) * (pos - idx);
          const lineY = 10 + (1 - (val - lo) / span) * 62;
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
        const frag = document.createDocumentFragment();
        for (let i = 0; i < nLevels; i += 1) {
          if (!levels[i]) continue;
          const p = document.createElementNS(SVG_NS, "path");
          p.setAttribute("d", levels[i]);
          p.setAttribute("fill", "none");
          p.setAttribute("stroke", color);
          p.setAttribute("stroke-width", String(Math.round((4.4 - (3 * i) / (nLevels - 1)) * scale * 100) / 100));
          const op = i === 0 ? 1 : Math.round((0.34 - (0.29 * (i - 1)) / (nLevels - 2)) * 100) / 100;
          p.setAttribute("stroke-opacity", String(op));
          p.setAttribute("stroke-linecap", "round");
          p.setAttribute("vector-effect", "non-scaling-stroke");
          frag.appendChild(p);
        }
        const halo = document.createElementNS(SVG_NS, "path");
        halo.setAttribute("d", "M" + endX + " " + endY + "h0");
        halo.setAttribute("fill", "none");
        halo.setAttribute("stroke", color);
        halo.setAttribute("stroke-width", String(Math.round(13 * scale * 100) / 100));
        halo.setAttribute("stroke-opacity", "0.22");
        halo.setAttribute("stroke-linecap", "round");
        halo.setAttribute("vector-effect", "non-scaling-stroke");
        frag.appendChild(halo);
        const core = document.createElementNS(SVG_NS, "path");
        core.setAttribute("d", "M" + endX + " " + endY + "h0");
        core.setAttribute("fill", "none");
        core.setAttribute("stroke", color);
        core.setAttribute("stroke-width", String(Math.round(6.5 * scale * 100) / 100));
        core.setAttribute("stroke-linecap", "round");
        core.setAttribute("vector-effect", "non-scaling-stroke");
        frag.appendChild(core);
        const revealGroup = svg.querySelector("[data-reveal-group]");
        if (revealGroup) {
          revealGroup.replaceChildren(frag);
        } else {
          svg.replaceChildren(frag);
        }
      }

      const heroCards = Array.from(document.querySelectorAll(".tc-card[data-mint]"));
      for (let cardIdx = 0; cardIdx < heroCards.length; cardIdx += 1) {
        const card = heroCards[cardIdx];
        const mint = card.getAttribute("data-mint");
        const token = mint ? tokenByMint.get(mint) : null;
        const slot = card.querySelector(".tc-spark-slot");
        const svg = slot ? slot.querySelector(".tc-spark") : null;
        const priceEl = card.querySelector(".tc-price");
        const changeEl = card.querySelector(".tc-change");
        if (!token || !Array.isArray(token.sp) || token.sp.length < 2 || !slot || !svg || !priceEl) {
          continue;
        }
        const origPrice = priceEl.textContent || "";
        const origChange = changeEl ? changeEl.textContent || "" : "";
        const origChangeCls = changeEl ? changeEl.className : "";
        const baseColor = resolveSparkColor(token);
        let liveCols = 64;

        const syncCardDots = (w) => {
          if (!w || w <= 0) return;
          const nextCols = Math.max(24, Math.round(w / CARD_PITCH_X));
          if (Math.abs(nextCols - liveCols) < 2) return;
          liveCols = nextCols;
          rebuildCardSparkSvg(svg, token.sp, baseColor, liveCols, CARD_ROWS, CARD_SCALE);
        };
        const initW = slot.clientWidth || svg.clientWidth || svg.getBoundingClientRect().width;
        if (initW > 0) syncCardDots(initW);
        animateDotSparkReveal(svg, token.sp, baseColor, liveCols, CARD_ROWS, CARD_SCALE, 460 + cardIdx * 100, 1400);
        if (typeof ResizeObserver !== "undefined") {
          const ro = new ResizeObserver((entries) => {
            const cr = entries[0] && entries[0].contentRect;
            if (cr && cr.width > 0) syncCardDots(cr.width);
          });
          ro.observe(svg);
        }

        slot.addEventListener("pointermove", (event) => {
          if (event.pointerType === "touch") return;
          finishSparkReveal(svg);
          const rect = svg.getBoundingClientRect();
          if (rect.width <= 0) return;
          const frac = (event.clientX - rect.left) / rect.width;
          const pt = sampleDotPoint(token.sp, frac, liveCols, CARD_ROWS);
          renderScrubMarker(svg, pt.x, pt.y, baseColor, CARD_SCALE);
          priceEl.textContent = fmtPrice(pt.val);
          priceEl.classList.add("is-scrubbing");
          if (changeEl && pt.firstVal > 0) {
            const pct = ((pt.val - pt.firstVal) / pt.firstVal) * 100;
            const d = fmtPct(pct);
            changeEl.textContent = d.text;
            changeEl.className = "tc-change tnum tone-" + d.tone;
          }
        });

        slot.addEventListener("pointerleave", () => {
          hideScrubMarker(svg);
          priceEl.textContent = typeof token.pr === "number" ? fmtPrice(token.pr) : origPrice;
          priceEl.classList.remove("is-scrubbing");
          if (changeEl) {
            if (typeof token.c24 === "number") {
              const d = fmtPct(token.c24);
              changeEl.textContent = d.text;
              changeEl.className = "tc-change tnum tone-" + d.tone;
            } else {
              changeEl.textContent = origChange;
              changeEl.className = origChangeCls;
            }
          }
        });
      }

      // 2) Token List rows chart scrubbing (delegated across SSR & dynamically rendered rows)
      let activeScrubRow = null;
      let activeScrubSvg = null;
      let activeScrubOrigPrice = "";
      let activeScrubOrigChange = "";
      let activeScrubOrigChangeCls = "";

      function clearRowScrub() {
        if (!activeScrubRow) return;
        hideScrubMarker(activeScrubSvg);
        const pEl = activeScrubRow.querySelector("td.col-price");
        const cEl = activeScrubRow.querySelector("td.col-change");
        if (pEl) {
          pEl.textContent = activeScrubOrigPrice;
          pEl.classList.remove("is-scrubbing");
        }
        if (cEl) {
          cEl.textContent = activeScrubOrigChange;
          cEl.className = activeScrubOrigChangeCls;
        }
        activeScrubRow = null;
        activeScrubSvg = null;
      }

      if (tbody) {
        tbody.addEventListener("pointermove", (event) => {
          if (event.pointerType === "touch") return;
          const target = event.target instanceof Element ? event.target : null;
          const row = target ? target.closest("tr.dir-row[data-mint]") : null;
          if (!row) {
            clearRowScrub();
            return;
          }
          const svg = row.querySelector(".row-spark-svg");
          if (!svg) {
            clearRowScrub();
            return;
          }
          const rect = svg.getBoundingClientRect();
          if (
            rect.width <= 0 ||
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top - 6 ||
            event.clientY > rect.bottom + 6
          ) {
            clearRowScrub();
            return;
          }
          const mint = row.getAttribute("data-mint");
          const token = mint ? tokenByMint.get(mint) : null;
          if (!token || !Array.isArray(token.sp) || token.sp.length < 2) {
            clearRowScrub();
            return;
          }
          if (activeScrubRow !== row) {
            clearRowScrub();
            const pEl = row.querySelector("td.col-price");
            const cEl = row.querySelector("td.col-change");
            activeScrubRow = row;
            activeScrubSvg = svg;
            activeScrubOrigPrice = pEl ? pEl.textContent || "" : "";
            activeScrubOrigChange = cEl ? cEl.textContent || "" : "";
            activeScrubOrigChangeCls = cEl ? cEl.className : "";
          }
          const frac = (event.clientX - rect.left) / rect.width;
          hydrateLazySparkSvg(svg, token);
          finishSparkReveal(svg);
          const pt = sampleDotPoint(token.sp, frac, 60, 16);
          const baseColor = resolveSparkColor(token);
          renderScrubMarker(svg, pt.x, pt.y, baseColor, 0.52);
          const pEl = row.querySelector("td.col-price");
          const cEl = row.querySelector("td.col-change");
          if (pEl) {
            pEl.textContent = fmtPrice(pt.val);
            pEl.classList.add("is-scrubbing");
          }
          if (cEl && pt.firstVal > 0) {
            const pct = ((pt.val - pt.firstVal) / pt.firstVal) * 100;
            const d = fmtPct(pct);
            cEl.textContent = d.text;
            cEl.className = "col-num col-change tnum tone-" + d.tone;
          }
        });

        tbody.addEventListener("pointerleave", clearRowScrub);
      }

      if (searchInput) {
        searchInput.addEventListener("input", () => {
          userInteracted = true;
          recompute(true);
        });
      }

      if (showMoreBtn) {
        showMoreBtn.addEventListener("click", () => {
          userInteracted = true;
          visibleLimit += pageSize;
          if (!catalogDeferred) {
            renderRows();
          }
        });
      }

      if (tbody) {
        tbody.addEventListener("click", (event) => {
          const target = event.target instanceof Element ? event.target : null;
          if (!target) return;
          if (target.closest("a, button")) return;
          const row = target.closest("tr[data-href]");
          if (!row) return;
          const href = row.getAttribute("data-href");
          if (href) window.location.assign(href);
        });
      }

      const initialAvatars = document.querySelectorAll("[data-avatar] img");
      for (const img of initialAvatars) {
        img.addEventListener("load", () => {
          img.hidden = false;
          const fallback = img.nextElementSibling;
          if (fallback) fallback.hidden = true;
        });
        img.addEventListener("error", () => {
          img.hidden = true;
          const fallback = img.nextElementSibling;
          if (fallback) fallback.hidden = false;
        });
        if (img.loading !== "lazy" && img.complete && img.naturalWidth === 0 && img.currentSrc) {
          img.hidden = true;
          const fallback = img.nextElementSibling;
          if (fallback) fallback.hidden = false;
        }
      }

      // 15s same-origin live price & 24h change ticks (shared server cache, pauses in background tabs)
      if (tickToken && typeof fetch === "function") {
        const TICK_MS = 15000;
        let lastTickAt = Date.now();
        let tickInFlight = false;
        const flashEl = (node, cls) => {
          node.classList.remove("is-tick-up", "is-tick-down");
          void node.offsetWidth;
          node.classList.add(cls);
        };
        const applyLiveTicks = (ticks) => {
          if (!ticks || typeof ticks !== "object") return;
          const changed = new Map();
          for (const mint of Object.keys(ticks)) {
            const pair = ticks[mint];
            const tok = tokenByMint.get(mint);
            if (!tok || !Array.isArray(pair) || typeof pair[0] !== "number") continue;
            const prev = tok.pr;
            const next = pair[0];
            const dir = typeof prev === "number" && next !== prev ? (next > prev ? "up" : "down") : null;
            tok.pr = next;
            if (typeof pair[1] === "number" && Number.isFinite(pair[1])) {
              tok.c24 = pair[1];
            }
            changed.set(mint, dir);
          }
          if (changed.size === 0) return;

          for (const card of document.querySelectorAll(".tc-card[data-mint]")) {
            const mint = card.getAttribute("data-mint");
            if (!mint || !changed.has(mint)) continue;
            const tok = tokenByMint.get(mint);
            const pEl = card.querySelector(".tc-price");
            const cEl = card.querySelector(".tc-change");
            if (pEl && !pEl.classList.contains("is-scrubbing")) {
              pEl.textContent = fmtPrice(tok.pr);
              const dir = changed.get(mint);
              if (dir) flashEl(pEl, dir === "up" ? "is-tick-up" : "is-tick-down");
            }
            if (cEl && !(pEl && pEl.classList.contains("is-scrubbing")) && typeof tok.c24 === "number") {
              const d = fmtPct(tok.c24);
              cEl.textContent = d.text;
              cEl.className = "tc-change tnum tone-" + d.tone;
            }
          }

          if (tbody) {
            for (const row of tbody.querySelectorAll("tr.dir-row[data-mint]")) {
              const mint = row.getAttribute("data-mint");
              if (!mint || !changed.has(mint)) continue;
              const tok = tokenByMint.get(mint);
              const pEl = row.querySelector("td.col-price");
              const cEl = row.querySelector("td.col-change");
              if (pEl && !pEl.classList.contains("is-scrubbing")) {
                pEl.textContent = fmtPrice(tok.pr);
                const dir = changed.get(mint);
                if (dir) flashEl(pEl, dir === "up" ? "is-tick-up" : "is-tick-down");
              }
              if (cEl && !(pEl && pEl.classList.contains("is-scrubbing")) && typeof tok.c24 === "number") {
                const d = fmtPct(tok.c24);
                cEl.textContent = d.text;
                cEl.className = "col-num col-change tnum tone-" + d.tone;
              }
            }
          }
        };
        const pollDirectoryTicks = () => {
          if (document.visibilityState !== "visible" || tickInFlight) return;
          tickInFlight = true;
          lastTickAt = Date.now();
          fetch("/_live/ticks", {
            credentials: "same-origin",
            headers: { "x-pennysia-tick-token": tickToken },
          })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
              if (data && data.ticks) applyLiveTicks(data.ticks);
            })
            .catch(() => {})
            .finally(() => {
              tickInFlight = false;
            });
        };
        window.setInterval(pollDirectoryTicks, TICK_MS);
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible" && Date.now() - lastTickAt >= TICK_MS) {
            pollDirectoryTicks();
          }
        });
      }

${THEME_TOGGLE_CLIENT_JS}
      initThemeToggle();
${COMMAND_PALETTE_CLIENT_JS}
      paletteHandle = initCommandPalette(allTokens);

      // Hydrate full directory catalog on idle so it never competes with above-the-fold images
      if (catalogDeferred && tickToken && typeof fetch === "function") {
        let catalogFetchStarted = false;
        const loadDeferredCatalog = () => {
          if (catalogFetchStarted || !catalogDeferred) return;
          catalogFetchStarted = true;
          fetch("/_live/catalog", {
            credentials: "same-origin",
            headers: { "x-pennysia-tick-token": tickToken },
          })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
              if (!data || !Array.isArray(data.tokens) || data.tokens.length === 0) return;
              const incoming = data.tokens;
              for (const tok of incoming) {
                const prev = tokenByMint.get(tok.m);
                if (prev) {
                  if (typeof prev.pr === "number") tok.pr = prev.pr;
                  if (typeof prev.c24 === "number") tok.c24 = prev.c24;
                }
              }
              allTokens.length = 0;
              for (const tok of incoming) allTokens.push(tok);
              tokenByMint.clear();
              for (const tok of allTokens) tokenByMint.set(tok.m, tok);
              catalogDeferred = false;
              if (paletteHandle && paletteHandle.updateTokens) {
                paletteHandle.updateTokens(allTokens);
              }
              const q = (searchInput && searchInput.value ? searchInput.value : "").trim().toLowerCase();
              if (userInteracted) {
                recompute(false);
              } else {
                filteredTokens = allTokens.slice();
                renderSidebarCounts(q);
                renderIssuerPills(q);
                const total = filteredTokens.length;
                if (countTokensEl) {
                  countTokensEl.textContent =
                    total.toLocaleString("en-US") + (total === 1 ? " token" : " tokens");
                }
                if (drawerApplyBtn) {
                  drawerApplyBtn.textContent =
                    "View " + total.toLocaleString("en-US") + (total === 1 ? " token" : " tokens");
                }
                const remaining = Math.max(0, total - Math.min(visibleLimit, total));
                if (pager) pager.hidden = remaining === 0;
                if (showMoreBtn && remaining > 0) {
                  showMoreBtn.textContent = "Show " + Math.min(pageSize, remaining) + " more";
                }
              }
            })
            .catch(() => { catalogFetchStarted = false; });
        };
        if (searchInput) searchInput.addEventListener("focus", loadDeferredCatalog, { once: true });
        const headerSearch = document.getElementById("header-search-input");
        if (headerSearch) headerSearch.addEventListener("focus", loadDeferredCatalog, { once: true });
        window.setTimeout(() => {
          if (typeof requestIdleCallback === "function") {
            requestIdleCallback(loadDeferredCatalog, { timeout: 1000 });
          } else {
            loadDeferredCatalog();
          }
        }, 1500);
      }
    })();
  </script>
</body>
</html>`;
}
