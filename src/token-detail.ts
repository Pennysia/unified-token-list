import {
  buildDotMatrixField,
  DOT_LEVELS,
  DOT_SCALE,
  renderDotMatrixPathsMarkup,
  resolveChartToneColor,
} from "./dot-chart.js";
import {
  CURATED_LIST_SPECS,
  isSafeHttpsUrl,
  isSafeWebsiteUrl,
  isValidCoingeckoId,
  normalizeOfficialDiscordUrl,
  normalizeOfficialGithubUrl,
  normalizeOfficialTelegramUrl,
  normalizeOfficialTwitterUrl,
  type RegistryToken,
  resolveUpbAppUrl,
  SOL_NATIVE_MINT,
  type SolanaPoolMarket,
  TOKEN_2022_PROGRAM_ID,
  type TokenProfileDetails,
} from "./types.js";
import {
  buildBrandLogoIndex,
  buildStrictCsp,
  COMMAND_PALETTE_CLIENT_JS,
  computeDuplicateSymbolSet,
  escapeHtml,
  formatChangePct,
  formatCompactNumber,
  formatCompactUsd,
  formatInteger,
  formatPriceUsd,
  formatSourceLabel,
  formatUpdatedDate,
  PENNYSIA_BRAND_HEAD_LINKS,
  renderBrandLogoHtml,
  renderCommandPaletteHtml,
  renderHtmlTagOpen,
  renderSeoHeadMeta,
  renderSiteFooterHtml,
  renderStickyHeaderHtml,
  safeJsonForScript,
  SHARED_THEME_CSS,
  shortenMint,
  sliceSparkline24h,
  THEME_TOGGLE_CLIENT_JS,
  type ThemePreference,
  toCompactPaletteToken,
} from "./ui-shared.js";

const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

const COPY_ICON_HTML = `<span class="copy-ico-slot" aria-hidden="true"><svg class="copy-ico-default" viewBox="0 0 16 16" width="13" height="13" fill="none"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6" stroke="currentColor" stroke-width="1.35"/><path d="M10.5 5.5V3.9a1.4 1.4 0 0 0-1.4-1.4H3.9A1.4 1.4 0 0 0 2.5 3.9v5.2a1.4 1.4 0 0 0 1.4 1.4h1.6" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg><svg class="copy-ico-done" viewBox="0 0 16 16" width="13" height="13" fill="none"><path d="M3.2 8.4L6.4 11.6L12.8 4.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;

export interface TokenDetailRenderInput {
  token: RegistryToken;
  searchTokens?: readonly RegistryToken[];
  pools?: readonly SolanaPoolMarket[];
  profile?: TokenProfileDetails | null;
  sparkline1m?: readonly number[] | null;
  sparkline1y?: readonly number[] | null;
  volume7d?: readonly number[] | null;
  volumeDir7d?: readonly (-1 | 0 | 1)[] | null;
  volumeRolling7d?: boolean;
  volume1m?: readonly number[] | null;
  volumeDir1m?: readonly (-1 | 0 | 1)[] | null;
  volume1y?: readonly number[] | null;
  volumeDir1y?: readonly (-1 | 0 | 1)[] | null;
  updatedAt: number;
  nonce: string;
  tickToken?: string;
  upbAppUrl?: string;
  siteOrigin?: string;
  theme?: ThemePreference | null;
}

export interface TokenNotFoundRenderInput {
  mint?: string;
  nonce: string;
  upbAppUrl?: string;
  siteOrigin?: string;
  theme?: ThemePreference | null;
}

export function buildTokenDetailCsp(nonce: string): string {
  return buildStrictCsp(nonce, { connectSrc: "'self'" });
}

const BTC_SYMBOLS = new Set([
  "WBTC",
  "CBBTC",
  "TBTC",
  "ZBTC",
  "GTBTC",
  "21BTC",
  "LBTC",
  "SBTC",
  "XBTC",
]);
const ETH_SYMBOLS = new Set([
  "WETH",
  "ETH",
  "STETH",
  "WSTETH",
  "CBETH",
  "RETH",
  "WEETH",
]);

const GOLD_SYMBOLS = new Set([
  "PAXG",
  "XAUT",
  "XAUT0",
  "XAUM",
  "DGLD",
  "VNXAU",
  "GOLD",
  "KAU",
  "GLDX",
  "GLDON",
  "IAUON",
]);
const SILVER_SYMBOLS = new Set(["SLVX", "KAG", "SLVON"]);

const INSTITUTIONAL_YIELD_RE =
  /\b(buidl|usyc|ustb|jaaa|acred|vbill|prime|onyc|wylds|usdy|ousg|pst|reusd|apxusd|usd star)\b|usd\*/i;

const FIAT_CODES: ReadonlyArray<{ code: string; name: string; re: RegExp }> = [
  { code: "EUR", name: "Euro", re: /\b(eurc|eurcv|europ|veur|eura|euroe|eurs|eurt|eur)\b|euro/i },
  { code: "GBP", name: "British Pound", re: /\b(gbpt|tgbp|gbpa|vgbp|gbpc|gbp)\b|british pound|pound sterling/i },
  { code: "JPY", name: "Japanese Yen", re: /\b(jpyc|gyen|jpy)\b|japanese yen|\byen\b/i },
  { code: "CHF", name: "Swiss Franc", re: /\b(vchf|zchf|chfa|chf)\b|swiss franc/i },
  { code: "AUD", name: "Australian Dollar", re: /\b(audd|vaud|aud)\b|australian dollar/i },
  { code: "BRL", name: "Brazilian Real", re: /\b(brz|brl)\b|brazilian real/i },
  { code: "MXN", name: "Mexican Peso", re: /\b(mxnb|mxnt|mxne|mxn)\b|mexican peso/i },
  { code: "TRY", name: "Turkish Lira", re: /\b(tryb|try)\b|turkish lira/i },
  { code: "SGD", name: "Singapore Dollar", re: /\b(xsgd|sgd)\b|singapore dollar/i },
  { code: "IDR", name: "Indonesian Rupiah", re: /\b(idrx|idrt|idr)\b|indonesian rupiah/i },
  { code: "NGN", name: "Nigerian Naira", re: /\b(ngnc|cngn|ngn)\b|nigerian naira/i },
  { code: "CAD", name: "Canadian Dollar", re: /\b(cadc|cadd|qcad|cad)\b|canadian dollar/i },
  { code: "ZAR", name: "South African Rand", re: /\b(zaru|zarp|zar)\b|south african rand/i },
  { code: "MYR", name: "Malaysian Ringgit", re: /\b(myrc|myr)\b|malaysian ringgit/i },
  { code: "USD", name: "US Dollar", re: /\b(usdc|usdt|usds|usdg|pyusd|usd1|usde|fdusd|ausd|usdp|tusd|dai|usd)\b|us dollar|u\.s\. dollar/i },
];

const YIELD_STABLE_NAME_RE =
  /\b(staked|yield|strategy|syrup|vault|treasury|t-bill|money market|liquidity fund|reinsurance|jupiter lend|earn)\b/i;

const YIELD_STABLE_SYM_RE = /^(sUSD|stUSD|syrupUSD|sEUR|stEUR|jl|eHYUSD)/i;

const LEVERAGED_NAME_RE = /\b(leveraged|2x|3x|short|inverse|bull|bear)\b/i;
const LEVERAGED_SYM_RE = /(2l|2s|3l|3s)$/i;

const BRIDGE_WRAPPER_NAME_RE =
  /wormhole|portal|bridged|wrapped|sunrise|layerzero|allbridge|debridge/i;

function isLeveragedOrDerivative(token: RegistryToken): boolean {
  return (
    LEVERAGED_NAME_RE.test(token.name) ||
    LEVERAGED_SYM_RE.test(token.symbol.trim())
  );
}

function isTrueSolLst(token: RegistryToken): boolean {
  if (token.mint === SOL_NATIVE_MINT) return true;
  if (!token.lists.includes("lsts")) return false;
  if (isLeveragedOrDerivative(token)) return false;
  return /^[a-z0-9]{1,10}sol$/i.test(token.symbol.trim());
}

function isYieldOrInstitutionalFund(token: RegistryToken): boolean {
  if (token.settlementMode === "mint-redeem") return true;
  return (
    INSTITUTIONAL_YIELD_RE.test(token.symbol) ||
    INSTITUTIONAL_YIELD_RE.test(token.name) ||
    YIELD_STABLE_NAME_RE.test(token.name) ||
    YIELD_STABLE_SYM_RE.test(token.symbol.trim())
  );
}

function normalizeWrapperBaseName(name: string): string {
  return name
    .replace(/\((?:wormhole|portal|allbridge|sunrise|solana|layerzero|debridge)\)/gi, "")
    .replace(/^\s*(?:wrapped|bridged)\s+/i, "")
    .replace(/\s+(?:token|tok)\s*$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function isBridgedOrWrappedToken(token: RegistryToken): boolean {
  return (
    token.origin?.category === "bridged-asset" ||
    BRIDGE_WRAPPER_NAME_RE.test(token.name)
  );
}

function detectFiatCurrency(
  token: RegistryToken,
): { code: string; name: string } | null {
  if (!token.lists.includes("stablecoins")) return null;
  if (isYieldOrInstitutionalFund(token)) return null;
  const combined = `${token.symbol} ${token.name}`;
  for (const f of FIAT_CODES) {
    if (f.re.test(combined)) {
      return { code: f.code, name: f.name };
    }
  }
  return null;
}

function normalizeStockBaseTicker(symbol: string): string {
  let s = symbol.trim();
  if (/\.US$/i.test(s) && s.length > 3) s = s.slice(0, -3);
  if (s.endsWith("x") && s.length > 2) return s.slice(0, -1).toUpperCase();
  if (s.endsWith("on") && s.length > 3) return s.slice(0, -2).toUpperCase();
  return s.toUpperCase();
}

function parsePoolPairSymbols(pairName: string): [string, string] {
  const parts = pairName.split("/").map((p) =>
    p
      .replace(/\s+\d+(?:\.\d+)?%\s*$/, "")
      .trim()
      .slice(0, 18),
  );
  return [parts[0] || "?", parts[1] || "?"];
}

function selectRelatedVariants(
  token: RegistryToken,
  catalog: readonly RegistryToken[] | undefined,
): { title: string; items: readonly RegistryToken[] } {
  if (!catalog || catalog.length <= 1) {
    return { title: "Related Variants", items: [] };
  }

  const others = catalog.filter(
    (t) => t.mint !== token.mint && t.status === "verified",
  );
  const upperSym = token.symbol.toUpperCase();

  // 1. SOL + True Single-Asset Liquid Staked SOL family (excludes INF basket, xSHIN, LST, leveraged)
  if (isTrueSolLst(token)) {
    const solFamily = others.filter((t) => isTrueSolLst(t)).slice(0, 6);
    return { title: "Solana Variants & LSTs", items: solFamily };
  }

  // 2. Same-Fiat Payment Currency Variants (excludes institutional/yield/staked/vault funds)
  const fiat = detectFiatCurrency(token);
  if (fiat) {
    const sameFiat = others
      .filter((t) => {
        const otherFiat = detectFiatCurrency(t);
        return otherFiat !== null && otherFiat.code === fiat.code;
      })
      .slice(0, 6);
    return {
      title: `${fiat.name} (${fiat.code}) Variants`,
      items: sameFiat,
    };
  }

  // 3. Same-Commodity Variants (Gold / Silver, excluding leveraged derivatives)
  if (GOLD_SYMBOLS.has(upperSym) && !isLeveragedOrDerivative(token)) {
    const golds = others
      .filter(
        (t) =>
          GOLD_SYMBOLS.has(t.symbol.toUpperCase()) &&
          !isLeveragedOrDerivative(t),
      )
      .slice(0, 6);
    return { title: "Gold Variants on Solana", items: golds };
  }
  if (SILVER_SYMBOLS.has(upperSym) && !isLeveragedOrDerivative(token)) {
    const silvers = others
      .filter(
        (t) =>
          SILVER_SYMBOLS.has(t.symbol.toUpperCase()) &&
          !isLeveragedOrDerivative(t),
      )
      .slice(0, 6);
    return { title: "Silver Variants on Solana", items: silvers };
  }

  // 4. Bitcoin family (1:1 spot BTC only, excluding leveraged BTC)
  if (BTC_SYMBOLS.has(upperSym) && !isLeveragedOrDerivative(token)) {
    const btcs = others
      .filter(
        (t) =>
          BTC_SYMBOLS.has(t.symbol.toUpperCase()) &&
          !isLeveragedOrDerivative(t),
      )
      .slice(0, 6);
    return { title: "Bitcoin Variants on Solana", items: btcs };
  }

  // 5. Ethereum family (1:1 spot/staked ETH only, excluding leveraged ETH)
  if (ETH_SYMBOLS.has(upperSym) && !isLeveragedOrDerivative(token)) {
    const eths = others
      .filter(
        (t) =>
          ETH_SYMBOLS.has(t.symbol.toUpperCase()) &&
          !isLeveragedOrDerivative(t),
      )
      .slice(0, 6);
    return { title: "Ethereum Variants on Solana", items: eths };
  }

  // 6. Same-ticker tokenized stocks/ETFs ONLY (e.g., NVDA / NVDAx / NVDAon / NVDA.US; no uppercase X strip, no leveraged)
  if (token.lists.includes("stocks")) {
    if (isLeveragedOrDerivative(token)) {
      return { title: "Related Variants", items: [] };
    }
    const base = normalizeStockBaseTicker(token.symbol);
    const sameStock = others
      .filter(
        (t) =>
          t.lists.includes("stocks") &&
          !isLeveragedOrDerivative(t) &&
          normalizeStockBaseTicker(t.symbol) === base,
      )
      .slice(0, 6);
    return { title: `${base} Tokenized Variants`, items: sameStock };
  }

  // 7. Exact same-symbol bridge/wrapper variants ONLY (never memes, stocks, RWAs, or LSTs)
  if (
    token.lists.some(
      (l) => l === "memes" || l === "stocks" || l === "rwas" || l === "lsts",
    )
  ) {
    return { title: "Related Variants", items: [] };
  }
  const baseName = normalizeWrapperBaseName(token.name);
  if (!baseName) {
    return { title: "Related Variants", items: [] };
  }
  const sameSymbol = others
    .filter((t) => {
      if (t.symbol.toUpperCase() !== upperSym) return false;
      if (
        t.lists.some(
          (l) => l === "memes" || l === "stocks" || l === "rwas" || l === "lsts",
        )
      ) {
        return false;
      }
      if (normalizeWrapperBaseName(t.name) !== baseName) return false;
      return isBridgedOrWrappedToken(token) || isBridgedOrWrappedToken(t);
    })
    .slice(0, 6);
  if (sameSymbol.length > 0) {
    return { title: `${token.symbol} Variants on Solana`, items: sameSymbol };
  }

  return { title: "Related Variants", items: [] };
}

function buildXAxisDateLabels(
  updatedAt: number,
  range: "24h" | "7d" | "1m" | "1y",
): [string, string, string, string] {
  const endMs = Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now();
  const hourMs = 60 * 60 * 1000;
  const dayMs = 24 * hourMs;
  if (range === "24h") {
    const fmtHr = new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    });
    return [
      fmtHr.format(new Date(endMs - 24 * hourMs)),
      fmtHr.format(new Date(endMs - 16 * hourMs)),
      fmtHr.format(new Date(endMs - 8 * hourMs)),
      fmtHr.format(new Date(endMs)),
    ];
  }
  if (range === "1y") {
    const fmtYr = new Intl.DateTimeFormat("en-US", {
      month: "short",
      year: "2-digit",
      timeZone: "UTC",
    });
    return [
      fmtYr.format(new Date(endMs - 365 * dayMs)),
      fmtYr.format(new Date(endMs - Math.round((365 * 2) / 3) * dayMs)),
      fmtYr.format(new Date(endMs - Math.round(365 / 3) * dayMs)),
      fmtYr.format(new Date(endMs)),
    ];
  }
  const fmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const spanDays = range === "1m" ? 30 : 6;
  return [
    fmt.format(new Date(endMs - spanDays * dayMs)),
    fmt.format(new Date(endMs - Math.round((spanDays * 2) / 3) * dayMs)),
    fmt.format(new Date(endMs - Math.round(spanDays / 3) * dayMs)),
    fmt.format(new Date(endMs)),
  ];
}

const DETAIL_SVG_W = 720;
const DETAIL_SVG_H = 264;
const DETAIL_PAD_L = 8;
const DETAIL_PAD_T = 14;
const DETAIL_Y_AXIS_W = 84;
const DETAIL_PLOT_W = DETAIL_SVG_W - DETAIL_PAD_L - DETAIL_Y_AXIS_W;
const DETAIL_BASE_Y = 236;
const DETAIL_PLOT_H = DETAIL_BASE_Y - DETAIL_PAD_T;
const DETAIL_DOT_COLS = 113;
const DETAIL_DOT_ROWS = 40;
const DETAIL_VOL_HEIGHT = 0.24;
const DETAIL_VOL_GAP = 0.06;
const DETAIL_VOL_LIFT = DETAIL_VOL_HEIGHT + DETAIL_VOL_GAP;
const DETAIL_VOL_FLOOR_Y = DETAIL_BASE_Y - 3;
const DETAIL_VOL_MAX_BARS = 76;
const DETAIL_VOL_MIN_BAR_W = 1.5;
const DETAIL_VOL_MAX_BAR_W = 12;
const DETAIL_VOL_MIN_BAR_H = 2;

function syncSeriesWithSpotPrice(
  series: readonly number[] | null | undefined,
  spotPrice: number | null,
): readonly number[] | null {
  if (!series || series.length < 2) return null;
  if (spotPrice === null || !Number.isFinite(spotPrice) || spotPrice <= 0) {
    return series;
  }
  const copy = series.slice();
  const last = copy[copy.length - 1]!;
  if (last > 0 && Math.abs(spotPrice - last) / last <= 0.01) {
    copy[copy.length - 1] = spotPrice;
  } else {
    copy.push(spotPrice);
  }
  return copy;
}

interface DetailVolumeBar {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fill: string;
  readonly v: number;
}

function buildDetailVolumeBars(
  volumes: readonly number[] | null | undefined,
  dirs: readonly (-1 | 0 | 1)[] | null | undefined,
  rollingSubDay = false,
): readonly DetailVolumeBar[] {
  if (!volumes || volumes.length < 2) return [];
  const n = volumes.length;
  const bucketCount = Math.max(1, Math.min(DETAIL_VOL_MAX_BARS, n));
  const vals: number[] = [];
  const barDirs: (-1 | 0 | 1)[] = [];
  for (let b = 0; b < bucketCount; b += 1) {
    const start = Math.floor((b * n) / bucketCount);
    const end = Math.max(start + 1, Math.floor(((b + 1) * n) / bucketCount));
    let sum = 0;
    let cnt = 0;
    let dirSum = 0;
    for (let j = start; j < end && j < n; j += 1) {
      const v = volumes[j] ?? 0;
      if (typeof v === "number" && Number.isFinite(v) && v > 0) {
        sum += v;
        cnt += 1;
      }
      const d = dirs?.[j] ?? 0;
      dirSum += d;
    }
    const aggregated = cnt > 0 ? (rollingSubDay ? sum / cnt : sum) : 0;
    vals.push(aggregated);
    barDirs.push(dirSum > 0 ? 1 : dirSum < 0 ? -1 : 0);
  }

  const positive = vals.filter((v) => v > 0).sort((a, b) => a - b);
  if (positive.length < 2) return [];
  const maxVol = positive[positive.length - 1]!;
  const minVol = positive[0]!;
  const bandH = DETAIL_PLOT_H * DETAIL_VOL_HEIGHT;
  const p95Idx = Math.min(positive.length - 2, Math.floor(positive.length * 0.95));
  const p95 = positive.length >= 10 && p95Idx >= 0 ? positive[p95Idx]! : maxVol;
  const slotW = DETAIL_PLOT_W / bucketCount;
  const gap = Math.max(1.2, Math.min(2.6, slotW * 0.26));
  const rawW =
    slotW > gap + DETAIL_VOL_MIN_BAR_W
      ? slotW - gap
      : Math.max(DETAIL_VOL_MIN_BAR_W, slotW * 0.72);
  const width = Math.round(Math.min(DETAIL_VOL_MAX_BAR_W, rawW) * 10) / 10;

  const bars: DetailVolumeBar[] = [];
  for (let i = 0; i < bucketCount; i += 1) {
    const v = vals[i]!;
    if (!(v > 0)) continue;
    let h: number;
    if (rollingSubDay && minVol > 0 && maxVol / minVol < 1.25) {
      const floor = minVol * 0.96;
      const span = Math.max(maxVol - floor, maxVol * 0.04);
      const norm = Math.max(0, Math.min(1, (v - floor) / span));
      h = Math.round((0.22 + norm * 0.68) * bandH * 10) / 10;
    } else {
      const ratio =
        maxVol > p95 * 2.2 && p95 > 0
          ? v <= p95
            ? (v / p95) * 0.78
            : 0.78 + 0.22 * ((v - p95) / (maxVol - p95))
          : v / maxVol;
      h = Math.max(
        DETAIL_VOL_MIN_BAR_H,
        Math.min(bandH, Math.round(ratio * bandH * 10) / 10),
      );
    }
    const slotX0 = DETAIL_PAD_L + i * slotW;
    const x =
      Math.round(
        Math.max(
          DETAIL_PAD_L,
          Math.min(DETAIL_PAD_L + DETAIL_PLOT_W - width, slotX0 + (slotW - width) / 2),
        ) * 10,
      ) / 10;
    const y = Math.round((DETAIL_VOL_FLOOR_Y - h) * 10) / 10;
    const dir = barDirs[i]!;
    const fill =
      dir > 0
        ? "var(--chart-up)"
        : dir < 0
          ? "var(--chart-down)"
          : "var(--chart-axis)";
    bars.push({ x, y, width, height: h, fill, v });
  }
  return bars;
}

interface DetailDotChartGeometry {
  pathsMarkup: string;
  endX: string;
  endY: string;
  yTicks: readonly { y: string; label: string }[];
  pillY: string;
  pillTextY: string;
  pillLabel: string;
  toneColor: string;
  toneClass: string;
  volumeBars: readonly DetailVolumeBar[];
}

function buildDetailDotChartGeometry(
  points: readonly number[],
  tone: "pos" | "neg" | "flat",
  volumes?: readonly number[] | null,
  volumeDirs?: readonly (-1 | 0 | 1)[] | null,
  volumeRolling = false,
): DetailDotChartGeometry {
  let min = points[0]!;
  let max = points[0]!;
  for (const pt of points) {
    if (pt < min) min = pt;
    if (pt > max) max = pt;
  }
  const rawRange = max - min;
  const padVal = rawRange > 0 ? rawRange * 0.08 : max * 0.01 || 1;
  const lo = Math.max(0, min - padVal);
  const hi = max + padVal;
  const span = hi - lo || 1;

  const volumeBars = buildDetailVolumeBars(volumes, volumeDirs, volumeRolling);
  const hasVolume = volumeBars.length > 0;
  const dotPlotH = hasVolume
    ? Math.round(DETAIL_PLOT_H * (1 - DETAIL_VOL_LIFT))
    : DETAIL_PLOT_H;
  const dotRows = hasVolume
    ? Math.max(18, Math.round(DETAIL_DOT_ROWS * (1 - DETAIL_VOL_LIFT)))
    : DETAIL_DOT_ROWS;

  const toneColor = resolveChartToneColor(tone);
  const field = buildDotMatrixField(
    points,
    {
      x: DETAIL_PAD_L,
      y: DETAIL_PAD_T,
      width: DETAIL_PLOT_W,
      height: dotPlotH,
    },
    { cols: DETAIL_DOT_COLS, rows: dotRows },
    { headroomRatio: 0.06, floorRatio: hasVolume ? 0.06 : 0.14, range: [lo, hi] },
  );

  const pathsMarkup = renderDotMatrixPathsMarkup(
    field,
    toneColor,
    DOT_SCALE,
    "detail-dot",
    { omitEndDot: true },
  );

  // 4 evenly spaced Y ticks aligned to active price band
  const yTicks = [0, 1, 2, 3].map((idx) => {
    const frac = idx / 3;
    const val = hi - span * frac;
    const y = DETAIL_PAD_T + dotPlotH * frac;
    return { y: y.toFixed(1), label: formatPriceUsd(val) };
  });

  const latestVal = points[points.length - 1]!;
  const clampedPillY = Math.max(
    DETAIL_PAD_T + 10,
    Math.min(DETAIL_BASE_Y - 10, field.end.y),
  );

  return {
    pathsMarkup,
    endX: field.end.x.toFixed(1),
    endY: field.end.y.toFixed(1),
    yTicks,
    pillY: (clampedPillY - 10).toFixed(1),
    pillTextY: (clampedPillY + 3.5).toFixed(1),
    pillLabel: formatPriceUsd(latestVal),
    toneColor,
    toneClass: `chart-tone-${tone}`,
    volumeBars,
  };
}

function buildSemiCircleGaugeSvg(score: number | null): {
  svgHtml: string;
  tierLabel: string;
  tierClass: string;
} {
  const cx = 110;
  const cy = 104;
  const r = 82;
  const trackD = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;

  if (score === null || !Number.isFinite(score)) {
    const svgHtml = `<svg class="gauge-svg" viewBox="0 0 220 122" width="220" height="122" fill="none" aria-label="Structural score unscored">
      <path d="${trackD}" stroke="var(--gauge-track)" stroke-width="14" stroke-linecap="round"/>
      <text x="${cx}" y="86" text-anchor="middle" class="gauge-val gauge-val-none">&mdash;</text>
      <text x="${cx}" y="106" text-anchor="middle" class="gauge-sub">Unscored</text>
    </svg>`;
    return { svgHtml, tierLabel: "Unscored", tierClass: "gauge-tier-none" };
  }

  const clamped = Math.max(0, Math.min(100, score));
  const tierLabel =
    clamped >= 80
      ? "Established"
      : clamped >= 50
        ? "Moderate"
        : "Weak Metrics";
  const strokeColor =
    clamped >= 80 ? "var(--pos)" : clamped >= 50 ? "var(--warn)" : "var(--neg)";
  const tierClass =
    clamped >= 80
      ? "gauge-tier-high"
      : clamped >= 50
        ? "gauge-tier-mid"
        : "gauge-tier-low";

  let valueArc = "";
  if (clamped > 0) {
    const theta = Math.PI * (1 - clamped / 100);
    const endX = clamped >= 100 ? cx + r : cx + r * Math.cos(theta);
    const endY = clamped >= 100 ? cy : cy - r * Math.sin(theta);
    valueArc = `<path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${endX.toFixed(2)} ${endY.toFixed(2)}" stroke="${strokeColor}" stroke-width="14" stroke-linecap="round"/>`;
  }

  const displayScore =
    Math.abs(clamped - Math.round(clamped)) < 0.05
      ? String(Math.round(clamped))
      : clamped.toFixed(1);

  const svgHtml = `<svg class="gauge-svg" viewBox="0 0 220 122" width="220" height="122" fill="none" aria-label="Organic score ${escapeHtml(displayScore)} out of 100 (${tierLabel})">
    <path d="${trackD}" stroke="var(--gauge-track)" stroke-width="14" stroke-linecap="round"/>
    ${valueArc}
    <text x="${cx}" y="84" text-anchor="middle" class="gauge-val">${escapeHtml(displayScore)}<tspan class="gauge-denom"> / 100</tspan></text>
    <text x="${cx}" y="106" text-anchor="middle" class="gauge-sub ${tierClass}">${escapeHtml(tierLabel)}</text>
  </svg>`;

  return { svgHtml, tierLabel, tierClass };
}

function computeSeriesChangePct(
  series: readonly number[] | null | undefined,
): number | null {
  if (!series || series.length < 2) return null;
  const first = series[0];
  const last = series[series.length - 1];
  if (
    typeof first !== "number" ||
    typeof last !== "number" ||
    !Number.isFinite(first) ||
    !Number.isFinite(last) ||
    first <= 0
  ) {
    return null;
  }
  return ((last - first) / first) * 100;
}

function buildSecurityDot(kind: "ok" | "warn" | "neutral"): string {
  return `<span class="sec-dot sec-dot-${kind}" aria-hidden="true"></span>`;
}

function buildAboutText(token: RegistryToken): string {
  if (token.mint === SOL_NATIVE_MINT) {
    return "Solana (SOL) is the native Layer 1 gas and staking token of the Solana network, used to pay transaction fees and secure the network through proof-of-stake validation.";
  }

  const listLabels = token.lists
    .map((id) => {
      const spec = CURATED_LIST_SPECS.find((s) => s.id === id);
      return spec ? spec.label : id;
    })
    .filter((l) => l.length > 0);

  const programName =
    token.program === "token-2022"
      ? "SPL Token-2022"
      : "SPL Token";

  const parts: string[] = [];
  if (listLabels.length > 0) {
    parts.push(
      `${token.name} ($${token.symbol}) is a Solana mainnet ${programName} asset categorized under ${listLabels.join(", ")}.`,
    );
  } else {
    parts.push(
      `${token.name} ($${token.symbol}) is a Solana mainnet ${programName} asset indexed in the Pennysia Token Directory.`,
    );
  }

  const readableSources = token.sources.map(formatSourceLabel);
  if (readableSources.length > 0) {
    parts.push(
      `Attested across ${readableSources.length} ${readableSources.length === 1 ? "source" : "sources"} (${readableSources.join(", ")}) with status "${token.status}".`,
    );
  }

  if (token.notes) {
    parts.push(token.notes);
  }

  return parts.join(" ");
}

export function renderTokenDetailHtml(input: TokenDetailRenderInput): string {
  const { token, updatedAt, nonce } = input;
  const tradeBaseUrl = resolveUpbAppUrl(input.upbAppUrl);
  const safeNonce = escapeHtml(nonce);

  const isNativeGas = token.mint === SOL_NATIVE_MINT;
  const hasMintAddress = !isNativeGas && Boolean(token.mint);

  const safeSymbol = escapeHtml(token.symbol);
  const safeName = escapeHtml(token.name);
  const safeMint = escapeHtml(token.mint);
  const shortMint = escapeHtml(shortenMint(token.mint));
  const monogram = escapeHtml(token.symbol.slice(0, 2).toUpperCase());

  const solscanHref = escapeHtml(
    `https://solscan.io/token/${encodeURIComponent(token.mint)}`,
  );
  const coingeckoHref =
    token.coingeckoId && isValidCoingeckoId(token.coingeckoId)
      ? escapeHtml(
          `https://www.coingecko.com/en/coins/${encodeURIComponent(token.coingeckoId)}`,
        )
      : null;
  const websiteRaw =
    (token.website && isSafeWebsiteUrl(token.website) ? token.website : null) ??
    (input.profile?.website && isSafeWebsiteUrl(input.profile.website)
      ? input.profile.website
      : null);
  const websiteHref = websiteRaw ? escapeHtml(websiteRaw) : null;
  const twitterRaw =
    normalizeOfficialTwitterUrl(token.socials?.twitter) ??
    normalizeOfficialTwitterUrl(input.profile?.twitter);
  const twitterHref = twitterRaw ? escapeHtml(twitterRaw) : null;
  const telegramRaw =
    normalizeOfficialTelegramUrl(token.socials?.telegram) ??
    normalizeOfficialTelegramUrl(input.profile?.telegram);
  const telegramHref = telegramRaw ? escapeHtml(telegramRaw) : null;
  const discordRaw =
    normalizeOfficialDiscordUrl(token.socials?.discord) ??
    normalizeOfficialDiscordUrl(input.profile?.discord);
  const discordHref = discordRaw ? escapeHtml(discordRaw) : null;
  const githubRaw =
    normalizeOfficialGithubUrl(token.socials?.github) ??
    normalizeOfficialGithubUrl(input.profile?.github);
  const githubHref = githubRaw ? escapeHtml(githubRaw) : null;

  const related = selectRelatedVariants(token, input.searchTokens);
  const pools = input.pools ?? [];

  const avatarMarkup =
    token.logoUrl && isSafeHttpsUrl(token.logoUrl)
      ? `<span class="tok-avatar tok-avatar-lg" data-avatar><img class="tok-img" src="${escapeHtml(token.logoUrl)}" alt="${safeSymbol} icon" width="48" height="48" decoding="async" referrerpolicy="no-referrer" /><span class="tok-mono" hidden>${monogram}</span></span>`
      : `<span class="tok-avatar tok-avatar-lg"><span class="tok-mono">${monogram}</span></span>`;

  const programLabel =
    token.program === "token-2022" ? "Token-2022" : "SPL Token";
  const programIdStr =
    token.program === "token-2022"
      ? TOKEN_2022_PROGRAM_ID
      : SPL_TOKEN_PROGRAM_ID;
  const displaySources = isNativeGas
    ? token.sources.filter((s) => s !== "dex-native")
    : token.sources;
  const sourcesCountLabel = `${displaySources.length} ${displaySources.length === 1 ? "SOURCE" : "SOURCES"}`;
  const sourcesTooltip = escapeHtml(
    displaySources.map(formatSourceLabel).join(", "),
  );

  // Caution Banner Logic (flagged advisory OR USD non-yield stablecoin > 0.5% off $1.00 peg)
  const fiatInfo = detectFiatCurrency(token);
  const isUsdPeggedStablecoin =
    fiatInfo?.code === "USD" && !isYieldOrInstitutionalFund(token);
  const pegDeviation =
    isUsdPeggedStablecoin && token.market.priceUsd !== null
      ? Math.abs(token.market.priceUsd - 1.0)
      : null;
  const isDepegged = pegDeviation !== null && pegDeviation > 0.005;

  const cautionReasons: string[] = [];
  if (token.advisory === "flagged") {
    cautionReasons.push(
      "This mint carries an active operator advisory flag and has been downgraded from verified status.",
    );
  }
  if (isDepegged && token.market.priceUsd !== null && pegDeviation !== null) {
    const devPct = (pegDeviation * 100).toFixed(2);
    cautionReasons.push(
      `Stablecoin peg alert: currently trading at ${formatPriceUsd(token.market.priceUsd)} (${devPct}% off $1.00 peg).`,
    );
  }

  const cautionBannerHtml =
    cautionReasons.length > 0
      ? `<div class="caution-banner" role="alert">
          <svg class="caution-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
            <path d="M10 2.7L18 16.5H2L10 2.7Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
            <path d="M10 8V11.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
            <circle cx="10" cy="14.2" r="0.9" fill="currentColor"/>
          </svg>
          <div>
            <strong>Caution:</strong> ${escapeHtml(cautionReasons.join(" "))}
          </div>
        </div>`
      : "";

  // Price & Real Sparkline Chart (24H / 1W / 1M / 1Y) synced to live spot price
  const rawSpark7d =
    token.market.sparkline7d && token.market.sparkline7d.length >= 2
      ? token.market.sparkline7d
      : null;
  const rawSpark24h = sliceSparkline24h(rawSpark7d);
  const rawSpark1m =
    input.sparkline1m && input.sparkline1m.length >= 2
      ? input.sparkline1m
      : null;
  const rawSpark1y =
    input.sparkline1y && input.sparkline1y.length >= 2
      ? input.sparkline1y
      : null;
  const spark7d = syncSeriesWithSpotPrice(rawSpark7d, token.market.priceUsd);
  const spark24h = syncSeriesWithSpotPrice(rawSpark24h, token.market.priceUsd);
  const spark1m = syncSeriesWithSpotPrice(rawSpark1m, token.market.priceUsd);
  const spark1y = syncSeriesWithSpotPrice(rawSpark1y, token.market.priceUsd);
  const has1m = spark1m !== null;
  const has1y = spark1y !== null;
  const vol7d =
    input.volume7d && input.volume7d.length >= 2 ? input.volume7d : null;
  const volDir7d =
    vol7d && input.volumeDir7d && input.volumeDir7d.length === vol7d.length
      ? input.volumeDir7d
      : null;
  const volRolling7d = Boolean(input.volumeRolling7d);
  const vol24h = vol7d ? sliceSparkline24h(vol7d) : null;
  const volDir24h =
    volDir7d && vol24h ? volDir7d.slice(volDir7d.length - vol24h.length) : null;
  const vol1m =
    input.volume1m && input.volume1m.length >= 2 ? input.volume1m : null;
  const volDir1m =
    vol1m && input.volumeDir1m && input.volumeDir1m.length === vol1m.length
      ? input.volumeDir1m
      : null;
  const vol1y =
    input.volume1y && input.volume1y.length >= 2 ? input.volume1y : null;
  const volDir1y =
    vol1y && input.volumeDir1y && input.volumeDir1y.length === vol1y.length
      ? input.volumeDir1y
      : null;
  const effectiveChange7dPct =
    token.market.change7dPct !== null
      ? token.market.change7dPct
      : spark7d && spark7d.length >= 24
        ? computeSeriesChangePct(spark7d)
        : null;
  const change1mPct = computeSeriesChangePct(spark1m);
  const change1yPct = computeSeriesChangePct(spark1y);

  const change1h = formatChangePct(token.market.change1hPct);
  const change24h = formatChangePct(token.market.change24hPct);
  const change7d = formatChangePct(effectiveChange7dPct);
  const heroInitialDelta = spark7d ? change7d : change24h;
  const updatedDate = escapeHtml(formatUpdatedDate(updatedAt));

  let chartSectionHtml: string;
  if (spark7d) {
    const defaultTone =
      change7d.tone !== "flat"
        ? change7d.tone
        : spark7d[spark7d.length - 1]! > spark7d[0]!
          ? "pos"
          : spark7d[spark7d.length - 1]! < spark7d[0]!
            ? "neg"
            : "flat";
    const geo = buildDetailDotChartGeometry(
      spark7d,
      defaultTone,
      vol7d,
      volDir7d,
      volRolling7d,
    );
    const xTicks = buildXAxisDateLabels(updatedAt, "7d");
    const gridLinesHtml = geo.yTicks
      .map(
        (t, idx) => `<g>
          <line id="chart-ygrid-${idx}" x1="${DETAIL_PAD_L}" y1="${t.y}" x2="${DETAIL_PAD_L + DETAIL_PLOT_W}" y2="${t.y}" stroke="var(--chart-grid)" stroke-opacity="0.55" stroke-width="1" stroke-dasharray="2 4" vector-effect="non-scaling-stroke"/>
          <text id="chart-ytick-${idx}" x="${DETAIL_SVG_W - 4}" y="${(Number(t.y) + 3.5).toFixed(1)}" text-anchor="end" class="chart-axis-label">${escapeHtml(t.label)}</text>
        </g>`,
      )
      .join("\n        ");

    const volFloorHiddenAttr = geo.volumeBars.length > 0 ? "" : " hidden";
    const volBarsHtml = geo.volumeBars
      .map(
        (b, idx) =>
          `<rect data-vol-idx="${idx}" x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="1" fill="${b.fill}" fill-opacity="0.44"/>`,
      )
      .join("");

    const pillX = DETAIL_PAD_L + DETAIL_PLOT_W + 6;
    const pillW = DETAIL_Y_AXIS_W - 8;
    const pillCenterX = (pillX + pillW / 2).toFixed(1);

    chartSectionHtml = `<div class="chart-wrap">
      <svg id="detail-chart-svg" class="dot-chart-svg ${geo.toneClass}" viewBox="0 0 ${DETAIL_SVG_W} ${DETAIL_SVG_H}" width="100%" height="264" fill="none" role="img" aria-label="${safeName} price history chart">
        ${gridLinesHtml}
        <line id="chart-vol-floor" x1="${DETAIL_PAD_L}" y1="${DETAIL_VOL_FLOOR_Y}" x2="${DETAIL_PAD_L + DETAIL_PLOT_W}" y2="${DETAIL_VOL_FLOOR_Y}" stroke="var(--chart-grid)" stroke-opacity="0.5" stroke-width="1" vector-effect="non-scaling-stroke"${volFloorHiddenAttr}/>
        <g id="chart-vol-bars">${volBarsHtml}</g>
        <g id="detail-dot-field">${geo.pathsMarkup}</g>
        <g id="detail-live-dot">
          <circle id="detail-dot-end-ring" class="live-dot-ring" cx="${geo.endX}" cy="${geo.endY}" r="5.5" fill="none" stroke="${geo.toneColor}" stroke-width="1.6"/>
          <circle id="detail-dot-end-halo" class="live-dot-halo" cx="${geo.endX}" cy="${geo.endY}" r="6" fill="${geo.toneColor}"/>
          <circle id="detail-dot-end-core" class="live-dot-core" cx="${geo.endX}" cy="${geo.endY}" r="3.4" fill="${geo.toneColor}" stroke="var(--bg)" stroke-width="1.2"/>
        </g>
        <line id="chart-hover-line" x1="${DETAIL_PAD_L}" y1="${DETAIL_PAD_T}" x2="${DETAIL_PAD_L}" y2="${DETAIL_BASE_Y}" stroke="var(--chart-cursor)" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" hidden/>
        <circle id="chart-hover-dot" cx="${DETAIL_PAD_L}" cy="${DETAIL_PAD_T}" r="4.5" fill="${geo.toneColor}" stroke="var(--card)" stroke-width="2" hidden/>
        <foreignObject id="chart-hover-fo" x="${DETAIL_PAD_L + 12}" y="${DETAIL_PAD_T + 12}" width="160" height="60" pointer-events="none" hidden>
          <div class="chart-hover-bubble">
            <div id="chart-hover-val" class="chart-hover-val"></div>
            <div class="chart-hover-meta">
              <span id="chart-hover-time"></span>
              <span id="chart-hover-pct"></span>
            </div>
            <div id="chart-hover-vol" class="chart-hover-vol" hidden></div>
          </div>
        </foreignObject>
        <g id="chart-price-pill">
          <rect id="chart-pill-rect" x="${pillX}" y="${geo.pillY}" width="${pillW}" height="20" rx="5" fill="${geo.toneColor}"/>
          <text id="chart-pill-text" x="${pillCenterX}" y="${geo.pillTextY}" text-anchor="middle" class="chart-pill-text">${escapeHtml(geo.pillLabel)}</text>
        </g>
        <text id="chart-x-0" x="${DETAIL_PAD_L}" y="${DETAIL_SVG_H - 8}" text-anchor="start" class="chart-axis-label">${escapeHtml(xTicks[0])}</text>
        <text id="chart-x-1" x="${(DETAIL_PAD_L + DETAIL_PLOT_W / 3).toFixed(1)}" y="${DETAIL_SVG_H - 8}" text-anchor="middle" class="chart-axis-label">${escapeHtml(xTicks[1])}</text>
        <text id="chart-x-2" x="${(DETAIL_PAD_L + (DETAIL_PLOT_W * 2) / 3).toFixed(1)}" y="${DETAIL_SVG_H - 8}" text-anchor="middle" class="chart-axis-label">${escapeHtml(xTicks[2])}</text>
        <text id="chart-x-3" x="${DETAIL_PAD_L + DETAIL_PLOT_W}" y="${DETAIL_SVG_H - 8}" text-anchor="end" class="chart-axis-label">${escapeHtml(xTicks[3])}</text>
      </svg>
      <div class="chart-controls">
        <div class="range-switch" role="group" aria-label="Chart timeframe">
          <button type="button" class="range-btn" data-chart-range="24h" aria-pressed="false">24H</button>
          <button type="button" class="range-btn is-active" data-chart-range="7d" aria-pressed="true">1W</button>
          <button type="button" class="range-btn" data-chart-range="1m" aria-pressed="false"${has1m ? "" : " disabled"}>1M</button>
          <button type="button" class="range-btn" data-chart-range="1y" aria-pressed="false"${has1y ? "" : " disabled"}>1Y</button>
        </div>
        <span class="chart-source-note">${
          token.market.provenance?.sparkline7d === "coingecko"
            ? `Observed <a class="chart-source-link" href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">CoinGecko</a> spot series`
            : "Observed Jupiter DEX candles"
        }</span>
      </div>
    </div>`;
  } else {
    chartSectionHtml = `<div class="chart-empty-frame">
      <div class="dot-empty-track"><span class="dot-empty-pill">Live chart history unavailable for this mint</span></div>
      <div class="chart-empty-sub">Pennysia never synthesizes price charts when real upstream series are absent.</div>
    </div>`;
  }

  const rankText =
    token.market.marketCapRank !== null
      ? `#${token.market.marketCapRank.toLocaleString("en-US")}`
      : "—";

  // Security Left Card: Peg Status (for USD non-yield stablecoins with price) + Checklist
  let pegSectionHtml = "";
  if (isUsdPeggedStablecoin && token.market.priceUsd !== null) {
    const onPeg = !isDepegged;
    pegSectionHtml = `<div class="peg-box">
      <div class="peg-head">
        <div>
          <div class="peg-title">Peg Status</div>
          <div class="peg-sub">Live depeg monitor</div>
        </div>
        <span class="${onPeg ? "peg-pill peg-pill-ok" : "peg-pill peg-pill-warn"}">
          <span class="peg-dot" aria-hidden="true"></span>
          ${onPeg ? "On peg" : "Warning"}
        </span>
      </div>
      <div class="peg-readout tnum">${escapeHtml(formatPriceUsd(token.market.priceUsd))} <span class="peg-vs">vs $1.00 peg</span></div>
    </div>`;
  }

  const mintAuthRow =
    token.risk.mintAuthorityRevoked === true
      ? { icon: "ok" as const, value: "Revoked", cls: "sec-val-ok" }
      : token.risk.mintAuthorityRevoked === false
        ? { icon: "warn" as const, value: "Active", cls: "sec-val-warn" }
        : { icon: "neutral" as const, value: "Unknown", cls: "sec-val-muted" };

  const freezeAuthRow =
    token.risk.freezeAuthorityRevoked === true
      ? { icon: "ok" as const, value: "Revoked", cls: "sec-val-ok" }
      : token.risk.freezeAuthorityRevoked === false
        ? { icon: "warn" as const, value: "Active", cls: "sec-val-warn" }
        : { icon: "neutral" as const, value: "Unknown", cls: "sec-val-muted" };

  const advisoryRow =
    token.advisory === "flagged"
      ? { icon: "warn" as const, value: "Flagged", cls: "sec-val-warn" }
      : { icon: "ok" as const, value: "Clear", cls: "sec-val-ok" };

  const isMintRedeemRwa =
    token.settlementMode === "mint-redeem" &&
    (token.market.liquidityUsd === null || token.market.liquidityUsd === 0);
  const prov = token.market.provenance;
  const formatProvTag = (src: string | null | undefined): string => {
    if (!src) return "";
    if (src === "coingecko")
      return `<div class="stat-src">via <a class="chart-source-link" href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">CoinGecko</a></div>`;
    if (src === "jupiter") return `<div class="stat-src">via Jupiter</div>`;
    if (src === "tokens.xyz") return `<div class="stat-src">via tokens.xyz</div>`;
    if (src === "launchpad") return `<div class="stat-src">via Launchpad</div>`;
    if (src === "solana-rpc") return `<div class="stat-src">via Solana RPC</div>`;
    if (src === "consensus") return `<div class="stat-src">via Consensus</div>`;
    return `<div class="stat-src">via ${escapeHtml(formatSourceLabel(src))}</div>`;
  };
  const liqProvHtml = isMintRedeemRwa
    ? `<div class="stat-src">Mint/Redeem</div>`
    : formatProvTag(prov?.liquidity);
  const sparkFromCg = token.market.provenance?.sparkline7d === "coingecko";
  const change7dProvHtml =
    token.market.change7dPct !== null
      ? formatProvTag(prov?.change24h === "coingecko" ? "coingecko" : null)
      : effectiveChange7dPct !== null
        ? formatProvTag(sparkFromCg ? "coingecko" : "jupiter")
        : "";

  const renderStatCell = (
    labelHtml: string,
    valueHtml: string,
    extraClass = "",
    srcHtml = "",
  ): string => `<div class="stat-cell">
              <div class="stat-label">${labelHtml}</div>
              <div class="stat-val tnum${extraClass ? ` ${extraClass}` : ""}">${valueHtml}</div>
              ${srcHtml}
            </div>`;

  // Categorized Stats (3 scannable groups; omit null metrics instead of showing "—")
  const priceGroupCells: string[] = [
    renderStatCell("Price", escapeHtml(formatPriceUsd(token.market.priceUsd)), "", formatProvTag(prov?.price)),
  ];
  if (token.market.change1hPct !== null) {
    priceGroupCells.push(renderStatCell("1H Change", escapeHtml(change1h.text), `tone-${change1h.tone}`));
  }
  if (token.market.change24hPct !== null) {
    priceGroupCells.push(renderStatCell("24H Change", escapeHtml(change24h.text), `tone-${change24h.tone}`, formatProvTag(prov?.change24h)));
  }
  if (effectiveChange7dPct !== null) {
    priceGroupCells.push(renderStatCell("7D Change", escapeHtml(change7d.text), `tone-${change7d.tone}`, change7dProvHtml));
  }

  const valuationGroupCells: string[] = [];
  if (token.market.marketCapUsd !== null) {
    valuationGroupCells.push(
      renderStatCell(
        `Market Cap <span class="stat-info" title="Circulating supply multiplied by current spot price">i</span>`,
        escapeHtml(formatCompactUsd(token.market.marketCapUsd)),
        "",
        formatProvTag(prov?.marketCap),
      ),
    );
  }
  if (token.market.fdvUsd !== null) {
    valuationGroupCells.push(
      renderStatCell(
        `FDV <span class="stat-info" title="Fully diluted valuation based on total token supply">i</span>`,
        escapeHtml(formatCompactUsd(token.market.fdvUsd)),
      ),
    );
  }
  if (token.market.circulatingSupply !== null) {
    valuationGroupCells.push(
      renderStatCell("Circulating Supply", escapeHtml(formatCompactNumber(token.market.circulatingSupply))),
    );
  }
  if (token.market.totalSupply !== null) {
    valuationGroupCells.push(
      renderStatCell("Total Supply", escapeHtml(formatCompactNumber(token.market.totalSupply))),
    );
  }
  if (token.market.marketCapRank !== null) {
    valuationGroupCells.push(renderStatCell("Market Cap Rank", escapeHtml(rankText)));
  }

  const activityGroupCells: string[] = [];
  if (isMintRedeemRwa || token.market.liquidityUsd !== null) {
    activityGroupCells.push(
      renderStatCell(
        `Liquidity <span class="stat-info" title="Total available Solana DEX pool liquidity">i</span>`,
        isMintRedeemRwa ? "Mint/Redeem" : escapeHtml(formatCompactUsd(token.market.liquidityUsd)),
        "",
        liqProvHtml,
      ),
    );
  }
  if (token.market.volume24hUsd !== null) {
    activityGroupCells.push(
      renderStatCell(
        `24H Volume <span class="stat-info" title="Observed 24-hour trading volume">i</span>`,
        escapeHtml(formatCompactUsd(token.market.volume24hUsd)),
        "",
        formatProvTag(prov?.volume24h),
      ),
    );
  }
  if ((token.market.volume1hUsd ?? null) !== null) {
    activityGroupCells.push(
      renderStatCell("1H Volume", escapeHtml(formatCompactUsd(token.market.volume1hUsd ?? null))),
    );
  }
  if (token.market.holders !== null) {
    activityGroupCells.push(
      renderStatCell("Holders", escapeHtml(formatInteger(token.market.holders)), "", formatProvTag(prov?.holders)),
    );
  }
  if ((token.market.trades24h ?? null) !== null) {
    activityGroupCells.push(
      renderStatCell("24H Trades", escapeHtml(formatInteger(token.market.trades24h ?? null))),
    );
  }
  if ((token.market.traders24h ?? null) !== null) {
    activityGroupCells.push(
      renderStatCell("24H Traders", escapeHtml(formatInteger(token.market.traders24h ?? null))),
    );
  }
  if ((token.market.trades1h ?? null) !== null) {
    activityGroupCells.push(
      renderStatCell("1H Trades", escapeHtml(formatInteger(token.market.trades1h ?? null))),
    );
  }

  const statGroups: Array<{ title: string; toneClass: string; cells: string[] }> = [
    { title: "Price & Performance", toneClass: "stats-tone-violet", cells: priceGroupCells },
    { title: "Valuation & Supply", toneClass: "stats-tone-blue", cells: valuationGroupCells },
    { title: "Liquidity & Activity", toneClass: "stats-tone-green", cells: activityGroupCells },
  ].filter((g) => g.cells.length > 0);

  const resolveStatsColsClass = (count: number): string => {
    if (count === 1) return "cols-1";
    if (count === 2) return "cols-2";
    if (count === 3 || count === 6) return "cols-3";
    if (count === 5) return "cols-5";
    if (count === 7) return "cols-7";
    return "cols-4";
  };

  const statsGridHtml = statGroups
    .map(
      (g) => `<div class="stats-group">
            <div class="stats-group-title ${g.toneClass}">${escapeHtml(g.title)}</div>
            <div class="stats-row-grid ${resolveStatsColsClass(g.cells.length)}">
              ${g.cells.join("\n              ")}
            </div>
          </div>`,
    )
    .join("\n          ");

  const liqRow =
    token.market.liquidityUsd !== null
      ? {
          icon:
            token.market.liquidityUsd >= 100_000
              ? ("ok" as const)
              : ("warn" as const),
          value: formatCompactUsd(token.market.liquidityUsd),
          cls:
            token.market.liquidityUsd >= 100_000
              ? "sec-val-ok"
              : "sec-val-warn",
        }
      : isMintRedeemRwa
        ? { icon: "neutral" as const, value: "Mint/Redeem", cls: "sec-val-muted" }
        : { icon: "neutral" as const, value: "—", cls: "sec-val-muted" };

  const holdersRow =
    token.market.holders !== null
      ? {
          icon:
            token.market.holders >= 1_000 ? ("ok" as const) : ("neutral" as const),
          value: formatInteger(token.market.holders),
          cls: "sec-val-ink",
        }
      : { icon: "neutral" as const, value: "—", cls: "sec-val-muted" };

  const topHoldersPct = token.risk.topHoldersPct ?? null;
  const distRow =
    topHoldersPct !== null && Number.isFinite(topHoldersPct)
      ? {
          icon:
            topHoldersPct <= 30
              ? ("ok" as const)
              : ("warn" as const),
          value: `${topHoldersPct.toFixed(1)}% top 10`,
          cls: topHoldersPct <= 30 ? "sec-val-ok" : "sec-val-warn",
        }
      : { icon: "neutral" as const, value: "—", cls: "sec-val-muted" };

  const devBalancePct = token.risk.devBalancePct ?? null;
  const devRowHtml =
    devBalancePct !== null && Number.isFinite(devBalancePct)
      ? `<div class="sec-row">
          <span class="sec-key">Creator / Dev Holding</span>
          <span class="sec-val ${devBalancePct <= 5 ? "sec-val-ok" : "sec-val-warn"} tnum">${buildSecurityDot(devBalancePct <= 5 ? "ok" : "warn")}<span>${escapeHtml(`${devBalancePct.toFixed(2)}%`)}</span></span>
        </div>`
      : "";

  const launchpadRowHtml =
    !isNativeGas && token.launchpad && token.launchpad !== "dex-native"
      ? `<div class="sec-row">
        <span class="sec-key">Launchpad Origin</span>
        <span class="sec-val sec-val-ink">${buildSecurityDot("ok")}<span>${escapeHtml(formatSourceLabel(token.launchpad))}</span></span>
      </div>`
      : "";

  const rugcheckScore = token.risk.rugcheckScore ?? null;
  const rugcheckRowHtml =
    rugcheckScore !== null && Number.isFinite(rugcheckScore)
      ? `<div class="sec-row">
          <span class="sec-key">RugCheck Risk Score</span>
          <span class="sec-val ${rugcheckScore <= 45 ? "sec-val-ok" : "sec-val-warn"} tnum">${buildSecurityDot(rugcheckScore <= 45 ? "ok" : "warn")}<span>${escapeHtml(`${Math.round(rugcheckScore)}/100`)}</span></span>
        </div>`
      : "";

  const lpLockedPct = token.risk.lpLockedPct ?? null;
  const lpLockRowHtml =
    lpLockedPct !== null && Number.isFinite(lpLockedPct)
      ? `<div class="sec-row">
          <span class="sec-key">LP Locked / Burned</span>
          <span class="sec-val ${lpLockedPct >= 80 ? "sec-val-ok" : "sec-val-ink"} tnum">${buildSecurityDot(lpLockedPct >= 80 ? "ok" : "neutral")}<span>${escapeHtml(`${lpLockedPct.toFixed(1)}%`)}</span></span>
        </div>`
      : "";

  const roundtripSellable = token.risk.roundtripSellable ?? null;
  const roundtripLossBps = token.risk.roundtripLossBps ?? null;
  const sellabilityRowHtml =
    roundtripSellable !== null
      ? `<div class="sec-row">
          <span class="sec-key">Round-Trip Sellability</span>
          <span class="sec-val ${roundtripSellable ? "sec-val-ok" : "sec-val-warn"} tnum">${buildSecurityDot(roundtripSellable ? "ok" : "warn")}<span>${escapeHtml(
            roundtripSellable
              ? roundtripLossBps !== null
                ? `Pass (${(roundtripLossBps / 100).toFixed(2)}% spread)`
                : "Pass"
              : "Sell-Route Blocked",
          )}</span></span>
        </div>`
      : "";

  const authorityContextRowHtml = token.risk.authorityContext
    ? `<div class="sec-row">
        <span class="sec-key">Authority Governance</span>
        <span class="sec-val sec-val-ink">${escapeHtml(token.risk.authorityContext)}</span>
      </div>`
    : "";

  const paletteCatalog = input.searchTokens ?? [token];
  const brandLogos = buildBrandLogoIndex([token, ...paletteCatalog]);

  const issuerRowHtml = token.issuer
    ? `<div class="meta-row">
        <div class="meta-key">Asset Issuer</div>
        <div class="meta-val">
          <a class="meta-issuer-link" href="/?issuer=${encodeURIComponent(token.issuer.id)}">
            ${renderBrandLogoHtml(token.issuer.id, token.issuer.name, brandLogos.resolveLogo(token.issuer.id), 18)}
            <span>${escapeHtml(token.issuer.name)}</span>
          </a>
        </div>
      </div>`
    : "";

  const originRowHtml = token.origin
    ? `<div class="meta-row">
        <div class="meta-key">Token Origin</div>
        <div class="meta-val">
          <span class="meta-pill">${escapeHtml(token.origin.label)}</span>
        </div>
      </div>`
    : "";

  const FILTERABLE_SOURCE_IDS = new Set([
    "pennysia",
    "tokens.xyz",
    "jupiter",
    "backpack",
    "sunrise",
    "sanctum",
    "raydium",
    "orca",
    "launchpads",
  ]);
  const rawUnifiedVenues =
    token.listedOn && token.listedOn.length > 0 ? token.listedOn : token.sources;
  const filteredVenues = isNativeGas
    ? rawUnifiedVenues.filter((v) => v !== "dex-native")
    : rawUnifiedVenues;
  const venueByLabel = new Map<string, string>();
  for (const v of filteredVenues) {
    const key = formatSourceLabel(v).trim().toLowerCase();
    const existing = venueByLabel.get(key);
    if (!existing) {
      venueByLabel.set(key, v);
    } else if (!FILTERABLE_SOURCE_IDS.has(existing) && FILTERABLE_SOURCE_IDS.has(v)) {
      venueByLabel.set(key, v);
    }
  }
  const unifiedVenues = Array.from(venueByLabel.values());
  const unifiedVenueIconsHtml =
    unifiedVenues.length > 0
      ? unifiedVenues
          .map((v) => {
            const label = formatSourceLabel(v);
            const safeLbl = escapeHtml(label);
            const logoHtml = renderBrandLogoHtml(
              v,
              label,
              brandLogos.resolveLogo(v),
              18,
            );
            return FILTERABLE_SOURCE_IDS.has(v)
              ? `<a class="venue-ico-btn" href="/?source=${encodeURIComponent(v)}" title="${safeLbl}" aria-label="${safeLbl}">${logoHtml}</a>`
              : `<span class="venue-ico-btn" title="${safeLbl}" aria-label="${safeLbl}">${logoHtml}</span>`;
          })
          .join("")
      : `<span class="meta-muted">&mdash;</span>`;

  const riskFlags = token.risk.flags ?? [];
  const cautionFlags = riskFlags.filter(
    (f) => f.severity === "warn" || f.severity === "critical",
  );
  const riskFlagsFootHtml =
    cautionFlags.length > 0
      ? `<div class="risk-flags-foot" aria-label="Caution flags">
          ${cautionFlags
            .map(
              (f) =>
                `<span class="risk-flag-chip sev-${escapeHtml(f.severity)}">${escapeHtml(f.label)}</span>`,
            )
            .join("")}
        </div>`
      : "";

  const secCautionKeys = new Set<string>();
  for (const f of cautionFlags) {
    if (f.code === "mint_authority_active" || f.code === "issuer_mint_authority") {
      secCautionKeys.add("mint_authority");
    } else if (f.code === "freeze_authority_active" || f.code === "issuer_freeze_authority") {
      secCautionKeys.add("freeze_authority");
    } else {
      secCautionKeys.add(f.code);
    }
  }
  if (token.advisory === "flagged") secCautionKeys.add("advisory_flagged");
  if (!isNativeGas && token.risk.mintAuthorityRevoked === false) secCautionKeys.add("mint_authority");
  if (!isNativeGas && token.risk.freezeAuthorityRevoked === false) secCautionKeys.add("freeze_authority");
  if (!isNativeGas && topHoldersPct !== null && Number.isFinite(topHoldersPct) && topHoldersPct > 30) secCautionKeys.add("high_top10_concentration");
  if (!isNativeGas && devBalancePct !== null && Number.isFinite(devBalancePct) && devBalancePct > 5) secCautionKeys.add("high_dev_balance");
  if (!isNativeGas && rugcheckScore !== null && Number.isFinite(rugcheckScore) && rugcheckScore > 45) secCautionKeys.add("rugcheck_warn");
  if (!isNativeGas && roundtripSellable === false) secCautionKeys.add("roundtrip_failed");
  const secCautionCount = secCautionKeys.size;

  const secSummaryPillHtml =
    secCautionCount > 0
      ? `<span class="sec-summary-pill is-warn">${secCautionCount} caution</span>`
      : `<span class="sec-summary-pill is-ok">All checks clear</span>`;

  // Security Right Card: Semi-Circular Arc Gauge + 4-Source Attestation Checklist
  const gauge = buildSemiCircleGaugeSvg(token.risk.organicScore);
  const attestations = [
    {
      label: "Pennysia Curated",
      attested: token.sources.includes("pennysia"),
    },
    {
      label: "Solana Foundation (tokens.xyz)",
      attested: token.sources.includes("tokens.xyz"),
    },
    {
      label: "Jupiter Verified",
      attested: token.sources.includes("jupiter"),
    },
    ...(token.sources.includes("sanctum")
      ? [{ label: "Sanctum Verified LST", attested: true }]
      : []),
    ...(token.sources.includes("raydium")
      ? [{ label: "Raydium Official List", attested: true }]
      : []),
    ...(token.sources.includes("orca")
      ? [{ label: "Orca Whitelisted", attested: true }]
      : []),
    ...(token.sources.includes("backpack")
      ? [{ label: "Backpack Exchange", attested: true }]
      : []),
    ...(token.sources.includes("sunrise")
      ? [{ label: "Sunrise (Wormhole)", attested: true }]
      : []),
    ...(token.sources.includes("launchpads")
      ? [
          {
            label: `Audited Launchpad (${token.launchpad ?? "RPC verified"})`,
            attested: true,
          },
        ]
      : []),
    {
      label: "CoinGecko",
      attested: token.sources.includes("coingecko"),
    },
  ];

  const attestationRowsHtml = attestations
    .map(
      (a) => `<div class="attest-row">
        <span class="attest-label">${escapeHtml(a.label)}</span>
        ${
          a.attested
            ? `<span class="attest-yes">${buildSecurityDot("ok")}<span>Attested</span></span>`
            : `<span class="attest-no">&mdash;</span>`
        }
      </div>`,
    )
    .join("\n");

  const listPillsHtml =
    token.lists.length > 0
      ? token.lists
          .map((listId) => {
            const spec = CURATED_LIST_SPECS.find((s) => s.id === listId);
            const label = spec ? spec.label : listId;
            return `<span class="meta-pill">${escapeHtml(label)}</span>`;
          })
          .join("")
      : `<span class="meta-muted">&mdash;</span>`;

  const overrideTag = token.sources.includes("kv-override")
    ? `<span class="override-tag">Operator override active</span>`
    : "";

  const rawAbout = input.profile?.description ?? buildAboutText(token);
  const aboutText = escapeHtml(rawAbout);
  const isLongAbout = rawAbout.length > 340;

  // In-memory logo index for stacked DEX pool pair icons (zero persistence)
  const poolLogoByMint = new Map<string, string>();
  const poolLogoByUpperSym = new Map<string, string>();
  for (const t of [token, ...(input.searchTokens ?? [])]) {
    const safeLg = t.logoUrl && isSafeHttpsUrl(t.logoUrl) ? t.logoUrl : null;
    if (!safeLg) continue;
    if (!poolLogoByMint.has(t.mint)) poolLogoByMint.set(t.mint, safeLg);
    const symKey = t.symbol.trim().toUpperCase();
    if (symKey && !poolLogoByUpperSym.has(symKey)) {
      poolLogoByUpperSym.set(symKey, safeLg);
    }
  }

  const renderPoolTokenIco = (
    logoUrl: string | null,
    symbol: string,
    roleClass: string,
  ): string => {
    const mono = escapeHtml(
      symbol.replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "?",
    );
    if (logoUrl && isSafeHttpsUrl(logoUrl)) {
      return `<span class="pool-tok-ico ${roleClass}" data-avatar><img class="tok-img" src="${escapeHtml(logoUrl)}" alt="" width="24" height="24" loading="lazy" decoding="async" referrerpolicy="no-referrer" aria-hidden="true" /><span class="tok-mono" hidden>${mono}</span></span>`;
    }
    return `<span class="pool-tok-ico ${roleClass}"><span class="tok-mono">${mono}</span></span>`;
  };

  // Build Solana Markets table HTML (when live GeckoTerminal pools exist)
  const marketsSectionHtml =
    pools.length > 0
      ? `<section class="detail-section" aria-label="Solana DEX markets">
          <div class="section-head-row">
            <h2 class="section-heading">Solana Markets</h2>
            <span class="section-sub">${isNativeGas ? "Top live DEX pools (settled via Wrapped SOL)" : "Top live DEX pools"}</span>
          </div>
          <div class="markets-card">
            <div class="markets-scroll">
              <table class="markets-table">
                <thead>
                  <tr>
                    <th>Pool</th>
                    <th class="col-dex">DEX</th>
                    <th class="col-num">Liquidity</th>
                    <th class="col-num">24H Volume</th>
                    <th class="col-num col-trades">24H Trades</th>
                  </tr>
                </thead>
                <tbody>
                  ${pools
                    .map((p) => {
                      const poolUrl = escapeHtml(
                        `https://solscan.io/account/${encodeURIComponent(p.poolAddress)}`,
                      );
                      const [parsedBaseSym, parsedQuoteSym] = parsePoolPairSymbols(
                        p.pairName,
                      );
                      const baseSym = p.baseSymbol || parsedBaseSym;
                      const quoteSym = p.quoteSymbol || parsedQuoteSym;
                      const baseLogo =
                        (p.baseMint ? poolLogoByMint.get(p.baseMint) : null) ??
                        (p.baseLogoUrl && isSafeHttpsUrl(p.baseLogoUrl)
                          ? p.baseLogoUrl
                          : null) ??
                        poolLogoByUpperSym.get(baseSym.trim().toUpperCase()) ??
                        null;
                      const quoteLogo =
                        (p.quoteMint ? poolLogoByMint.get(p.quoteMint) : null) ??
                        (p.quoteLogoUrl && isSafeHttpsUrl(p.quoteLogoUrl)
                          ? p.quoteLogoUrl
                          : null) ??
                        poolLogoByUpperSym.get(quoteSym.trim().toUpperCase()) ??
                        null;
                      return `<tr>
                        <td>
                          <a class="pool-link" href="${poolUrl}" target="_blank" rel="noopener noreferrer">
                            <span class="pool-pair-logos" aria-hidden="true">
                              ${renderPoolTokenIco(baseLogo, baseSym, "pool-tok-base")}
                              ${renderPoolTokenIco(quoteLogo, quoteSym, "pool-tok-quote")}
                            </span>
                            <span class="pool-link-text">
                              <span class="pool-pair">${escapeHtml(p.pairName)}</span>
                              <span class="pool-addr">${escapeHtml(shortenMint(p.poolAddress))} &#8599;<span class="pool-dex-inline"> &middot; ${escapeHtml(p.dexLabel)}</span></span>
                            </span>
                          </a>
                        </td>
                        <td class="col-dex"><span class="dex-pill">${escapeHtml(p.dexLabel)}</span></td>
                        <td class="col-num tnum">${escapeHtml(formatCompactUsd(p.liquidityUsd))}</td>
                        <td class="col-num tnum">${escapeHtml(formatCompactUsd(p.volume24hUsd))}</td>
                        <td class="col-num col-trades tnum">${escapeHtml(formatInteger(p.trades24h))}</td>
                      </tr>`;
                    })
                    .join("\n")}
                </tbody>
              </table>
            </div>
          </div>
        </section>`
      : "";

  // Build Related Variants grid HTML (matching tokens.xyz Variants cards)
  const variantsSectionHtml =
    related.items.length > 0
      ? `<section class="detail-section" id="variants-section" aria-label="Related token variants">
          <div class="section-head-row">
            <h2 class="section-heading">${escapeHtml(related.title)}</h2>
            <span class="section-sub">${related.items.length} ${related.items.length === 1 ? "asset" : "assets"}</span>
          </div>
          <div class="variants-grid">
            ${related.items
              .map((v) => {
                const vHref = `/token/${encodeURIComponent(v.mint)}`;
                const vMono = escapeHtml(v.symbol.slice(0, 2).toUpperCase());
                const vAvatar =
                  v.logoUrl && isSafeHttpsUrl(v.logoUrl)
                    ? `<span class="tok-avatar" data-avatar><img class="tok-img" src="${escapeHtml(v.logoUrl)}" alt="${escapeHtml(v.symbol)} icon" width="28" height="28" loading="lazy" decoding="async" referrerpolicy="no-referrer" /><span class="tok-mono" hidden>${vMono}</span></span>`
                    : `<span class="tok-avatar"><span class="tok-mono">${vMono}</span></span>`;
                const vDelta = formatChangePct(v.market.change24hPct);
                return `<a class="variant-card" href="${vHref}">
                  <div class="variant-top">
                    ${vAvatar}
                    <div class="variant-id">
                      <div class="variant-name-row">
                        <span class="variant-name">${escapeHtml(v.symbol)}</span>
                      </div>
                      <div class="variant-sym">${escapeHtml(v.name)}</div>
                    </div>
                  </div>
                  <div class="variant-metrics">
                    <div>
                      <div class="variant-mlabel">Price</div>
                      <div class="variant-mval tnum">${escapeHtml(formatPriceUsd(v.market.priceUsd))}</div>
                    </div>
                    <div class="variant-mright">
                      <div class="variant-mlabel">24H Vol</div>
                      <div class="variant-mval tnum">${escapeHtml(formatCompactUsd(v.market.volume24hUsd))}</div>
                    </div>
                    <div class="variant-mright">
                      <div class="variant-mlabel">1D</div>
                      <div class="variant-mval tnum tone-${vDelta.tone}">${escapeHtml(vDelta.text)}</div>
                    </div>
                  </div>
                </a>`;
              })
              .join("\n")}
          </div>
        </section>`
      : "";

  const paletteDups = computeDuplicateSymbolSet(paletteCatalog);
  const catalogDeferred = paletteCatalog.length > 100 && Boolean(input.tickToken);
  const inlinePaletteCatalog: RegistryToken[] = [];
  if (catalogDeferred) {
    inlinePaletteCatalog.push(token);
    for (const item of paletteCatalog) {
      if (item.mint === token.mint) continue;
      inlinePaletteCatalog.push(item);
      if (inlinePaletteCatalog.length >= 100) break;
    }
  }
  const paletteList = catalogDeferred ? inlinePaletteCatalog : paletteCatalog;
  const detailClientData = safeJsonForScript({
    mint: token.mint,
    tickToken: input.tickToken ?? "",
    catalogDeferred,
    paletteTokens: paletteList.map((t, idx) =>
      toCompactPaletteToken(t, paletteDups, idx < 36),
    ),
    updatedAt,
    latestPriceText: formatPriceUsd(token.market.priceUsd),
    latestDateText: `Observed ${updatedDate} UTC`,
    chart: spark7d
      ? {
          full: spark7d,
          day: spark24h ?? spark7d,
          month: spark1m,
          year: spark1y,
          change24h: token.market.change24hPct,
          change7d: effectiveChange7dPct,
          change1m: change1mPct,
          change1y: change1yPct,
          volFull: vol7d,
          volDirFull: volDir7d,
          volRollingFull: volRolling7d,
          volDay: vol24h,
          volDirDay: volDir24h,
          volMonth: vol1m,
          volDirMonth: volDir1m,
          volYear: vol1y,
          volDirYear: volDir1y,
          xLabels7d: buildXAxisDateLabels(updatedAt, "7d"),
          xLabels24h: buildXAxisDateLabels(updatedAt, "24h"),
          xLabels1m: buildXAxisDateLabels(updatedAt, "1m"),
          xLabels1y: buildXAxisDateLabels(updatedAt, "1y"),
        }
      : null,
  });

  return `<!doctype html>
${renderHtmlTagOpen(input.theme)}
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeName} ($${safeSymbol}) | Pennysia Tokens</title>
  ${PENNYSIA_BRAND_HEAD_LINKS}
  ${renderSeoHeadMeta({
    title: `${token.symbol} (${token.name}) | Pennysia Tokens`,
    description: `Live price, volume charts, on-chain security signals, Solana DEX pools, and multi-source attestations for ${token.name} ($${token.symbol}) on Pennysia Tokens.`,
    canonicalPath: `/token/${encodeURIComponent(token.mint)}`,
    siteOrigin: input.siteOrigin,
    ogType: "website",
    imageAlt: `${token.name} (${token.symbol}) on Pennysia Tokens`,
    nonce: input.nonce,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: `${token.name} ($${token.symbol}) | Pennysia Tokens`,
      url: `${(input.siteOrigin || "https://tokens.pennysia.com").replace(/\/+$/, "")}/token/${encodeURIComponent(token.mint)}`,
      about: {
        "@type": "FinancialProduct",
        name: token.name,
        alternateName: token.symbol,
        ...(hasMintAddress ? { identifier: token.mint } : {}),
      },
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
    /* Breadcrumb */
    .breadcrumb {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 24px 0 18px;
      font-size: 13px;
      color: var(--text-low);
    }

    .breadcrumb a {
      color: var(--text-low);
      text-decoration: none;
      transition: color 120ms ease;
    }

    .breadcrumb a:hover { color: var(--text-extra-high); }
    .crumb-sep { color: var(--text-extra-low); }
    .crumb-current { color: var(--text-extra-high); font-weight: 500; }

    /* Caution Banner */
    .caution-banner {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 13px 16px;
      margin-bottom: 20px;
      border-radius: 12px;
      border: 1px solid var(--warn-border);
      background: var(--warn-bg);
      color: var(--warn);
      font-size: 13.5px;
      line-height: 1.45;
    }

    .caution-icon {
      flex: 0 0 auto;
      margin-top: 1px;
    }

    /* Identity Header Row */
    .id-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 20px;
      padding-bottom: 26px;
      border-bottom: 1px solid var(--border-light);
    }

    .id-left {
      display: flex;
      align-items: flex-start;
      gap: 16px;
      min-width: 0;
    }

    .id-body { min-width: 0; }

    .id-title-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .id-title-row h1 {
      margin: 0;
      display: inline-flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 28px;
      font-weight: 500;
      letter-spacing: -0.025em;
      line-height: 1.15;
      color: var(--text-extra-high);
    }

    .id-name-muted {
      font-size: 18px;
      font-weight: 400;
      letter-spacing: -0.01em;
      color: var(--text-low);
    }

    .id-pills {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 7px;
      margin-top: 10px;
    }

    .id-pill {
      display: inline-flex;
      align-items: center;
      height: 28px;
      padding: 0 10px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--surface);
      color: var(--text-medium);
      font-size: 12px;
      font-weight: 500;
      white-space: nowrap;
    }

    .id-pill-sources {
      font-size: 11px;
      letter-spacing: 0.04em;
      font-weight: 600;
    }

    .id-pill-hours {
      font-size: 11px;
      font-weight: 500;
      color: var(--text-low);
    }

    .id-icon-links {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      flex: 0 0 auto;
    }

    .icon-circle-btn {
      width: 36px;
      height: 36px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--card);
      color: var(--text-medium);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      text-decoration: none;
      transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease;
    }

    .icon-circle-btn:hover {
      border-color: var(--border-medium);
      background: var(--surface);
      color: var(--text-extra-high);
    }

    /* 2-Column Editorial Layout */
    .detail-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 340px;
      gap: 36px;
      align-items: start;
      margin-top: 28px;
    }

    .detail-main { min-width: 0; }

    /* Price & Area Chart */
    .price-block {
      margin-bottom: 16px;
    }

    .price-row {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 12px;
    }

    .price-hero {
      font-size: 36px;
      font-weight: 600;
      letter-spacing: -0.03em;
      line-height: 1.1;
      color: var(--text-extra-high);
    }

    .price-delta {
      font-size: 15px;
      font-weight: 600;
    }

    .price-date {
      margin-top: 4px;
      font-size: 12.5px;
      color: var(--text-low);
    }

    .chart-wrap {
      margin-top: 12px;
    }

    .dot-chart-svg {
      display: block;
      width: 100%;
      height: auto;
      aspect-ratio: 720 / 264;
      touch-action: none;
      cursor: crosshair;
      overflow: visible;
    }

    .chart-axis-label {
      font-family: var(--font-sans);
      font-size: 10.5px;
      fill: var(--chart-axis);
      font-variant-numeric: tabular-nums;
    }

    .chart-pill-text {
      font-family: var(--font-sans);
      font-size: 10.5px;
      font-weight: 600;
      fill: #ffffff;
      font-variant-numeric: tabular-nums;
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) .chart-pill-text {
        fill: #0f0f0f;
      }
    }

    :root[data-theme="dark"] .chart-pill-text {
      fill: #0f0f0f;
    }

    .chart-hover-bubble {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 6px 8px;
      border: 1px solid var(--border-medium);
      border-radius: 6px;
      background: var(--card);
      box-shadow: var(--shadow-2);
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }

    .chart-hover-val {
      color: var(--text-extra-high);
      font-size: 11px;
      font-weight: 600;
      line-height: 1.2;
    }

    .chart-hover-meta {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px;
      color: var(--text-low);
      font-size: 9.5px;
      line-height: 1.25;
    }

    .chart-hover-up {
      color: var(--chart-up);
      font-weight: 600;
    }

    .chart-hover-down {
      color: var(--chart-down);
      font-weight: 600;
    }

    .chart-hover-vol {
      color: var(--text-low);
      font-size: 9.5px;
      line-height: 1.25;
      border-top: 1px solid var(--border-light);
      padding-top: 2px;
      margin-top: 1px;
    }

    @keyframes liveDotRingPulse {
      0% { transform: scale(0.8); opacity: 0.85; }
      70% { transform: scale(2.15); opacity: 0; }
      100% { transform: scale(2.15); opacity: 0; }
    }

    @keyframes liveDotHaloPulse {
      0%, 100% { opacity: 0.16; }
      50% { opacity: 0.42; }
    }

    @keyframes liveDotCoreBlink {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.58; transform: scale(1.12); }
    }

    .live-dot-ring,
    .live-dot-halo,
    .live-dot-core {
      transform-box: fill-box;
      transform-origin: center;
      transition: cx 480ms cubic-bezier(0.22, 1, 0.36, 1), cy 480ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .live-dot-ring {
      animation: liveDotRingPulse 1.8s ease-out infinite;
    }

    .live-dot-halo {
      animation: liveDotHaloPulse 1.8s ease-in-out infinite;
    }

    .live-dot-core {
      animation: liveDotCoreBlink 1.8s ease-in-out infinite;
    }

    @media (prefers-reduced-motion: reduce) {
      .live-dot-ring,
      .live-dot-halo,
      .live-dot-core {
        animation: none;
        transition: none;
      }
      .live-dot-ring { opacity: 0; }
      .live-dot-halo { opacity: 0.22; }
    }

    .chart-controls {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-top: 12px;
      padding-top: 12px;
      border-top: 1px solid var(--border-light);
    }

    /* Pennysia main-app segmented rangeTabs (Depth.module.css) */
    .range-switch {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border: 1px solid var(--border-light);
      border-radius: 10px;
      background: var(--surface);
    }

    .range-btn {
      height: 26px;
      padding: 0 11px;
      border: none;
      border-radius: 7px;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .range-btn:hover:not(:disabled) { color: var(--text-extra-high); }

    .range-btn:disabled {
      opacity: 0.38;
      cursor: not-allowed;
    }

    .range-btn.is-active {
      background: var(--selected);
      color: var(--text-extra-high);
      font-weight: 600;
      box-shadow: var(--shadow-1);
    }

    .chart-source-note {
      font-size: 12px;
      color: var(--text-extra-low);
    }

    .chart-source-link {
      color: inherit;
      text-decoration: underline;
      text-decoration-color: var(--border-medium);
      text-underline-offset: 2px;
    }

    .chart-source-link:hover {
      color: var(--text-high);
      text-decoration-color: currentColor;
    }

    .chart-empty-frame {
      margin-top: 14px;
      height: 176px;
      border-radius: 14px;
      border: 1px solid var(--border-light);
      background: var(--card);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 20px;
      gap: 12px;
    }

    .chart-empty-frame .dot-empty-track { height: 42px; }

    .chart-empty-sub {
      font-size: 12px;
      color: var(--text-low);
    }

    /* Editorial Sections */
    .detail-section {
      margin-top: 36px;
    }

    .section-heading {
      margin: 0 0 16px;
      font-size: 20px;
      font-weight: 500;
      letter-spacing: -0.015em;
      color: var(--text-extra-high);
    }

    /* Stats Categorized Hairline Frame */
    .stats-grid {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--border-light);
      border-radius: 14px;
      background: transparent;
      overflow: hidden;
    }

    .stats-group + .stats-group {
      border-top: 1px solid var(--border-light);
    }

    .stats-group-title {
      padding: 10px 14px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-high);
      border-bottom: 1px solid var(--border-light);
    }

    .stats-group-title.stats-tone-violet {
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--promo-violet) 24%, var(--card)) 0%,
        color-mix(in srgb, var(--promo-violet-end) 8%, transparent) 68%,
        transparent 100%
      );
      color: color-mix(in srgb, var(--promo-violet) 40%, var(--text-extra-high));
    }

    .stats-group-title.stats-tone-blue {
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--promo-blue) 24%, var(--card)) 0%,
        color-mix(in srgb, var(--promo-blue-end) 8%, transparent) 68%,
        transparent 100%
      );
      color: color-mix(in srgb, var(--promo-blue) 40%, var(--text-extra-high));
    }

    .stats-group-title.stats-tone-green {
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--promo-green) 24%, var(--card)) 0%,
        color-mix(in srgb, var(--promo-green-end) 8%, transparent) 68%,
        transparent 100%
      );
      color: color-mix(in srgb, var(--promo-green) 40%, var(--text-extra-high));
    }

    html[data-theme="light"] .stats-group-title.stats-tone-violet {
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--promo-violet) 18%, var(--card)) 0%,
        color-mix(in srgb, var(--promo-violet-end) 6%, transparent) 68%,
        transparent 100%
      );
      color: color-mix(in srgb, var(--promo-violet) 34%, var(--text-extra-high));
    }

    html[data-theme="light"] .stats-group-title.stats-tone-blue {
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--promo-blue) 18%, var(--card)) 0%,
        color-mix(in srgb, var(--promo-blue-end) 6%, transparent) 68%,
        transparent 100%
      );
      color: color-mix(in srgb, var(--promo-blue) 34%, var(--text-extra-high));
    }

    html[data-theme="light"] .stats-group-title.stats-tone-green {
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--promo-green) 18%, var(--card)) 0%,
        color-mix(in srgb, var(--promo-green-end) 6%, transparent) 68%,
        transparent 100%
      );
      color: color-mix(in srgb, var(--promo-green) 34%, var(--text-extra-high));
    }

    .stats-row-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      overflow: hidden;
    }

    .stats-row-grid.cols-1 { grid-template-columns: minmax(0, 1fr); }
    .stats-row-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .stats-row-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .stats-row-grid.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .stats-row-grid.cols-5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
    .stats-row-grid.cols-7 { grid-template-columns: repeat(12, minmax(0, 1fr)); }
    .stats-row-grid.cols-7 > .stat-cell { grid-column: span 3; }
    .stats-row-grid.cols-7 > .stat-cell:nth-child(n + 5) { grid-column: span 4; }

    .stat-cell {
      padding: 14px 14px;
      margin: 0 -1px -1px 0;
      border-bottom: 1px solid var(--border-light);
      border-right: 1px solid var(--border-light);
    }

    .stat-label {
      font-size: 12px;
      color: var(--text-low);
      margin-bottom: 5px;
    }

    .stat-val {
      font-size: 16px;
      font-weight: 600;
      color: var(--text-extra-high);
      letter-spacing: -0.015em;
    }

    .stat-val.tone-pos { color: var(--pos); }
    .stat-val.tone-neg { color: var(--neg); }
    .stat-val.tone-flat { color: var(--text-low); }

    .stat-src {
      margin-top: 3px;
      font-size: 10.5px;
      font-weight: 500;
      color: var(--text-extra-low);
      letter-spacing: 0.01em;
    }

    .stat-info {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 14px;
      height: 14px;
      margin-left: 4px;
      border-radius: 9999px;
      border: 1px solid var(--border-medium);
      color: var(--text-extra-low);
      font-size: 9.5px;
      font-weight: 600;
      vertical-align: middle;
      cursor: help;
    }

    .section-head-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }

    .section-head-row .section-heading { margin: 0; }

    .section-sub {
      font-size: 12.5px;
      color: var(--text-low);
    }

    /* Solana Markets Table */
    .markets-card {
      border: 1px solid var(--border-light);
      border-radius: 14px;
      background: transparent;
      overflow: hidden;
    }

    .markets-scroll {
      width: 100%;
      overflow-x: auto;
    }

    .markets-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    .markets-table thead th {
      font-size: 11.5px;
      font-weight: 500;
      color: var(--muted-head);
      padding: 11px 16px;
      border-bottom: 1px solid var(--border-light);
      background: var(--surface);
      white-space: nowrap;
    }

    .markets-table tbody tr {
      border-bottom: 1px solid var(--border-light);
      transition: background-color 100ms ease;
    }

    .markets-table tbody tr:last-child { border-bottom: none; }
    .markets-table tbody tr:hover { background: var(--row-hover); }

    .markets-table td {
      padding: 12px 16px;
      font-size: 13.5px;
      color: var(--text-high);
      vertical-align: middle;
    }

    .markets-table th.col-num,
    .markets-table td.col-num {
      text-align: right;
      white-space: nowrap;
    }

    .pool-link {
      display: flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      color: var(--text-extra-high);
    }

    .pool-link-text {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }

    .pool-pair-logos {
      display: inline-flex;
      align-items: center;
      flex: 0 0 auto;
    }

    .pool-tok-ico {
      position: relative;
      width: 24px;
      height: 24px;
      border-radius: 9999px;
      overflow: hidden;
      background: var(--surface);
      border: 2px solid var(--bg);
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 24px;
    }

    .pool-tok-base {
      z-index: 2;
    }

    .pool-tok-quote {
      z-index: 1;
      margin-left: -8px;
    }

    .pool-tok-ico .tok-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    .pool-tok-ico .tok-mono {
      font-size: 9px;
      font-weight: 600;
      color: var(--text-medium);
      line-height: 1;
    }

    .pool-pair {
      font-weight: 600;
      font-size: 13.5px;
      white-space: nowrap;
    }

    .pool-link:hover .pool-pair { text-decoration: underline; }

    .pool-addr {
      font-family: var(--font-mono);
      font-size: 11.5px;
      color: var(--text-low);
      white-space: nowrap;
    }

    .pool-dex-inline { display: none; font-family: var(--font-sans); }

    .dex-pill {
      display: inline-flex;
      align-items: center;
      height: 24px;
      padding: 0 9px;
      border-radius: 9999px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      font-size: 12px;
      font-weight: 500;
      color: var(--text-high);
      white-space: nowrap;
    }

    /* Related Variants Cards Grid */
    #variants-section {
      scroll-margin-top: 84px;
    }

    @keyframes variantsTargetPulse {
      0% {
        border-color: color-mix(in srgb, var(--promo-blue) 68%, var(--border-medium));
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--promo-blue) 18%, transparent);
      }
      100% {
        border-color: var(--border-light);
        box-shadow: none;
      }
    }

    .variants-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }

    .variant-card {
      border: 1px solid var(--border-light);
      border-radius: 14px;
      background: transparent;
      padding: 14px 16px;
      text-decoration: none;
      color: var(--text-extra-high);
      display: flex;
      flex-direction: column;
      gap: 12px;
      transition: border-color 120ms ease, box-shadow 120ms ease;
    }

    .variant-card:hover {
      border-color: var(--border-medium);
      box-shadow: var(--shadow-2);
    }

    #variants-section.is-scroll-target .variant-card {
      animation: variantsTargetPulse 900ms ease;
    }

    @media (prefers-reduced-motion: reduce) {
      #variants-section.is-scroll-target .variant-card {
        animation: none;
      }
    }

    .variant-top {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }

    .variant-id { min-width: 0; }

    .variant-name-row {
      display: flex;
      align-items: center;
      gap: 5px;
    }

    .variant-name {
      font-size: 14px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .variant-sym {
      font-size: 12px;
      color: var(--text-low);
    }

    .variant-metrics {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      padding-top: 10px;
      border-top: 1px solid var(--border-light);
    }

    .variant-mright { text-align: right; }

    .variant-mlabel {
      font-size: 11px;
      color: var(--text-low);
      margin-bottom: 2px;
    }

    .variant-mval {
      font-size: 13px;
      font-weight: 600;
      color: var(--text-high);
    }

    .variant-mval.tone-pos { color: var(--pos); }
    .variant-mval.tone-neg { color: var(--neg); }
    .variant-mval.tone-flat { color: var(--text-low); }

    .variants-jump-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 28px;
      padding: 0 10px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--card);
      color: var(--text-high);
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: 0.03em;
      text-decoration: none;
      transition: background-color 120ms ease, border-color 120ms ease;
    }

    .variants-jump-pill:hover {
      background: var(--surface);
      border-color: var(--border-medium);
    }

    .gauge-card-sub {
      font-size: 11.5px;
      color: var(--text-low);
      margin-bottom: 4px;
    }

    .about-body.is-clamped {
      display: -webkit-box;
      -webkit-line-clamp: 5;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .about-toggle-btn {
      margin-top: 10px;
      padding: 0;
      border: none;
      background: transparent;
      color: var(--text-extra-high);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }

    .about-toggle-btn:hover { text-decoration: underline; }

    /* Security 2-Card Layout */
    .security-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }

    .sec-card {
      border: 1px solid var(--border-light);
      border-radius: 14px;
      background: transparent;
      padding: 18px 20px;
    }

    .sec-card-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 12px;
      margin-bottom: 12px;
      border-bottom: 1px solid var(--border-light);
    }

    .sec-card-title {
      font-size: 13.5px;
      font-weight: 600;
      color: var(--text-extra-high);
      letter-spacing: -0.01em;
    }

    .sec-card-sub {
      font-size: 11.5px;
      color: var(--text-low);
      margin-top: 2px;
    }

    .sec-summary-pill {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      height: 22px;
      padding: 0 8px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
    }

    .sec-summary-pill.is-ok {
      background: var(--pos-bg);
      color: var(--pos);
    }

    .sec-summary-pill.is-warn {
      background: var(--warn-bg);
      color: var(--warn);
    }

    .risk-flags-foot {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding-top: 12px;
      margin-top: 10px;
      border-top: 1px solid var(--border-light);
    }

    .risk-flag-chip {
      display: inline-flex;
      align-items: center;
      height: 22px;
      padding: 0 8px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 500;
      letter-spacing: -0.005em;
      white-space: nowrap;
    }

    .risk-flag-chip.sev-pass {
      background: var(--pos-bg);
      color: var(--pos);
      border: 1px solid var(--pos-badge);
    }

    .risk-flag-chip.sev-warn {
      background: var(--warn-bg);
      color: var(--warn);
      border: 1px solid color-mix(in srgb, var(--warn) 32%, transparent);
    }

    .risk-flag-chip.sev-critical {
      background: var(--neg-bg);
      color: var(--neg);
      border: 1px solid color-mix(in srgb, var(--neg) 35%, transparent);
    }

    .peg-box {
      padding-bottom: 14px;
      margin-bottom: 12px;
      border-bottom: 1px solid var(--border-light);
    }

    .peg-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .peg-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--text-extra-high);
    }

    .peg-sub {
      font-size: 11.5px;
      color: var(--text-low);
    }

    .peg-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 24px;
      padding: 0 10px;
      border-radius: 9999px;
      font-size: 12px;
      font-weight: 600;
    }

    .peg-pill-ok {
      background: var(--pos-badge);
      color: var(--pos);
    }

    .peg-pill-warn {
      background: var(--warn-badge);
      color: var(--warn);
    }

    .peg-dot {
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      background: currentColor;
    }

    .peg-readout {
      margin-top: 8px;
      font-size: 14px;
      font-weight: 600;
      color: var(--text-extra-high);
    }

    .peg-vs {
      font-weight: 400;
      color: var(--text-low);
      font-size: 12.5px;
    }

    .sec-list {
      display: flex;
      flex-direction: column;
    }

    .sec-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 11px 0;
      border-bottom: 1px solid var(--border-light);
      font-size: 13.5px;
    }

    .sec-row:first-child { padding-top: 2px; }
    .sec-row:last-child { border-bottom: none; padding-bottom: 2px; }

    .sec-key {
      color: var(--text-medium);
      font-size: 13px;
    }

    .sec-val {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 13px;
      text-align: right;
    }

    .sec-dot {
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      flex: 0 0 6px;
    }

    .sec-dot-ok { background: var(--pos); }
    .sec-dot-warn { background: var(--warn); }
    .sec-dot-neutral { background: var(--text-extra-low); }

    .sec-val-ok { font-weight: 600; color: var(--pos); }
    .sec-val-warn { font-weight: 600; color: var(--warn); }
    .sec-val-ink { font-weight: 600; color: var(--text-extra-high); }
    .sec-val-muted { font-weight: 500; color: var(--text-low); }

    /* Gauge + Attestation Card */
    .gauge-card-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--text-medium);
      margin-bottom: 6px;
    }

    .gauge-wrap {
      display: flex;
      justify-content: center;
      padding: 4px 0 12px;
    }

    .gauge-svg { display: block; }

    .gauge-val {
      font-family: var(--font-sans);
      font-size: 26px;
      font-weight: 700;
      fill: var(--text-extra-high);
      font-variant-numeric: tabular-nums;
    }

    .gauge-val-none { fill: var(--text-extra-low); }

    .gauge-denom {
      font-size: 13px;
      font-weight: 500;
      fill: var(--text-low);
    }

    .gauge-sub {
      font-family: var(--font-sans);
      font-size: 12.5px;
      font-weight: 600;
      fill: var(--text-low);
    }

    .gauge-tier-high { fill: var(--pos); }
    .gauge-tier-mid { fill: var(--warn); }
    .gauge-tier-low { fill: var(--neg); }
    .gauge-tier-none { fill: var(--text-low); }

    .attest-list {
      border-top: 1px solid var(--border-light);
      padding-top: 10px;
      display: flex;
      flex-direction: column;
    }

    .attest-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 7px 0;
      font-size: 12.5px;
    }

    .attest-label { color: var(--text-medium); }

    .attest-yes {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 500;
      color: var(--pos);
    }

    .attest-no { color: var(--text-extra-low); }

    /* Copy Icon Controls (header & sidebar) */
    .id-mint-copy {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 24px;
      padding: 0 2px;
      border: none;
      background: transparent;
      color: var(--text-low);
      font-family: var(--font-mono);
      font-size: 12.5px;
      cursor: pointer;
      transition: color 120ms ease;
    }

    .id-mint-copy:hover { color: var(--text-extra-high); }
    .id-mint-copy.is-copied { color: var(--pos); }

    .copy-ico-slot {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 15px;
      height: 15px;
      flex: 0 0 15px;
      color: var(--text-extra-low);
      transition: color 120ms ease;
    }

    .copy-ico-done { display: none; }
    .is-copied .copy-ico-default { display: none; }
    .is-copied .copy-ico-done { display: block; color: var(--pos); }
    .id-mint-copy:hover .copy-ico-slot,
    .inspect-copy:hover .copy-ico-slot { color: var(--text-extra-high); }

    /* Unified Right-Column Metadata Card (flat borderless) */
    .meta-card {
      border: none;
      border-top: 1px solid var(--border-light);
      border-radius: 0;
      background: transparent;
      padding: 16px 2px 0;
    }

    .meta-section-title {
      margin: 0 0 8px;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--text-low);
    }

    .meta-row {
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 10px 0;
      border-bottom: 1px solid var(--border-light);
      font-size: 13px;
    }

    .meta-row:last-child { border-bottom: none; padding-bottom: 0; }

    .meta-key {
      color: var(--text-low);
      font-size: 11.5px;
    }

    .meta-val {
      text-align: left;
      color: var(--text-extra-high);
      min-width: 0;
      word-break: break-word;
    }

    .meta-mono {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-medium);
    }

    .meta-issuer-link {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      color: var(--text-extra-high);
      font-size: 13px;
      font-weight: 500;
      text-decoration: none;
    }

    .meta-issuer-link:hover { text-decoration: underline; }

    .venue-icons {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .venue-ico-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: transparent;
      text-decoration: none;
      transition: border-color 120ms ease, background-color 120ms ease, transform 120ms ease;
    }

    a.venue-ico-btn:hover {
      border-color: var(--border-medium);
      background: var(--surface);
      transform: translateY(-1px);
    }

    .meta-pills {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-start;
      gap: 6px;
    }

    .meta-pill {
      display: inline-flex;
      align-items: center;
      height: 24px;
      padding: 0 9px;
      border-radius: 9999px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      font-size: 12px;
      font-weight: 500;
      color: var(--text-high);
      text-decoration: none;
    }

    a.meta-pill-link {
      transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease;
    }

    a.meta-pill-link:hover {
      border-color: var(--border-medium);
      background: var(--card);
      color: var(--text-extra-high);
    }

    .meta-muted { color: var(--text-low); font-size: 13px; }
    .meta-notes { color: var(--text-medium); line-height: 1.5; }

    .override-tag {
      display: inline-block;
      margin-top: 6px;
      padding: 2px 8px;
      border-radius: 9999px;
      background: var(--warn-badge);
      color: var(--warn);
      font-size: 11px;
      font-weight: 600;
    }

    /* Right Sticky Sidebar */
    .detail-aside {
      position: sticky;
      top: 84px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .inspect-copy {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 0;
      border: none;
      background: transparent;
      text-align: left;
      cursor: pointer;
      font-family: inherit;
      color: inherit;
    }

    .inspect-code {
      font-family: var(--font-mono);
      font-size: 11.5px;
      color: var(--text-high);
      word-break: break-all;
    }

    .about-section {
      border: none;
      background: transparent;
      padding: 0 2px;
    }

    .about-title {
      margin: 0 0 10px;
      font-size: 15px;
      font-weight: 600;
      color: var(--text-extra-high);
      letter-spacing: -0.015em;
    }

    .about-body {
      margin: 0;
      font-size: 13.5px;
      line-height: 1.6;
      color: var(--text-medium);
    }

    @media (max-width: 960px) {
      .detail-grid { grid-template-columns: 1fr; gap: 28px; }
      .detail-aside { position: static; }
    }

    @media (max-width: 720px) {
      .id-header {
        flex-direction: column;
        gap: 14px;
        padding-bottom: 20px;
      }
      .id-left {
        width: 100%;
        gap: 12px;
      }
      .id-title-row h1 { font-size: 24px; }
      .id-name-muted { font-size: 16px; }
      .stats-row-grid,
      .stats-row-grid.cols-3,
      .stats-row-grid.cols-4,
      .stats-row-grid.cols-5,
      .stats-row-grid.cols-7 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .stats-row-grid.cols-7 > .stat-cell { grid-column: auto; }
      .stats-row-grid > .stat-cell:last-child:nth-child(odd) { grid-column: 1 / -1; }
      .markets-table .col-trades { display: none; }
      .markets-table thead th,
      .markets-table td {
        padding: 10px 10px;
        font-size: 12.5px;
      }
      .dex-pill {
        height: 22px;
        padding: 0 7px;
        font-size: 11px;
      }
      .security-grid { grid-template-columns: 1fr; }
      .variants-grid { grid-template-columns: 1fr; }
      .meta-row { flex-direction: column; gap: 6px; }
      .meta-val { text-align: left; }
      .meta-pills { justify-content: flex-start; }
    }

    @media (max-width: 560px) {
      .markets-table .col-dex { display: none; }
      .pool-dex-inline { display: inline; }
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
    @media (prefers-reduced-motion: reduce) {
      .is-tick-up, .is-tick-down { animation: none; }
    }
  </style>
  <style id="theme-wave-dyn" nonce="${safeNonce}"></style>
</head>
<body>
  ${renderStickyHeaderHtml(tradeBaseUrl)}

  <div class="page-shell">
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="/">Tokens</a>
      <span class="crumb-sep" aria-hidden="true">&rsaquo;</span>
      <span class="crumb-current">${safeName}</span>
    </nav>

    ${cautionBannerHtml}

    <section class="id-header" aria-label="Token identity">
      <div class="id-left">
        ${avatarMarkup}
        <div class="id-body">
          <div class="id-title-row">
            <h1>${safeSymbol} <span class="id-name-muted">${safeName}</span></h1>
          </div>
          <div class="id-pills">
            ${
              hasMintAddress
                ? `<button type="button" class="id-mint-copy" data-copy-mint="${safeMint}" title="Copy mint address: ${safeMint}" aria-label="Copy ${safeSymbol} mint address">
              <span>${shortMint}</span>
              ${COPY_ICON_HTML}
            </button>
            <span class="id-pill">${escapeHtml(programLabel)}</span>`
                : ""
            }
            <span class="id-pill id-pill-sources" title="${sourcesTooltip}">${escapeHtml(sourcesCountLabel)}</span>
            ${
              token.tradingHours === "weekdays"
                ? `<span class="id-pill id-pill-hours" title="Traditional equity and commodity market hours (Mon-Fri; primary settlement and liquidity pause on weekends)">Weekdays Only</span>`
                : ""
            }
            ${
              related.items.length > 0
                ? `<a class="variants-jump-pill" href="#variants-section">${related.items.length} VARIANTS &#8595;</a>`
                : ""
            }
          </div>
        </div>
      </div>
      <div class="id-icon-links">
        <a class="icon-circle-btn" href="${solscanHref}" target="_blank" rel="noopener noreferrer" title="View on Solscan" aria-label="View on Solscan">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="2.6" fill="currentColor"/>
            <path d="M12 6.5a5.5 5.5 0 1 1-4.76 2.75" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            <path d="M12 3a9 9 0 1 1-7.8 4.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
            <circle cx="6.2" cy="5.6" r="1.15" fill="currentColor"/>
          </svg>
        </a>
        ${
          coingeckoHref
            ? `<a class="icon-circle-btn" href="${coingeckoHref}" target="_blank" rel="noopener noreferrer" title="View on CoinGecko" aria-label="View on CoinGecko">
          <svg viewBox="0 0 18 18" width="16" height="16" fill="none" aria-hidden="true">
            <circle cx="9" cy="9" r="7.2" stroke="currentColor" stroke-width="1.35"/>
            <path d="M5.4 10.8c0-2.5 1.8-4.6 4.3-4.6 1.5 0 2.7.8 2.7 2.1 0 1.3-.9 2-2.1 2.1-.8.1-1.3.5-1.5 1.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            <circle cx="10.4" cy="7.9" r="0.95" fill="currentColor"/>
            <path d="M5.6 12.2c1.4.7 3.1.8 4.8.2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
          </svg>
        </a>`
            : ""
        }
        ${
          websiteHref
            ? `<a class="icon-circle-btn" href="${websiteHref}" target="_blank" rel="noopener noreferrer" title="Official website" aria-label="Official website">
          <svg viewBox="0 0 18 18" width="16" height="16" fill="none" aria-hidden="true">
            <circle cx="9" cy="9" r="6.5" stroke="currentColor" stroke-width="1.5"/>
            <ellipse cx="9" cy="9" rx="3" ry="6.5" stroke="currentColor" stroke-width="1.4"/>
            <path d="M2.8 9H15.2" stroke="currentColor" stroke-width="1.4"/>
          </svg>
        </a>`
            : ""
        }
        ${
          twitterHref
            ? `<a class="icon-circle-btn" href="${twitterHref}" target="_blank" rel="noopener noreferrer" title="X (Twitter)" aria-label="Official X account">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
          </svg>
        </a>`
            : ""
        }
        ${
          telegramHref
            ? `<a class="icon-circle-btn" href="${telegramHref}" target="_blank" rel="noopener noreferrer" title="Telegram" aria-label="Official Telegram">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
            <path d="M21.94 4.66a1.15 1.15 0 0 0-1.6-.98L2.64 10.6a1.1 1.1 0 0 0 .06 2.08l4.46 1.48 1.66 5.06a1 1 0 0 0 1.66.4l2.58-2.46 4.58 3.36a1.15 1.15 0 0 0 1.8-.68l2.5-15.18ZM9.1 13.78l8.78-5.44a.3.3 0 0 1 .36.48l-7.18 6.46a.9.9 0 0 0-.28.52l-.32 2.4-1.36-4.42Z"/>
          </svg>
        </a>`
            : ""
        }
        ${
          discordHref
            ? `<a class="icon-circle-btn" href="${discordHref}" target="_blank" rel="noopener noreferrer" title="Discord" aria-label="Official Discord">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
            <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.292a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z"/>
          </svg>
        </a>`
            : ""
        }
        ${
          githubHref
            ? `<a class="icon-circle-btn" href="${githubHref}" target="_blank" rel="noopener noreferrer" title="GitHub" aria-label="Official GitHub">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
            <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"/>
          </svg>
        </a>`
            : ""
        }
      </div>
    </section>

    <div class="detail-grid">
      <main class="detail-main">
        <section aria-label="Spot price and chart">
          <div class="price-block">
            <div class="price-row">
              <span id="price-hero-display" class="price-hero tnum">${escapeHtml(formatPriceUsd(token.market.priceUsd))}</span>
              <span id="price-delta-display" class="price-delta tnum tone-${heroInitialDelta.tone}">${escapeHtml(heroInitialDelta.text)}</span>
            </div>
            <div id="price-date-display" class="price-date">Observed ${updatedDate} UTC</div>
          </div>
          ${chartSectionHtml}
        </section>

        <section class="detail-section" aria-label="Token statistics">
          <h2 class="section-heading">Stats</h2>
          <div class="stats-grid">
            ${statsGridHtml}
          </div>
        </section>

        ${marketsSectionHtml}

        <section class="detail-section" aria-label="Security and attestations">
          <div class="section-head-row">
            <h2 class="section-heading">Security</h2>
            <a class="section-sub" href="/methodology">How we verify &rarr;</a>
          </div>
          <div class="security-grid">
            <div class="sec-card">
              <div class="sec-card-head">
                <div>
                  <div class="sec-card-title">${isNativeGas ? "Protocol &amp; Consensus" : "On-Chain &amp; Contract Audit"}</div>
                  <div class="sec-card-sub">${isNativeGas ? "Native L1 Solana network security" : "Direct Solana Mainnet RPC &amp; RugCheck checks"}</div>
                </div>
                ${secSummaryPillHtml}
              </div>
              ${pegSectionHtml}
              <div class="sec-list">
                ${
                  isNativeGas
                    ? `<div class="sec-row">
                  <span class="sec-key">Asset Type</span>
                  <span class="sec-val sec-val-ok">${buildSecurityDot("ok")}<span>Native L1 Gas Token</span></span>
                </div>
                <div class="sec-row">
                  <span class="sec-key">Issuance &amp; Governance</span>
                  <span class="sec-val sec-val-ok">${buildSecurityDot("ok")}<span>Solana Protocol Consensus</span></span>
                </div>
                <div class="sec-row">
                  <span class="sec-key">Operator Advisory</span>
                  <span class="sec-val ${advisoryRow.cls}">${buildSecurityDot(advisoryRow.icon)}<span>${advisoryRow.value}</span></span>
                </div>
                ${
                  token.market.liquidityUsd !== null
                    ? `<div class="sec-row">
                  <span class="sec-key">DEX Liquidity (wSOL pools)</span>
                  <span class="sec-val ${liqRow.cls} tnum">${buildSecurityDot(liqRow.icon)}<span>${escapeHtml(liqRow.value)}</span></span>
                </div>`
                    : ""
                }`
                    : `<div class="sec-row">
                  <span class="sec-key"><span>Mint Authority</span></span>
                  <span class="sec-val ${mintAuthRow.cls}">${buildSecurityDot(mintAuthRow.icon)}<span>${mintAuthRow.value}</span></span>
                </div>
                <div class="sec-row">
                  <span class="sec-key"><span>Freeze Authority</span></span>
                  <span class="sec-val ${freezeAuthRow.cls}">${buildSecurityDot(freezeAuthRow.icon)}<span>${freezeAuthRow.value}</span></span>
                </div>
                ${
                  topHoldersPct !== null && Number.isFinite(topHoldersPct)
                    ? `<div class="sec-row">
                  <span class="sec-key">Distribution</span>
                  <span class="sec-val ${distRow.cls} tnum">${buildSecurityDot(distRow.icon)}<span>${escapeHtml(distRow.value)}</span></span>
                </div>`
                    : ""
                }
                ${devRowHtml}
                ${launchpadRowHtml}
                ${rugcheckRowHtml}
                ${lpLockRowHtml}
                ${sellabilityRowHtml}
                ${authorityContextRowHtml}
                <div class="sec-row">
                  <span class="sec-key">Operator Advisory</span>
                  <span class="sec-val ${advisoryRow.cls}">${buildSecurityDot(advisoryRow.icon)}<span>${advisoryRow.value}</span></span>
                </div>`
                }
              </div>
              ${riskFlagsFootHtml}
            </div>

            <div class="sec-card">
              <div class="gauge-card-title">Structural &amp; Trust Score</div>
              <div class="gauge-card-sub">Jupiter organic liquidity &amp; trading health</div>
              <div class="gauge-wrap">${gauge.svgHtml}</div>
              <div class="attest-list">
                ${attestationRowsHtml}
              </div>
            </div>
          </div>
        </section>

        ${variantsSectionHtml}
      </main>

      <aside class="detail-aside" aria-label="Token metadata and overview">
        <section class="about-section" aria-label="About ${safeName}">
          <h2 class="about-title">About ${safeName}</h2>
          <p id="about-body-text" class="about-body${isLongAbout ? " is-clamped" : ""}">${aboutText}</p>
          ${
            isLongAbout
              ? `<button type="button" class="about-toggle-btn" id="about-toggle-btn" aria-expanded="false">Read more</button>`
              : ""
          }
        </section>

        <section class="${hasMintAddress ? "aside-contract meta-card" : "aside-meta meta-card"}" aria-label="Token metadata and lists">
          <h2 class="meta-section-title">Metadata &amp; Venues</h2>
          ${
            hasMintAddress
              ? `<div class="meta-row">
            <div class="meta-key">Canonical Solana Mint</div>
            <div class="meta-val">
              <button type="button" class="inspect-copy" data-copy-mint="${safeMint}" title="Copy canonical Solana mint" aria-label="Copy canonical Solana mint">
                <span class="inspect-code">${safeMint}</span>
                ${COPY_ICON_HTML}
              </button>
            </div>
          </div>
          <div class="meta-row">
            <div class="meta-key">Program ID (${escapeHtml(programLabel)})</div>
            <div class="meta-val">
              <button type="button" class="inspect-copy" data-copy-mint="${escapeHtml(programIdStr)}" title="Copy program ID" aria-label="Copy program ID">
                <span class="inspect-code">${escapeHtml(programIdStr)}</span>
                ${COPY_ICON_HTML}
              </button>
            </div>
          </div>
          ${
            token.decimals !== null
              ? `<div class="meta-row">
            <div class="meta-key">Decimals</div>
            <div class="meta-val tnum">${escapeHtml(String(token.decimals))}</div>
          </div>`
              : ""
          }`
              : `<div class="meta-row">
            <div class="meta-key">Asset Type</div>
            <div class="meta-val">Native L1 Gas Token (non-SPL)</div>
          </div>`
          }
          ${issuerRowHtml}
          ${
            token.tradingHours === "weekdays"
              ? `<div class="meta-row">
            <div class="meta-key">Trading Hours</div>
            <div class="meta-val">
              <span class="meta-pill">Weekdays (Mon-Fri)</span>
            </div>
          </div>`
              : ""
          }
          ${originRowHtml}
          ${
            token.lists.length > 0
              ? `<div class="meta-row">
            <div class="meta-key">Curated Lists</div>
            <div class="meta-val"><div class="meta-pills">${listPillsHtml}</div></div>
          </div>`
              : ""
          }
          <div class="meta-row">
            <div class="meta-key">Platforms &amp; Venues</div>
            <div class="meta-val"><div class="venue-icons">${unifiedVenueIconsHtml}</div></div>
          </div>
          ${
            coingeckoHref && token.coingeckoId
              ? `<div class="meta-row">
            <div class="meta-key">CoinGecko ID</div>
            <div class="meta-val meta-mono"><a class="chart-source-link" href="${coingeckoHref}" target="_blank" rel="noopener noreferrer">${escapeHtml(token.coingeckoId)}</a></div>
          </div>`
              : ""
          }
          ${
            overrideTag
              ? `<div class="meta-row">
            <div class="meta-key">Override</div>
            <div class="meta-val">${overrideTag}</div>
          </div>`
              : ""
          }
        </section>
      </aside>
    </div>
  </div>

  ${renderSiteFooterHtml(tradeBaseUrl)}
  ${renderCommandPaletteHtml()}

  <script type="application/json" id="detail-data" nonce="${safeNonce}">${detailClientData}</script>
  <script nonce="${safeNonce}">
    (() => {
      const dataEl = document.getElementById("detail-data");
      const detailPayload = dataEl && dataEl.textContent ? JSON.parse(dataEl.textContent) : null;
      const paletteTokens = detailPayload && Array.isArray(detailPayload.paletteTokens) ? detailPayload.paletteTokens : [];
      const chartData = detailPayload && detailPayload.chart ? detailPayload.chart : null;

      // Copy-to-clipboard handler (icon-only toggle)
      document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target.closest("[data-copy-mint]") : null;
        if (!target) return;
        const mint = target.getAttribute("data-copy-mint");
        if (!mint) return;
        const onCopied = () => {
          target.classList.add("is-copied");
          window.setTimeout(() => {
            target.classList.remove("is-copied");
          }, 1400);
        };
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(mint).then(onCopied).catch(() => {});
        }
      });

      // Avatar & venue brand logo error fallbacks
      const avatars = document.querySelectorAll("[data-avatar] img, [data-filter-avatar] img");
      for (const img of avatars) {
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

      // Smooth-scroll Variants jump pill with target highlight pulse
      let variantsPulseTimer = null;
      document.addEventListener("click", (event) => {
        const jumpLink = event.target instanceof Element ? event.target.closest(".variants-jump-pill") : null;
        if (!jumpLink) return;
        const target = document.getElementById("variants-section");
        if (!target) return;
        event.preventDefault();
        const reducedMotion =
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({
          behavior: reducedMotion ? "auto" : "smooth",
          block: "start",
        });
        if (window.history && typeof window.history.replaceState === "function") {
          window.history.replaceState(null, "", "#variants-section");
        }
        target.classList.remove("is-scroll-target");
        void target.offsetWidth;
        target.classList.add("is-scroll-target");
        if (variantsPulseTimer !== null) window.clearTimeout(variantsPulseTimer);
        variantsPulseTimer = window.setTimeout(() => {
          target.classList.remove("is-scroll-target");
          variantsPulseTimer = null;
        }, 1000);
      });

      // About Read more / Show less toggle
      const aboutBody = document.getElementById("about-body-text");
      const aboutToggle = document.getElementById("about-toggle-btn");
      if (aboutBody && aboutToggle) {
        aboutToggle.addEventListener("click", () => {
          const clamped = aboutBody.classList.toggle("is-clamped");
          aboutToggle.textContent = clamped ? "Read more" : "Show less";
          aboutToggle.setAttribute("aria-expanded", clamped ? "false" : "true");
        });
      }

      // Interactive 24H / 7D / 1M / 1Y Pennysia LED dot-matrix chart + UPB volume bars + live pulsing dot
      let applyLivePriceTick = null;
      if (chartData) {
        const SVG_NS = "http://www.w3.org/2000/svg";
        const chartSvg = document.getElementById("detail-chart-svg");
        const rangeBtns = Array.from(document.querySelectorAll("[data-chart-range]"));
        const lvlPaths = Array.from({ length: ${DOT_LEVELS} }, (_, i) =>
          document.getElementById("detail-dot-lvl-" + i),
        );
        const endRing = document.getElementById("detail-dot-end-ring");
        const endHalo = document.getElementById("detail-dot-end-halo");
        const endCore = document.getElementById("detail-dot-end-core");
        const volFloor = document.getElementById("chart-vol-floor");
        const volBarsGroup = document.getElementById("chart-vol-bars");
        const hoverLine = document.getElementById("chart-hover-line");
        const hoverDot = document.getElementById("chart-hover-dot");
        const hoverFo = document.getElementById("chart-hover-fo");
        const hoverVal = document.getElementById("chart-hover-val");
        const hoverTime = document.getElementById("chart-hover-time");
        const hoverPct = document.getElementById("chart-hover-pct");
        const hoverVol = document.getElementById("chart-hover-vol");
        const pillRect = document.getElementById("chart-pill-rect");
        const pillText = document.getElementById("chart-pill-text");
        const yGrids = [0, 1, 2, 3].map((i) => document.getElementById("chart-ygrid-" + i));
        const yTicks = [0, 1, 2, 3].map((i) => document.getElementById("chart-ytick-" + i));
        const xTicks = [0, 1, 2, 3].map((i) => document.getElementById("chart-x-" + i));
        const heroPriceEl = document.getElementById("price-hero-display");
        const heroDateEl = document.getElementById("price-date-display");
        const deltaEl = document.getElementById("price-delta-display");

        const PAD_L = ${DETAIL_PAD_L};
        const PAD_T = ${DETAIL_PAD_T};
        const PLOT_W = ${DETAIL_PLOT_W};
        const PLOT_H = ${DETAIL_PLOT_H};
        const BASE_Y = ${DETAIL_BASE_Y};
        const COLS = ${DETAIL_DOT_COLS};
        const ROWS = ${DETAIL_DOT_ROWS};
        const N_LEVELS = ${DOT_LEVELS};
        const VOL_HEIGHT = ${DETAIL_VOL_HEIGHT};
        const VOL_LIFT = ${DETAIL_VOL_LIFT};
        const VOL_FLOOR_Y = ${DETAIL_VOL_FLOOR_Y};
        const VOL_MAX_BARS = ${DETAIL_VOL_MAX_BARS};
        const VOL_MIN_BAR_W = ${DETAIL_VOL_MIN_BAR_W};
        const VOL_MAX_BAR_W = ${DETAIL_VOL_MAX_BAR_W};
        const VOL_MIN_BAR_H = ${DETAIL_VOL_MIN_BAR_H};

        let activeRange = "7d";
        let activeCoords = [];
        let activePoints = [];
        let activeVolBuckets = [];
        let activeVolNodes = [];
        let hoveredVolIdx = -1;
        let activeColor = "var(--chart-up)";
        let defaultPillY = PAD_T + 10;
        let defaultPillLabel = "";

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

        function fmtVol(v) {
          if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return "";
          if (v >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
          if (v >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
          if (v >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
          return "$" + v.toFixed(v < 10 ? 2 : 0);
        }

        function fmtDelta(v) {
          if (typeof v !== "number" || !Number.isFinite(v)) return { text: "\u2014", tone: "flat" };
          const a = Math.abs(v);
          if (a < 0.005) return { text: "0.00%", tone: "flat" };
          const s = a >= 100 ? a.toFixed(1) : a.toFixed(2);
          if (v > 0) return { text: "\u25b2 " + s + "%", tone: "pos" };
          if (v < 0) return { text: "\u25bc " + s + "%", tone: "neg" };
          return { text: "0.00%", tone: "flat" };
        }

        function setPricePill(y, label, color) {
          const clamped = Math.max(PAD_T + 10, Math.min(BASE_Y - 10, y));
          if (pillRect) {
            pillRect.setAttribute("y", (clamped - 10).toFixed(1));
            pillRect.setAttribute("fill", color);
          }
          if (pillText) {
            pillText.setAttribute("y", (clamped + 3.5).toFixed(1));
            pillText.textContent = label;
          }
        }

        function renderVolumeBarsForRange(vols, dirs, rollingSubDay) {
          activeVolBuckets = [];
          activeVolNodes = [];
          hoveredVolIdx = -1;
          if (!volBarsGroup) return false;
          while (volBarsGroup.firstChild) volBarsGroup.removeChild(volBarsGroup.firstChild);
          if (!Array.isArray(vols) || vols.length < 2) {
            if (volFloor) volFloor.setAttribute("hidden", "");
            return false;
          }
          const n = vols.length;
          const bucketCount = Math.max(1, Math.min(VOL_MAX_BARS, n));
          const vals = [];
          const barDirs = [];
          for (let b = 0; b < bucketCount; b += 1) {
            const start = Math.floor((b * n) / bucketCount);
            const end = Math.max(start + 1, Math.floor(((b + 1) * n) / bucketCount));
            let sum = 0;
            let cnt = 0;
            let dirSum = 0;
            for (let j = start; j < end && j < n; j += 1) {
              const v = vols[j] || 0;
              if (typeof v === "number" && Number.isFinite(v) && v > 0) {
                sum += v;
                cnt += 1;
              }
              dirSum += (Array.isArray(dirs) && dirs[j]) ? dirs[j] : 0;
            }
            vals.push(cnt > 0 ? (rollingSubDay ? sum / cnt : sum) : 0);
            barDirs.push(dirSum > 0 ? 1 : dirSum < 0 ? -1 : 0);
          }
          const positive = vals.filter((v) => v > 0).sort((a, b) => a - b);
          if (positive.length < 2) {
            if (volFloor) volFloor.setAttribute("hidden", "");
            return false;
          }
          if (volFloor) volFloor.removeAttribute("hidden");
          const maxVol = positive[positive.length - 1];
          const minVol = positive[0];
          const bandH = PLOT_H * VOL_HEIGHT;
          const p95Idx = Math.min(positive.length - 2, Math.floor(positive.length * 0.95));
          const p95 = positive.length >= 10 && p95Idx >= 0 ? positive[p95Idx] : maxVol;
          const slotW = PLOT_W / bucketCount;
          const gap = Math.max(1.2, Math.min(2.6, slotW * 0.26));
          const rawW = slotW > gap + VOL_MIN_BAR_W ? slotW - gap : Math.max(VOL_MIN_BAR_W, slotW * 0.72);
          const width = Math.round(Math.min(VOL_MAX_BAR_W, rawW) * 10) / 10;

          activeVolBuckets = vals;
          const nodes = new Array(bucketCount).fill(null);
          for (let i = 0; i < bucketCount; i += 1) {
            const v = vals[i];
            if (!(v > 0)) continue;
            let h;
            if (rollingSubDay && minVol > 0 && maxVol / minVol < 1.25) {
              const floor = minVol * 0.96;
              const span = Math.max(maxVol - floor, maxVol * 0.04);
              const norm = Math.max(0, Math.min(1, (v - floor) / span));
              h = Math.round((0.22 + norm * 0.68) * bandH * 10) / 10;
            } else {
              const ratio =
                maxVol > p95 * 2.2 && p95 > 0
                  ? v <= p95
                    ? (v / p95) * 0.78
                    : 0.78 + 0.22 * ((v - p95) / (maxVol - p95))
                  : v / maxVol;
              h = Math.max(VOL_MIN_BAR_H, Math.min(bandH, Math.round(ratio * bandH * 10) / 10));
            }
            const slotX0 = PAD_L + i * slotW;
            const x = Math.round(Math.max(PAD_L, Math.min(PAD_L + PLOT_W - width, slotX0 + (slotW - width) / 2)) * 10) / 10;
            const y = Math.round((VOL_FLOOR_Y - h) * 10) / 10;
            const rect = document.createElementNS(SVG_NS, "rect");
            rect.setAttribute("data-vol-idx", String(i));
            rect.setAttribute("x", String(x));
            rect.setAttribute("y", String(y));
            rect.setAttribute("width", String(width));
            rect.setAttribute("height", String(h));
            rect.setAttribute("rx", "1");
            rect.setAttribute("fill", barDirs[i] > 0 ? "var(--chart-up)" : barDirs[i] < 0 ? "var(--chart-down)" : "var(--chart-axis)");
            rect.setAttribute("fill-opacity", "0.44");
            volBarsGroup.appendChild(rect);
            nodes[i] = rect;
          }
          activeVolNodes = nodes;
          return true;
        }

        function setHoveredVolBar(nextIdx) {
          if (hoveredVolIdx === nextIdx) return;
          if (hoveredVolIdx >= 0 && activeVolNodes[hoveredVolIdx]) {
            activeVolNodes[hoveredVolIdx].setAttribute("fill-opacity", "0.44");
          }
          hoveredVolIdx = nextIdx;
          if (hoveredVolIdx >= 0 && activeVolNodes[hoveredVolIdx]) {
            activeVolNodes[hoveredVolIdx].setAttribute("fill-opacity", "0.88");
          }
        }

        function updateChart(range) {
          activeRange = range;
          const pts =
            range === "24h"
              ? chartData.day
              : range === "1m"
                ? chartData.month
                : range === "1y"
                  ? chartData.year
                  : chartData.full;
          if (!Array.isArray(pts) || pts.length < 2) return;
          const vols =
            range === "24h"
              ? chartData.volDay
              : range === "1m"
                ? chartData.volMonth
                : range === "1y"
                  ? chartData.volYear
                  : chartData.volFull;
          const volDirs =
            range === "24h"
              ? chartData.volDirDay
              : range === "1m"
                ? chartData.volDirMonth
                : range === "1y"
                  ? chartData.volDirYear
                  : chartData.volDirFull;
          const volRolling = range === "24h" || range === "7d" ? Boolean(chartData.volRollingFull) : false;
          const hasVolume = renderVolumeBarsForRange(vols, volDirs, volRolling);

          const pct =
            range === "24h"
              ? chartData.change24h
              : range === "1m"
                ? chartData.change1m
                : range === "1y"
                  ? chartData.change1y
                  : chartData.change7d;
          const delta = fmtDelta(pct);
          const tone =
            delta.tone !== "flat"
              ? delta.tone
              : pts[pts.length - 1] > pts[0]
                ? "pos"
                : pts[pts.length - 1] < pts[0]
                  ? "neg"
                  : "flat";

          let min = pts[0];
          let max = pts[0];
          for (const p of pts) {
            if (p < min) min = p;
            if (p > max) max = p;
          }
          const rawRange = max - min;
          const padVal = rawRange > 0 ? rawRange * 0.08 : max * 0.01 || 1;
          const lo = Math.max(0, min - padVal);
          const hi = max + padVal;
          const span = hi - lo || 1;

          const dotPlotH = hasVolume ? Math.round(PLOT_H * (1 - VOL_LIFT)) : PLOT_H;
          const dotRows = hasVolume ? Math.max(18, Math.round(ROWS * (1 - VOL_LIFT))) : ROWS;
          const floorRatio = hasVolume ? 0.06 : 0.14;
          const activeRatio = Math.max(0.1, 1 - 0.06 - floorRatio);

          // Smooth 3-pt moving average for LED dot matrix (matching DotSpark)
          const smooth = pts.map((_, i) => {
            const s = Math.max(0, i - 1);
            const e = Math.min(pts.length, i + 2);
            let sum = 0;
            for (let j = s; j < e; j += 1) sum += pts[j];
            return sum / (e - s);
          });
          const at = (f) => {
            const pos = f * (smooth.length - 1);
            const idx = Math.floor(pos);
            const a = smooth[idx];
            const b = smooth[Math.min(idx + 1, smooth.length - 1)];
            return a + (b - a) * (pos - idx);
          };
          const yOfVal = (v) => PAD_T + (0.06 + (1 - (v - lo) / span) * activeRatio) * dotPlotH;

          const pitchX = PLOT_W / COLS;
          const pitchY = dotPlotH / dotRows;
          const levels = Array.from({ length: N_LEVELS }, () => "");
          let endX = PAD_L;
          let endY = PAD_T + dotPlotH / 2;

          for (let c = 0; c < COLS; c += 1) {
            const x = Math.round((PAD_L + (c + 0.5) * pitchX) * 10) / 10;
            const lineY = yOfVal(at(c / (COLS - 1)));
            const first = Math.max(0, Math.min(dotRows - 1, Math.ceil((lineY - PAD_T - pitchY / 2) / pitchY - 0.5)));
            for (let r = first; r < dotRows; r += 1) {
              const y = Math.round((PAD_T + (r + 0.5) * pitchY) * 10) / 10;
              const depth = (r - first - 1) / Math.max(1, dotRows - 2 - first);
              const lvl = r === first ? 0 : 1 + Math.min(N_LEVELS - 2, Math.floor(depth * (N_LEVELS - 1)));
              levels[lvl] += "M" + x + " " + y + "h0";
            }
            if (c === COLS - 1) {
              endX = x;
              endY = Math.round((PAD_T + (first + 0.5) * pitchY) * 10) / 10;
            }
          }

          // Exact coordinate lookup for hover snapping across raw points
          const coords = [];
          const lastIdx = pts.length - 1;
          for (let i = 0; i < pts.length; i += 1) {
            const x = PAD_L + (i / lastIdx) * PLOT_W;
            const y = yOfVal(pts[i]);
            coords.push({ x, y });
          }

          activeCoords = coords;
          activePoints = pts;
          const color = tone === "neg" ? "var(--chart-down)" : "var(--chart-up)";
          activeColor = color;
          defaultPillY = endY;
          defaultPillLabel = fmtP(pts[lastIdx]);

          for (let i = 0; i < N_LEVELS; i += 1) {
            if (lvlPaths[i]) {
              lvlPaths[i].setAttribute("d", levels[i]);
              lvlPaths[i].setAttribute("stroke", color);
            }
          }
          const endXStr = endX.toFixed(1);
          const endYStr = endY.toFixed(1);
          if (endRing) {
            endRing.setAttribute("cx", endXStr);
            endRing.setAttribute("cy", endYStr);
            endRing.setAttribute("stroke", color);
          }
          if (endHalo) {
            endHalo.setAttribute("cx", endXStr);
            endHalo.setAttribute("cy", endYStr);
            endHalo.setAttribute("fill", color);
          }
          if (endCore) {
            endCore.setAttribute("cx", endXStr);
            endCore.setAttribute("cy", endYStr);
            endCore.setAttribute("fill", color);
          }
          if (hoverDot) hoverDot.setAttribute("fill", color);
          setPricePill(defaultPillY, defaultPillLabel, color);

          for (let i = 0; i < 4; i += 1) {
            const yPos = PAD_T + (dotPlotH * i) / 3;
            if (yGrids[i]) {
              yGrids[i].setAttribute("y1", yPos.toFixed(1));
              yGrids[i].setAttribute("y2", yPos.toFixed(1));
            }
            if (yTicks[i]) {
              yTicks[i].setAttribute("y", (yPos + 3.5).toFixed(1));
              yTicks[i].textContent = fmtP(hi - (span * i) / 3);
            }
          }
          const xl =
            range === "24h"
              ? chartData.xLabels24h
              : range === "1m"
                ? chartData.xLabels1m
                : range === "1y"
                  ? chartData.xLabels1y
                  : chartData.xLabels7d;
          if (Array.isArray(xl)) {
            for (let k = 0; k < 4; k += 1) {
              if (xTicks[k] && xl[k]) xTicks[k].textContent = xl[k];
            }
          }
          if (deltaEl) {
            deltaEl.textContent = delta.text;
            deltaEl.className = "price-delta tnum tone-" + delta.tone;
          }
        }

        // Atomic tick updater: keeps hero price, delta, live dot, right-axis pill & chart series in lockstep
        applyLivePriceTick = (nextPrice, nextChange24h) => {
          const updateTail = (arr) => {
            if (!Array.isArray(arr) || arr.length < 2) return null;
            arr[arr.length - 1] = nextPrice;
            return arr[0] > 0 ? ((nextPrice - arr[0]) / arr[0]) * 100 : null;
          };
          const cDay = updateTail(chartData.day);
          const cFull = updateTail(chartData.full);
          const cMonth = updateTail(chartData.month);
          const cYear = updateTail(chartData.year);
          if (typeof nextChange24h === "number" && Number.isFinite(nextChange24h)) {
            chartData.change24h = nextChange24h;
          } else if (cDay !== null) {
            chartData.change24h = cDay;
          }
          if (cFull !== null) chartData.change7d = cFull;
          if (cMonth !== null) chartData.change1m = cMonth;
          if (cYear !== null) chartData.change1y = cYear;
          updateChart(activeRange);
        };

        // Initialize hover coordinate tables & volume bars
        updateChart("7d");

        if (chartSvg) {
          let chartRect = null;
          let scrubRafId = null;
          let pendingEv = null;
          const invalidateChartRect = () => {
            chartRect = null;
          };
          window.addEventListener("resize", invalidateChartRect);
          chartSvg.addEventListener("pointerenter", () => {
            chartRect = chartSvg.getBoundingClientRect();
          });
          const flushScrub = () => {
            scrubRafId = null;
            const ev = pendingEv;
            pendingEv = null;
            if (!ev || activeCoords.length < 2) return;
            const rect = chartRect || (chartRect = chartSvg.getBoundingClientRect());
            if (!rect.width) return;
            const svgX = ((ev.clientX - rect.left) / rect.width) * ${DETAIL_SVG_W};
            const clampedX = Math.max(PAD_L, Math.min(PAD_L + PLOT_W, svgX));
            const ratio = (clampedX - PAD_L) / PLOT_W;
            const idx = Math.max(0, Math.min(activeCoords.length - 1, Math.round(ratio * (activeCoords.length - 1))));
            const pt = activeCoords[idx];
            const val = activePoints[idx];
            const startVal = activePoints[0];
            if (!pt || typeof val !== "number") return;

            const priceStr = fmtP(val);
            if (hoverLine) {
              hoverLine.removeAttribute("hidden");
              hoverLine.setAttribute("x1", pt.x.toFixed(1));
              hoverLine.setAttribute("x2", pt.x.toFixed(1));
            }
            if (hoverDot) {
              hoverDot.removeAttribute("hidden");
              hoverDot.setAttribute("cx", pt.x.toFixed(1));
              hoverDot.setAttribute("cy", pt.y.toFixed(1));
              hoverDot.setAttribute("fill", activeColor);
            }
            setPricePill(pt.y, priceStr, activeColor);

            let shortTime = "";
            if (detailPayload && typeof detailPayload.updatedAt === "number") {
              const dayMs = 24 * 60 * 60 * 1000;
              const spanMs =
                activeRange === "24h"
                  ? dayMs
                  : activeRange === "1m"
                    ? 30 * dayMs
                    : activeRange === "1y"
                      ? 365 * dayMs
                      : 7 * dayMs;
              const ts = detailPayload.updatedAt - spanMs * (1 - idx / (activeCoords.length - 1));
              const d = new Date(ts);
              const fullUtc = d.toUTCString().replace("GMT", "UTC");
              shortTime =
                activeRange === "1y"
                  ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit", timeZone: "UTC" })
                  : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) +
                    " " + d.toISOString().slice(11, 16);
              if (heroDateEl) heroDateEl.textContent = fullUtc;
            }
            if (heroPriceEl) heroPriceEl.textContent = priceStr;

            let volLabel = "";
            if (activeVolBuckets.length > 0) {
              const vIdx = Math.max(0, Math.min(activeVolBuckets.length - 1, Math.round(ratio * (activeVolBuckets.length - 1))));
              setHoveredVolBar(vIdx);
              const bv = activeVolBuckets[vIdx];
              if (typeof bv === "number" && bv > 0) {
                volLabel = "Vol " + fmtVol(bv);
              }
            } else {
              setHoveredVolBar(-1);
            }

            // Floating cursor-tracking hover bubble (flips left/right cleanly)
            if (hoverFo) {
              const bubbleW = 160;
              const bubbleH = volLabel ? 60 : 46;
              hoverFo.setAttribute("height", String(bubbleH));
              const rightEdge = PAD_L + PLOT_W;
              const fitsRight = pt.x + 12 + bubbleW <= rightEdge;
              const rawX = fitsRight ? pt.x + 12 : pt.x - 12 - bubbleW;
              const bx = Math.max(PAD_L + 2, Math.min(rightEdge - bubbleW - 2, rawX));
              const by = Math.max(PAD_T + 2, Math.min(BASE_Y - bubbleH - 2, pt.y - bubbleH / 2));
              hoverFo.setAttribute("x", bx.toFixed(1));
              hoverFo.setAttribute("y", by.toFixed(1));
              hoverFo.removeAttribute("hidden");
              if (hoverVal) hoverVal.textContent = priceStr;
              if (hoverTime) hoverTime.textContent = shortTime;
              if (hoverPct && typeof startVal === "number" && startVal > 0) {
                const chg = ((val - startVal) / startVal) * 100;
                hoverPct.textContent = (chg >= 0 ? "+" : "\u2212") + Math.abs(chg).toFixed(2) + "%";
                hoverPct.className = chg >= 0 ? "chart-hover-up" : "chart-hover-down";
              }
              if (hoverVol) {
                if (volLabel) {
                  hoverVol.textContent = volLabel;
                  hoverVol.removeAttribute("hidden");
                } else {
                  hoverVol.textContent = "";
                  hoverVol.setAttribute("hidden", "");
                }
              }
            }
          };
          chartSvg.addEventListener("pointermove", (ev) => {
            pendingEv = ev;
            if (scrubRafId === null) {
              if (typeof requestAnimationFrame === "function") {
                scrubRafId = requestAnimationFrame(flushScrub);
              } else {
                flushScrub();
              }
            }
          });
          chartSvg.addEventListener("pointerleave", () => {
            pendingEv = null;
            chartRect = null;
            if (scrubRafId !== null && typeof cancelAnimationFrame === "function") {
              cancelAnimationFrame(scrubRafId);
              scrubRafId = null;
            }
            if (hoverLine) hoverLine.setAttribute("hidden", "");
            if (hoverDot) hoverDot.setAttribute("hidden", "");
            if (hoverFo) hoverFo.setAttribute("hidden", "");
            setHoveredVolBar(-1);
            setPricePill(defaultPillY, defaultPillLabel, activeColor);
            if (heroPriceEl && detailPayload && detailPayload.latestPriceText) {
              heroPriceEl.textContent = detailPayload.latestPriceText;
            }
            if (heroDateEl && detailPayload && detailPayload.latestDateText) {
              heroDateEl.textContent = detailPayload.latestDateText;
            }
          });
        }

        for (const btn of rangeBtns) {
          btn.addEventListener("click", () => {
            const r = btn.getAttribute("data-chart-range") || "7d";
            for (const b of rangeBtns) {
              const act = b === btn;
              b.classList.toggle("is-active", act);
              b.setAttribute("aria-pressed", act ? "true" : "false");
            }
            updateChart(r);
          });
        }
      }

      // 15s same-origin live price & chart sync ticks (pauses cleanly in background tabs)
      const tickToken = detailPayload && detailPayload.tickToken ? detailPayload.tickToken : "";
      const tickMint = detailPayload && detailPayload.mint ? detailPayload.mint : "";
      if (tickToken && tickMint && typeof fetch === "function") {
        const TICK_MS = 15000;
        let lastTickVal = null;
        let lastTickChange24h = null;
        let lastTickAt = Date.now();
        let tickInFlight = false;
        const pHero = document.getElementById("price-hero-display");
        const pDelta = document.getElementById("price-delta-display");
        const fmtTickPrice = (v) => {
          if (typeof v !== "number" || !Number.isFinite(v)) return "\u2014";
          if (v === 0) return "$0.00";
          const a = Math.abs(v);
          const sign = v < 0 ? "-" : "";
          if (a >= 10) return sign + "$" + a.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          if (a >= 1) return sign + "$" + a.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
          if (a >= 0.01) return sign + "$" + a.toFixed(4);
          if (a >= 0.0001) return sign + "$" + a.toFixed(6);
          return sign + "$" + a.toPrecision(3);
        };
        const fmtTickPct = (v) => {
          if (typeof v !== "number" || !Number.isFinite(v)) return null;
          const a = Math.abs(v);
          if (a < 0.005) return { text: "0.00%", tone: "flat" };
          const s = a >= 100 ? a.toFixed(1) : a.toFixed(2);
          return v > 0 ? { text: "\u25b2 " + s + "%", tone: "pos" } : { text: "\u25bc " + s + "%", tone: "neg" };
        };
        const pollDetailTick = () => {
          if (document.visibilityState !== "visible" || tickInFlight) return;
          tickInFlight = true;
          lastTickAt = Date.now();
          fetch("/_live/ticks?mint=" + encodeURIComponent(tickMint), {
            credentials: "same-origin",
            headers: { "x-pennysia-tick-token": tickToken },
          })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
              const pair = data && data.ticks ? data.ticks[tickMint] : null;
              if (!Array.isArray(pair) || typeof pair[0] !== "number") return;
              const nextPrice = pair[0];
              const nextText = fmtTickPrice(nextPrice);
              if (detailPayload) detailPayload.latestPriceText = nextText;
              const hoverLineEl = document.getElementById("chart-hover-line");
              const isScrubbing = hoverLineEl && !hoverLineEl.hasAttribute("hidden");
              if (pHero && !isScrubbing) {
                pHero.textContent = nextText;
                if (lastTickVal !== null && nextPrice !== lastTickVal) {
                  const cls = nextPrice > lastTickVal ? "is-tick-up" : "is-tick-down";
                  pHero.classList.remove("is-tick-up", "is-tick-down");
                  void pHero.offsetWidth;
                  pHero.classList.add(cls);
                }
              }
              const tickChanged =
                lastTickVal === null || nextPrice !== lastTickVal || pair[1] !== lastTickChange24h;
              if (typeof applyLivePriceTick === "function" && !isScrubbing && tickChanged) {
                applyLivePriceTick(nextPrice, pair[1]);
              } else if (pDelta && !isScrubbing && tickChanged) {
                const d = fmtTickPct(pair[1]);
                if (d) {
                  pDelta.textContent = d.text;
                  pDelta.className = "price-delta tnum tone-" + d.tone;
                }
              }
              lastTickVal = nextPrice;
              lastTickChange24h = pair[1];
            })
            .catch(() => {})
            .finally(() => {
              tickInFlight = false;
            });
        };
        window.setTimeout(pollDetailTick, 1200);
        window.setInterval(pollDetailTick, TICK_MS);
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible" && Date.now() - lastTickAt >= TICK_MS) {
            pollDetailTick();
          }
        });
      }

${THEME_TOGGLE_CLIENT_JS}
      initThemeToggle();
${COMMAND_PALETTE_CLIENT_JS}
      const paletteHandle = initCommandPalette(paletteTokens);
      if (detailPayload && detailPayload.catalogDeferred && detailPayload.tickToken && typeof fetch === "function") {
        let paletteHydrated = false;
        const hydratePalette = () => {
          if (paletteHydrated) return;
          paletteHydrated = true;
          fetch("/_live/catalog", {
            credentials: "same-origin",
            headers: { "x-pennysia-tick-token": detailPayload.tickToken },
          })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
              if (!data || !Array.isArray(data.tokens) || data.tokens.length === 0) return;
              if (paletteHandle && paletteHandle.updateTokens) {
                paletteHandle.updateTokens(data.tokens);
              }
            })
            .catch(() => { paletteHydrated = false; });
        };
        const hInput = document.getElementById("header-search-input");
        if (hInput) hInput.addEventListener("focus", hydratePalette, { once: true });
        document.addEventListener("keydown", (e) => {
          if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === "k") hydratePalette();
        });
        window.setTimeout(hydratePalette, 1500);
      }
    })();
  </script>
</body>
</html>`;
}

export function renderTokenNotFoundHtml(
  input: TokenNotFoundRenderInput,
): string {
  const safeNonce = escapeHtml(input.nonce);
  const tradeBaseUrl = resolveUpbAppUrl(input.upbAppUrl);

  return `<!doctype html>
${renderHtmlTagOpen(input.theme)}
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Token Not Found | Pennysia Tokens</title>
  <meta name="robots" content="noindex, nofollow" />
  ${PENNYSIA_BRAND_HEAD_LINKS}
  <meta name="color-scheme" content="light dark" />
  <style nonce="${safeNonce}">
${SHARED_THEME_CSS}
    .not-found {
      margin: 72px auto 88px;
      max-width: 480px;
      border: 1px solid var(--border-light);
      border-radius: 16px;
      background: var(--card);
      padding: 36px 28px;
      text-align: center;
    }
    .not-found-code {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-low);
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .not-found h1 {
      margin: 10px 0 8px;
      font-size: 24px;
      font-weight: 600;
      letter-spacing: -0.02em;
      color: var(--text-extra-high);
    }
    .not-found p {
      margin: 0 0 24px;
      color: var(--text-medium);
      font-size: 14px;
    }
    .back-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 38px;
      padding: 0 18px;
      border-radius: 9999px;
      background: var(--primary);
      color: var(--on-primary);
      font-size: 13.5px;
      font-weight: 500;
      text-decoration: none;
      transition: background-color 140ms ease;
    }
    .back-pill:hover { background: var(--primary-hover); }
  </style>
  <style id="theme-wave-dyn" nonce="${safeNonce}"></style>
</head>
<body>
  ${renderStickyHeaderHtml(tradeBaseUrl, { showSearch: false })}

  <div class="page-shell">
    <main class="not-found">
      <div class="not-found-code">404 &middot; Not Found</div>
      <h1>Token Not Found</h1>
      <p>This Solana mint is not listed in the Pennysia Token Directory or is unavailable.</p>
      <a class="back-pill" href="/">&larr; Back to Tokens</a>
    </main>
  </div>

  ${renderSiteFooterHtml(tradeBaseUrl)}
  <script nonce="${safeNonce}">
    (() => {
${THEME_TOGGLE_CLIENT_JS}
      initThemeToggle();
    })();
  </script>
</body>
</html>`;
}
