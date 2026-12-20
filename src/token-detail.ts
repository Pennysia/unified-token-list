import {
  CURATED_LIST_SPECS,
  isSafeHttpsUrl,
  type RegistryToken,
  resolveUpbAppUrl,
  SOL_NATIVE_MINT,
  type SolanaPoolMarket,
  TOKEN_2022_PROGRAM_ID,
  type TokenProfileDetails,
} from "./types.js";
import {
  buildStrictCsp,
  COMMAND_PALETTE_CLIENT_JS,
  escapeHtml,
  formatChangePct,
  formatCompactNumber,
  formatCompactUsd,
  formatInteger,
  formatPriceUsd,
  formatSourceLabel,
  formatUpdatedDate,
  renderCommandPaletteHtml,
  renderSiteFooterHtml,
  renderStickyHeaderHtml,
  safeJsonForScript,
  SHARED_THEME_CSS,
  shortenMint,
  sliceSparkline24h,
  toCompactPaletteToken,
  VERIFIED_CHECK_SVG,
} from "./ui-shared.js";

const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

export interface TokenDetailRenderInput {
  token: RegistryToken;
  searchTokens?: readonly RegistryToken[];
  pools?: readonly SolanaPoolMarket[];
  profile?: TokenProfileDetails | null;
  updatedAt: number;
  nonce: string;
  upbAppUrl?: string;
}

export interface TokenNotFoundRenderInput {
  mint?: string;
  nonce: string;
  upbAppUrl?: string;
}

export function buildTokenDetailCsp(nonce: string): string {
  return buildStrictCsp(nonce);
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

function normalizeStockBaseTicker(symbol: string): string {
  const s = symbol.trim();
  if (s.endsWith("x") && s.length > 2) return s.slice(0, -1).toUpperCase();
  if (s.endsWith("on") && s.length > 3) return s.slice(0, -2).toUpperCase();
  if (s.endsWith("X") && s.length > 2) return s.slice(0, -1).toUpperCase();
  return s.toUpperCase();
}

function selectRelatedVariants(
  token: RegistryToken,
  catalog: readonly RegistryToken[] | undefined,
): { title: string; items: readonly RegistryToken[] } {
  if (!catalog || catalog.length <= 1) {
    return { title: "Related Variants", items: [] };
  }

  const others = catalog.filter((t) => t.mint !== token.mint);
  const upperSym = token.symbol.toUpperCase();

  // 1. SOL + Liquid Staked SOL family
  if (token.mint === SOL_NATIVE_MINT || token.lists.includes("lsts")) {
    const solFamily = others
      .filter(
        (t) =>
          t.mint === SOL_NATIVE_MINT ||
          t.lists.includes("lsts") ||
          t.symbol.toUpperCase().endsWith("SOL"),
      )
      .filter((t) => t.status === "verified")
      .slice(0, 6);
    if (solFamily.length > 0) {
      return { title: "Solana Variants & LSTs", items: solFamily };
    }
  }

  // 2. Stablecoins / Currencies family
  if (token.lists.includes("stablecoins")) {
    const stables = others
      .filter((t) => t.lists.includes("stablecoins"))
      .slice(0, 6);
    if (stables.length > 0) {
      return { title: "Currency Variants", items: stables };
    }
  }

  // 3. Bitcoin family
  if (BTC_SYMBOLS.has(upperSym)) {
    const btcs = others
      .filter((t) => BTC_SYMBOLS.has(t.symbol.toUpperCase()))
      .slice(0, 6);
    if (btcs.length > 0) {
      return { title: "Bitcoin Variants on Solana", items: btcs };
    }
  }

  // 4. Ethereum family
  if (ETH_SYMBOLS.has(upperSym)) {
    const eths = others
      .filter((t) => ETH_SYMBOLS.has(t.symbol.toUpperCase()))
      .slice(0, 6);
    if (eths.length > 0) {
      return { title: "Ethereum Variants on Solana", items: eths };
    }
  }

  // 5. Same-ticker tokenized stocks/ETFs (e.g., NVDAx / NVDAon / NVDA)
  if (token.lists.includes("stocks")) {
    const base = normalizeStockBaseTicker(token.symbol);
    const sameStock = others
      .filter(
        (t) =>
          t.lists.includes("stocks") &&
          normalizeStockBaseTicker(t.symbol) === base,
      )
      .slice(0, 6);
    if (sameStock.length > 0) {
      return { title: `${base} Tokenized Variants`, items: sameStock };
    }
    const peerStocks = others
      .filter(
        (t) =>
          t.lists.includes("stocks") &&
          t.status === "verified" &&
          (t.market.volume24hUsd ?? 0) > 0,
      )
      .slice(0, 6);
    if (peerStocks.length > 0) {
      return { title: "Related Tokenized Equities", items: peerStocks };
    }
  }

  // 6. Same primary curated category peers
  const primaryList = token.lists[0];
  if (primaryList) {
    const spec = CURATED_LIST_SPECS.find((s) => s.id === primaryList);
    const peers = others
      .filter(
        (t) =>
          t.lists.includes(primaryList) &&
          t.status === "verified" &&
          t.market.priceUsd !== null,
      )
      .slice(0, 6);
    if (peers.length > 0) {
      return {
        title: `Related ${spec ? spec.label : "Assets"}`,
        items: peers,
      };
    }
  }

  return { title: "Related Variants", items: [] };
}

function buildXAxisDateLabels(
  updatedAt: number,
  range: "7d" | "24h",
): [string, string, string, string] {
  const endMs = Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now();
  if (range === "24h") {
    return ["-24h", "-16h", "-8h", "Now"];
  }
  const fmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const dayMs = 24 * 60 * 60 * 1000;
  return [
    fmt.format(new Date(endMs - 6 * dayMs)),
    fmt.format(new Date(endMs - 4 * dayMs)),
    fmt.format(new Date(endMs - 2 * dayMs)),
    fmt.format(new Date(endMs)),
  ];
}

interface AreaChartGeometry {
  lineD: string;
  areaD: string;
  lastX: string;
  lastY: string;
  topLabel: string;
  midLabel: string;
  botLabel: string;
  strokeColor: string;
  gradColor: string;
  toneClass: string;
}

function buildAreaChartGeometry(
  points: readonly number[],
  tone: "pos" | "neg" | "flat",
): AreaChartGeometry {
  const left = 8;
  const right = 594;
  const top = 16;
  const bottom = 196;
  const plotW = right - left;
  const plotH = bottom - top;

  let min = points[0]!;
  let max = points[0]!;
  for (const pt of points) {
    if (pt < min) min = pt;
    if (pt > max) max = pt;
  }
  const rawRange = max - min;
  const padVal = rawRange > 0 ? rawRange * 0.06 : max * 0.01 || 1;
  const lo = Math.max(0, min - padVal);
  const hi = max + padVal;
  const span = hi - lo || 1;

  const coords: Array<{ x: number; y: number }> = [];
  const lastIdx = points.length - 1;
  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i]!;
    const x = left + (i / lastIdx) * plotW;
    const y = top + plotH - ((pt - lo) / span) * plotH;
    coords.push({ x, y });
  }

  const lineD = coords
    .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");
  const first = coords[0]!;
  const last = coords[coords.length - 1]!;
  const areaD = `${lineD} L${last.x.toFixed(1)},${bottom} L${first.x.toFixed(1)},${bottom} Z`;

  const strokeColor =
    tone === "pos" ? "#00884c" : tone === "neg" ? "#9f0712" : "#2d2d2d";
  const gradColor =
    tone === "pos" ? "#00a544" : tone === "neg" ? "#e11d48" : "#67656f";

  return {
    lineD,
    areaD,
    lastX: last.x.toFixed(1),
    lastY: last.y.toFixed(1),
    topLabel: formatPriceUsd(max),
    midLabel: formatPriceUsd((max + min) / 2),
    botLabel: formatPriceUsd(min),
    strokeColor,
    gradColor,
    toneClass: `chart-tone-${tone}`,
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
      <path d="${trackD}" stroke="#efeff4" stroke-width="14" stroke-linecap="round"/>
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
    clamped >= 80 ? "#00884c" : clamped >= 50 ? "#d97706" : "#9f0712";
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
    <path d="${trackD}" stroke="#efeff4" stroke-width="14" stroke-linecap="round"/>
    ${valueArc}
    <text x="${cx}" y="84" text-anchor="middle" class="gauge-val">${escapeHtml(displayScore)}<tspan class="gauge-denom"> / 100</tspan></text>
    <text x="${cx}" y="106" text-anchor="middle" class="gauge-sub ${tierClass}">${escapeHtml(tierLabel)}</text>
  </svg>`;

  return { svgHtml, tierLabel, tierClass };
}

function buildSecurityIcon(kind: "ok" | "warn" | "neutral"): string {
  if (kind === "ok") {
    return `<span class="sec-ico sec-ico-ok" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none"><path d="M3.5 8.2L6.6 11.2L12.5 5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
  }
  if (kind === "warn") {
    return `<span class="sec-ico sec-ico-warn" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none"><circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.5"/><path d="M8 5.1V8.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="10.9" r="0.9" fill="currentColor"/></svg></span>`;
  }
  return `<span class="sec-ico sec-ico-neutral" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none"><path d="M4.5 8H11.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span>`;
}

function buildAboutText(token: RegistryToken): string {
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

  const safeSymbol = escapeHtml(token.symbol);
  const safeName = escapeHtml(token.name);
  const safeMint = escapeHtml(token.mint);
  const shortMint = escapeHtml(shortenMint(token.mint));
  const monogram = escapeHtml(token.symbol.slice(0, 2).toUpperCase());

  const tradeHref = escapeHtml(
    `${tradeBaseUrl}/t/${encodeURIComponent(token.symbol)}`,
  );
  const solscanHref = escapeHtml(
    `https://solscan.io/token/${encodeURIComponent(token.mint)}`,
  );
  const solscanHoldersHref = escapeHtml(
    `https://solscan.io/token/${encodeURIComponent(token.mint)}#holders`,
  );
  const birdeyeHref = escapeHtml(
    `https://birdeye.so/token/${encodeURIComponent(token.mint)}?chain=solana`,
  );
  const dexScreenerHref = escapeHtml(
    `https://dexscreener.com/solana/${encodeURIComponent(token.mint)}`,
  );
  const websiteRaw = token.website ?? input.profile?.website ?? null;
  const websiteHref =
    websiteRaw && isSafeHttpsUrl(websiteRaw) ? escapeHtml(websiteRaw) : null;
  const twitterRaw = token.socials?.twitter ?? input.profile?.twitter ?? null;
  const twitterHref =
    twitterRaw && isSafeHttpsUrl(twitterRaw) ? escapeHtml(twitterRaw) : null;
  const telegramRaw = token.socials?.telegram ?? input.profile?.telegram ?? null;
  const telegramHref =
    telegramRaw && isSafeHttpsUrl(telegramRaw) ? escapeHtml(telegramRaw) : null;

  const related = selectRelatedVariants(token, input.searchTokens);
  const pools = input.pools ?? [];

  const avatarMarkup =
    token.logoUrl && isSafeHttpsUrl(token.logoUrl)
      ? `<span class="tok-avatar tok-avatar-lg" data-avatar><img class="tok-img" src="${escapeHtml(token.logoUrl)}" alt="${safeSymbol} icon" width="48" height="48" decoding="async" referrerpolicy="no-referrer" /><span class="tok-mono" hidden>${monogram}</span></span>`
      : `<span class="tok-avatar tok-avatar-lg"><span class="tok-mono">${monogram}</span></span>`;

  const verifiedBadge =
    token.status === "verified"
      ? `<span class="id-verified" title="Verified token">${VERIFIED_CHECK_SVG}</span>`
      : "";

  const programLabel =
    token.program === "token-2022" ? "Token-2022" : "SPL Token";
  const programIdStr =
    token.program === "token-2022"
      ? TOKEN_2022_PROGRAM_ID
      : SPL_TOKEN_PROGRAM_ID;
  const decimalsPill =
    token.decimals !== null ? `${token.decimals} dec` : "— dec";
  const sourcesCountLabel = `${token.sources.length} ${token.sources.length === 1 ? "SOURCE" : "SOURCES"}`;
  const sourcesTooltip = escapeHtml(
    token.sources.map(formatSourceLabel).join(", "),
  );

  // Caution Banner Logic (flagged advisory OR stablecoin > 0.5% off $1.00 peg)
  const isStablecoin = token.lists.includes("stablecoins");
  const pegDeviation =
    isStablecoin && token.market.priceUsd !== null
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

  // Price & Real Sparkline Chart (7D + 24H)
  const change1h = formatChangePct(token.market.change1hPct);
  const change24h = formatChangePct(token.market.change24hPct);
  const change7d = formatChangePct(token.market.change7dPct);
  const updatedDate = escapeHtml(formatUpdatedDate(updatedAt));

  const spark7d =
    token.market.sparkline7d && token.market.sparkline7d.length >= 2
      ? token.market.sparkline7d
      : null;
  const spark24h = sliceSparkline24h(spark7d);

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
    const geo = buildAreaChartGeometry(spark7d, defaultTone);
    const xTicks = buildXAxisDateLabels(updatedAt, "7d");
    chartSectionHtml = `<div class="chart-wrap">
      <svg id="detail-chart-svg" class="area-chart-svg ${geo.toneClass}" viewBox="0 0 680 226" width="100%" height="226" fill="none" role="img" aria-label="${safeName} price history chart">
        <defs>
          <linearGradient id="price-area-grad" x1="0" y1="0" x2="0" y2="1">
            <stop id="chart-grad-stop-top" offset="0%" stop-color="${geo.gradColor}" stop-opacity="0.16"/>
            <stop id="chart-grad-stop-bot" offset="100%" stop-color="${geo.gradColor}" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <line x1="8" y1="16" x2="594" y2="16" stroke="rgba(31,31,33,0.06)" stroke-width="1"/>
        <line x1="8" y1="106" x2="594" y2="106" stroke="rgba(31,31,33,0.06)" stroke-width="1"/>
        <line x1="8" y1="196" x2="594" y2="196" stroke="rgba(31,31,33,0.06)" stroke-width="1"/>
        <line id="chart-ref-line" x1="8" y1="${geo.lastY}" x2="594" y2="${geo.lastY}" stroke="rgba(31,31,33,0.18)" stroke-width="1" stroke-dasharray="3 4"/>
        <path id="chart-area-path" d="${geo.areaD}" fill="url(#price-area-grad)"/>
        <path id="chart-line-path" d="${geo.lineD}" stroke="${geo.strokeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <line id="chart-hover-line" x1="8" y1="16" x2="8" y2="196" stroke="rgba(14,14,15,0.28)" stroke-width="1" stroke-dasharray="2 3" hidden/>
        <circle id="chart-hover-dot" cx="8" cy="106" r="4" fill="${geo.strokeColor}" stroke="#ffffff" stroke-width="2" hidden/>
        <circle id="chart-dot-halo" cx="${geo.lastX}" cy="${geo.lastY}" r="6.5" fill="${geo.strokeColor}" fill-opacity="0.18"/>
        <circle id="chart-dot" cx="${geo.lastX}" cy="${geo.lastY}" r="3.2" fill="${geo.strokeColor}"/>
        <text id="chart-tick-top" x="604" y="20" class="chart-tick">${escapeHtml(geo.topLabel)}</text>
        <text id="chart-tick-mid" x="604" y="110" class="chart-tick">${escapeHtml(geo.midLabel)}</text>
        <text id="chart-tick-bot" x="604" y="200" class="chart-tick">${escapeHtml(geo.botLabel)}</text>
        <text id="chart-x-0" x="8" y="218" class="chart-tick">${escapeHtml(xTicks[0])}</text>
        <text id="chart-x-1" x="203" y="218" text-anchor="middle" class="chart-tick">${escapeHtml(xTicks[1])}</text>
        <text id="chart-x-2" x="398" y="218" text-anchor="middle" class="chart-tick">${escapeHtml(xTicks[2])}</text>
        <text id="chart-x-3" x="594" y="218" text-anchor="end" class="chart-tick">${escapeHtml(xTicks[3])}</text>
      </svg>
      <div class="chart-controls">
        <div class="range-switch" role="group" aria-label="Chart timeframe">
          <button type="button" class="range-btn" data-chart-range="24h" aria-pressed="false">24H</button>
          <button type="button" class="range-btn is-active" data-chart-range="7d" aria-pressed="true">7D</button>
        </div>
        <span class="chart-source-note">Observed CoinGecko spot series</span>
      </div>
    </div>`;
  } else {
    chartSectionHtml = `<div class="chart-empty-frame">
      <div class="chart-empty-title">Live chart history unavailable for this mint</div>
      <div class="chart-empty-sub">Pennysia never synthesizes price charts when real upstream series are absent.</div>
    </div>`;
  }

  // Stats Row 3 & Row 4 visibility checks
  const hasRow3Stats =
    token.market.change1hPct !== null ||
    token.market.change7dPct !== null ||
    token.market.holders !== null ||
    token.market.marketCapRank !== null;

  const hasRow4Stats =
    (token.market.volume1hUsd ?? null) !== null ||
    (token.market.trades1h ?? null) !== null ||
    (token.market.trades24h ?? null) !== null ||
    (token.market.traders24h ?? null) !== null;

  const rankText =
    token.market.marketCapRank !== null
      ? `#${token.market.marketCapRank.toLocaleString("en-US")}`
      : "—";

  // Security Left Card: Peg Status (for stablecoins with price) + Checklist
  let pegSectionHtml = "";
  if (isStablecoin && token.market.priceUsd !== null) {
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
            ? `<span class="attest-yes">${buildSecurityIcon("ok")}<span>Attested</span></span>`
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

  const notesHtml = token.notes
    ? `<span class="meta-notes">${escapeHtml(token.notes)}</span>`
    : `<span class="meta-muted">No special curation notes recorded for this mint.</span>`;

  const overrideTag = token.sources.includes("kv-override")
    ? `<span class="override-tag">Operator override active</span>`
    : "";

  const rawAbout = input.profile?.description ?? buildAboutText(token);
  const aboutText = escapeHtml(rawAbout);
  const isLongAbout = rawAbout.length > 340;

  // Build Solana Markets table HTML (when live GeckoTerminal pools exist)
  const marketsSectionHtml =
    pools.length > 0
      ? `<section class="detail-section" aria-label="Solana DEX markets">
          <div class="section-head-row">
            <h2 class="section-heading">Solana Markets</h2>
            <span class="section-sub">Top live DEX pools</span>
          </div>
          <div class="markets-card">
            <div class="markets-scroll">
              <table class="markets-table">
                <thead>
                  <tr>
                    <th>Pool</th>
                    <th>DEX</th>
                    <th class="col-num">Liquidity</th>
                    <th class="col-num">24H Volume</th>
                    <th class="col-num">24H Trades</th>
                  </tr>
                </thead>
                <tbody>
                  ${pools
                    .map((p) => {
                      const poolUrl = escapeHtml(
                        `https://solscan.io/account/${encodeURIComponent(p.poolAddress)}`,
                      );
                      return `<tr>
                        <td>
                          <a class="pool-link" href="${poolUrl}" target="_blank" rel="noopener noreferrer">
                            <span class="pool-pair">${escapeHtml(p.pairName)}</span>
                            <span class="pool-addr">${escapeHtml(shortenMint(p.poolAddress))} &#8599;</span>
                          </a>
                        </td>
                        <td><span class="dex-pill">${escapeHtml(p.dexLabel)}</span></td>
                        <td class="col-num tnum">${escapeHtml(formatCompactUsd(p.liquidityUsd))}</td>
                        <td class="col-num tnum">${escapeHtml(formatCompactUsd(p.volume24hUsd))}</td>
                        <td class="col-num tnum">${escapeHtml(formatInteger(p.trades24h))}</td>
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
                        <span class="variant-name">${escapeHtml(v.name)}</span>
                        ${v.status === "verified" ? VERIFIED_CHECK_SVG : ""}
                      </div>
                      <div class="variant-sym">$${escapeHtml(v.symbol)}</div>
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

  const detailClientData = safeJsonForScript({
    paletteTokens: (input.searchTokens ?? [token]).map(toCompactPaletteToken),
    updatedAt,
    latestPriceText: formatPriceUsd(token.market.priceUsd),
    latestDateText: `Observed ${updatedDate} UTC`,
    chart: spark7d
      ? {
          full: spark7d,
          day: spark24h ?? spark7d,
          change24h: token.market.change24hPct,
          change7d: token.market.change7dPct,
          xLabels7d: buildXAxisDateLabels(updatedAt, "7d"),
          xLabels24h: buildXAxisDateLabels(updatedAt, "24h"),
        }
      : null,
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeName} ($${safeSymbol}) — Pennysia Tokens</title>
  <meta name="description" content="${safeName} ($${safeSymbol}) Solana mint metrics, live chart, security signals, and 4-source attestations on Pennysia Tokens." />
  <meta name="color-scheme" content="light" />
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
      font-size: 28px;
      font-weight: 600;
      letter-spacing: -0.025em;
      line-height: 1.15;
      color: var(--text-extra-high);
    }

    .id-verified {
      display: inline-flex;
      align-items: center;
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

    .id-pill-sym {
      color: var(--text-extra-high);
      font-weight: 600;
    }

    .id-pill-sources {
      font-size: 11px;
      letter-spacing: 0.04em;
      font-weight: 600;
    }

    .id-icon-links {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 0 0 auto;
    }

    .icon-circle-btn {
      width: 36px;
      height: 36px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: #ffffff;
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

    .area-chart-svg {
      display: block;
      width: 100%;
      height: auto;
      overflow: visible;
    }

    .chart-tick {
      font-family: var(--font-sans);
      font-size: 11px;
      fill: rgba(14, 14, 15, 0.45);
      font-variant-numeric: tabular-nums;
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

    .range-switch {
      display: inline-flex;
      padding: 3px;
      border-radius: 9999px;
      background: var(--surface);
      gap: 2px;
    }

    .range-btn {
      height: 28px;
      padding: 0 14px;
      border: none;
      border-radius: 9999px;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .range-btn:hover { color: var(--text-extra-high); }

    .range-btn.is-active {
      background: #ffffff;
      color: var(--text-extra-high);
      box-shadow: 0 1px 3px rgba(14, 14, 15, 0.08);
    }

    .chart-source-note {
      font-size: 12px;
      color: var(--text-extra-low);
    }

    .chart-empty-frame {
      margin-top: 14px;
      height: 176px;
      border-radius: 14px;
      border: 1px dashed var(--border-medium);
      background: var(--surface);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 20px;
      gap: 4px;
    }

    .chart-empty-title {
      font-size: 13.5px;
      font-weight: 500;
      color: var(--text-medium);
    }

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
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.02em;
      color: var(--text-extra-high);
    }

    /* Stats 4-Column Hairline Grid */
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      border-top: 1px solid var(--border-light);
      border-bottom: 1px solid var(--border-light);
    }

    .stat-cell {
      padding: 16px 14px;
      border-bottom: 1px solid var(--border-light);
      border-right: 1px solid var(--border-light);
    }

    .stat-cell:nth-child(4n) { border-right: none; }
    .stat-cell-last-row { border-bottom: none; }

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
      background: var(--card);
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
      background: #fafafc;
      white-space: nowrap;
    }

    .markets-table tbody tr {
      border-bottom: 1px solid var(--border-light);
      transition: background-color 100ms ease;
    }

    .markets-table tbody tr:last-child { border-bottom: none; }
    .markets-table tbody tr:hover { background: #fafafc; }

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
      flex-direction: column;
      gap: 2px;
      text-decoration: none;
      color: var(--text-extra-high);
    }

    .pool-pair {
      font-weight: 600;
      font-size: 13.5px;
    }

    .pool-link:hover .pool-pair { text-decoration: underline; }

    .pool-addr {
      font-family: var(--font-mono);
      font-size: 11.5px;
      color: var(--text-low);
    }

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
    .variants-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }

    .variant-card {
      border: 1px solid var(--border-light);
      border-radius: 14px;
      background: var(--card);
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
      box-shadow: 0 4px 14px rgba(14, 14, 15, 0.05);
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
      background: #ffffff;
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
      background: var(--card);
      padding: 18px 20px;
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

    .sec-row-left {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      color: var(--text-medium);
    }

    .sec-ico {
      width: 22px;
      height: 22px;
      border-radius: 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 22px;
    }

    .sec-ico-ok {
      background: var(--pos-badge);
      color: var(--pos);
    }

    .sec-ico-warn {
      background: var(--warn-badge);
      color: var(--warn);
    }

    .sec-ico-neutral {
      background: var(--surface);
      color: var(--muted-head);
    }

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
      fill: #0e0e0f;
      font-variant-numeric: tabular-nums;
    }

    .gauge-val-none { fill: rgba(14, 14, 15, 0.35); }

    .gauge-denom {
      font-size: 13px;
      font-weight: 500;
      fill: rgba(14, 14, 15, 0.45);
    }

    .gauge-sub {
      font-family: var(--font-sans);
      font-size: 12.5px;
      font-weight: 600;
      fill: rgba(14, 14, 15, 0.52);
    }

    .gauge-tier-high { fill: #00884c; }
    .gauge-tier-mid { fill: #b45309; }
    .gauge-tier-low { fill: #9f0712; }
    .gauge-tier-none { fill: rgba(14, 14, 15, 0.45); }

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

    /* Metadata Card */
    .meta-card {
      border: 1px solid var(--border-light);
      border-radius: 14px;
      background: var(--card);
      padding: 4px 20px;
    }

    .meta-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      padding: 13px 0;
      border-bottom: 1px solid var(--border-light);
      font-size: 13.5px;
    }

    .meta-row:last-child { border-bottom: none; }

    .meta-key {
      color: var(--text-low);
      flex: 0 0 130px;
    }

    .meta-val {
      text-align: right;
      color: var(--text-extra-high);
      min-width: 0;
      word-break: break-word;
    }

    .meta-mono {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-medium);
    }

    .meta-pills {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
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

    .side-card {
      border: 1px solid var(--border-light);
      border-radius: 16px;
      background: var(--card);
      padding: 18px;
    }

    .side-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 3px;
      padding: 3px;
      border-radius: 10px;
      background: var(--surface);
      margin-bottom: 14px;
    }

    .side-tab {
      height: 32px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .side-tab:hover { color: var(--text-extra-high); }

    .side-tab.is-active {
      background: #ffffff;
      color: var(--text-extra-high);
      box-shadow: 0 1px 3px rgba(14, 14, 15, 0.08);
    }

    .venue-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .venue-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 10px;
      border-radius: 10px;
      text-decoration: none;
      color: var(--text-extra-high);
      transition: background-color 120ms ease;
    }

    .venue-item:hover { background: var(--surface); }

    .venue-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }

    .venue-num {
      width: 22px;
      height: 22px;
      border-radius: 9999px;
      background: var(--surface);
      color: var(--text-low);
      font-size: 11.5px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 22px;
    }

    .venue-name {
      font-size: 13.5px;
      font-weight: 600;
      color: var(--text-extra-high);
      line-height: 1.25;
    }

    .venue-sub {
      font-size: 12px;
      color: var(--text-low);
      line-height: 1.25;
    }

    .venue-arrow {
      font-size: 13px;
      color: var(--text-low);
      flex: 0 0 auto;
    }

    .side-primary-cta {
      margin-top: 14px;
      width: 100%;
      height: 42px;
      border-radius: 9999px;
      background: var(--text-extra-high);
      color: #ffffff;
      font-size: 13.5px;
      font-weight: 600;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: opacity 140ms ease;
    }

    .side-primary-cta:hover { opacity: 0.86; }

    .inspect-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      font-size: 13px;
    }

    .inspect-row {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border-light);
    }

    .inspect-row:last-child {
      border-bottom: none;
      padding-bottom: 0;
    }

    .inspect-label {
      font-size: 11.5px;
      color: var(--text-low);
    }

    .inspect-code {
      font-family: var(--font-mono);
      font-size: 11.5px;
      color: var(--text-high);
      word-break: break-all;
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
      .stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .stat-cell:nth-child(2n) { border-right: none; }
      .security-grid { grid-template-columns: 1fr; }
      .variants-grid { grid-template-columns: 1fr; }
      .meta-row { flex-direction: column; gap: 6px; }
      .meta-val { text-align: left; }
      .meta-pills { justify-content: flex-start; }
    }
  </style>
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
            <h1>${safeName}</h1>
            ${verifiedBadge}
          </div>
          <div class="id-pills">
            <span class="id-pill id-pill-sym">$${safeSymbol}</span>
            <button type="button" class="mint-copy" data-copy-mint="${safeMint}" title="Copy mint address: ${safeMint}" aria-label="Copy ${safeSymbol} mint address">
              <span>${shortMint}</span>
              <span class="copy-label">Copy</span>
            </button>
            <span class="id-pill">${escapeHtml(programLabel)}</span>
            <span class="id-pill tnum">${escapeHtml(decimalsPill)}</span>
            <span class="id-pill id-pill-sources" title="${sourcesTooltip}">${escapeHtml(sourcesCountLabel)}</span>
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
          <svg viewBox="0 0 18 18" width="16" height="16" fill="none" aria-hidden="true">
            <path d="M5.5 12.5L12.5 5.5M7 5.5H12.5V11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </a>
        ${
          websiteHref
            ? `<a class="icon-circle-btn" href="${websiteHref}" target="_blank" rel="noopener noreferrer" title="Project website" aria-label="Project website">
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
          <svg viewBox="0 0 18 18" width="14" height="14" fill="none" aria-hidden="true">
            <path d="M3.5 3.5L14.5 14.5M14.5 3.5L3.5 14.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
          </svg>
        </a>`
            : ""
        }
        ${
          telegramHref
            ? `<a class="icon-circle-btn" href="${telegramHref}" target="_blank" rel="noopener noreferrer" title="Telegram" aria-label="Official Telegram">
          <svg viewBox="0 0 18 18" width="15" height="15" fill="none" aria-hidden="true">
            <path d="M15.2 3.4L2.6 8.3L7.2 10L13.1 5.6L8.8 11.1L12.9 14.2L15.2 3.4Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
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
              <span id="price-delta-display" class="price-delta tnum tone-${change24h.tone}">${escapeHtml(change24h.text)}</span>
            </div>
            <div id="price-date-display" class="price-date">Observed ${updatedDate} UTC</div>
          </div>
          ${chartSectionHtml}
        </section>

        <section class="detail-section" aria-label="Token statistics">
          <h2 class="section-heading">Stats</h2>
          <div class="stats-grid">
            <div class="stat-cell">
              <div class="stat-label">Market Cap <span class="stat-info" title="Circulating supply multiplied by current spot price">i</span></div>
              <div class="stat-val tnum">${escapeHtml(formatCompactUsd(token.market.marketCapUsd))}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-label">Liquidity <span class="stat-info" title="Total available Solana DEX pool liquidity">i</span></div>
              <div class="stat-val tnum">${escapeHtml(formatCompactUsd(token.market.liquidityUsd))}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-label">24H Volume <span class="stat-info" title="Observed 24-hour trading volume">i</span></div>
              <div class="stat-val tnum">${escapeHtml(formatCompactUsd(token.market.volume24hUsd))}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-label">Circulating Supply</div>
              <div class="stat-val tnum">${escapeHtml(formatCompactNumber(token.market.circulatingSupply))}</div>
            </div>
            <div class="stat-cell${hasRow3Stats || hasRow4Stats ? "" : " stat-cell-last-row"}">
              <div class="stat-label">Price</div>
              <div class="stat-val tnum">${escapeHtml(formatPriceUsd(token.market.priceUsd))}</div>
            </div>
            <div class="stat-cell${hasRow3Stats || hasRow4Stats ? "" : " stat-cell-last-row"}">
              <div class="stat-label">24H Change</div>
              <div class="stat-val tnum tone-${change24h.tone}">${escapeHtml(change24h.text)}</div>
            </div>
            <div class="stat-cell${hasRow3Stats || hasRow4Stats ? "" : " stat-cell-last-row"}">
              <div class="stat-label">FDV <span class="stat-info" title="Fully diluted valuation based on total token supply">i</span></div>
              <div class="stat-val tnum">${escapeHtml(formatCompactUsd(token.market.fdvUsd))}</div>
            </div>
            <div class="stat-cell${hasRow3Stats || hasRow4Stats ? "" : " stat-cell-last-row"}">
              <div class="stat-label">Total Supply</div>
              <div class="stat-val tnum">${escapeHtml(formatCompactNumber(token.market.totalSupply))}</div>
            </div>
            ${
              hasRow3Stats
                ? `<div class="stat-cell${hasRow4Stats ? "" : " stat-cell-last-row"}">
              <div class="stat-label">1H Change</div>
              <div class="stat-val tnum tone-${change1h.tone}">${escapeHtml(change1h.text)}</div>
            </div>
            <div class="stat-cell${hasRow4Stats ? "" : " stat-cell-last-row"}">
              <div class="stat-label">7D Change</div>
              <div class="stat-val tnum tone-${change7d.tone}">${escapeHtml(change7d.text)}</div>
            </div>
            <div class="stat-cell${hasRow4Stats ? "" : " stat-cell-last-row"}">
              <div class="stat-label">Holders</div>
              <div class="stat-val tnum">${escapeHtml(formatInteger(token.market.holders))}</div>
            </div>
            <div class="stat-cell${hasRow4Stats ? "" : " stat-cell-last-row"}">
              <div class="stat-label">Market Cap Rank</div>
              <div class="stat-val tnum">${escapeHtml(rankText)}</div>
            </div>`
                : ""
            }
            ${
              hasRow4Stats
                ? `<div class="stat-cell stat-cell-last-row">
              <div class="stat-label">1H Volume</div>
              <div class="stat-val tnum">${escapeHtml(formatCompactUsd(token.market.volume1hUsd ?? null))}</div>
            </div>
            <div class="stat-cell stat-cell-last-row">
              <div class="stat-label">1H Trades</div>
              <div class="stat-val tnum">${escapeHtml(formatInteger(token.market.trades1h ?? null))}</div>
            </div>
            <div class="stat-cell stat-cell-last-row">
              <div class="stat-label">24H Trades</div>
              <div class="stat-val tnum">${escapeHtml(formatInteger(token.market.trades24h ?? null))}</div>
            </div>
            <div class="stat-cell stat-cell-last-row">
              <div class="stat-label">24H Traders</div>
              <div class="stat-val tnum">${escapeHtml(formatInteger(token.market.traders24h ?? null))}</div>
            </div>`
                : ""
            }
          </div>
        </section>

        ${marketsSectionHtml}

        <section class="detail-section" aria-label="Security and attestations">
          <h2 class="section-heading">Security</h2>
          <div class="security-grid">
            <div class="sec-card">
              ${pegSectionHtml}
              <div class="sec-list">
                <div class="sec-row">
                  <span class="sec-row-left">${buildSecurityIcon(mintAuthRow.icon)}<span>Mint Authority</span></span>
                  <span class="${mintAuthRow.cls}">${mintAuthRow.value}</span>
                </div>
                <div class="sec-row">
                  <span class="sec-row-left">${buildSecurityIcon(freezeAuthRow.icon)}<span>Freeze Authority</span></span>
                  <span class="${freezeAuthRow.cls}">${freezeAuthRow.value}</span>
                </div>
                <div class="sec-row">
                  <span class="sec-row-left">${buildSecurityIcon(distRow.icon)}<span>Distribution</span></span>
                  <span class="${distRow.cls} tnum">${escapeHtml(distRow.value)}</span>
                </div>
                <div class="sec-row">
                  <span class="sec-row-left">${buildSecurityIcon(advisoryRow.icon)}<span>Operator Advisory</span></span>
                  <span class="${advisoryRow.cls}">${advisoryRow.value}</span>
                </div>
                <div class="sec-row">
                  <span class="sec-row-left">${buildSecurityIcon(liqRow.icon)}<span>Liquidity</span></span>
                  <span class="${liqRow.cls} tnum">${escapeHtml(liqRow.value)}</span>
                </div>
                <div class="sec-row">
                  <span class="sec-row-left">${buildSecurityIcon(holdersRow.icon)}<span>Holders</span></span>
                  <span class="${holdersRow.cls} tnum">${escapeHtml(holdersRow.value)}</span>
                </div>
              </div>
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

        <section class="detail-section" aria-label="Token metadata and lists">
          <h2 class="section-heading">Token Metadata &amp; Lists</h2>
          <div class="meta-card">
            <div class="meta-row">
              <div class="meta-key">Mint Address</div>
              <div class="meta-val">
                <button type="button" class="mint-copy" data-copy-mint="${safeMint}" aria-label="Copy full mint address">
                  <span>${safeMint}</span>
                  <span class="copy-label">Copy</span>
                </button>
              </div>
            </div>
            <div class="meta-row">
              <div class="meta-key">Token Program</div>
              <div class="meta-val">${escapeHtml(programLabel)}</div>
            </div>
            <div class="meta-row">
              <div class="meta-key">Decimals</div>
              <div class="meta-val tnum">${token.decimals !== null ? escapeHtml(String(token.decimals)) : "&mdash;"}</div>
            </div>
            <div class="meta-row">
              <div class="meta-key">CoinGecko ID</div>
              <div class="meta-val meta-mono">${token.coingeckoId ? escapeHtml(token.coingeckoId) : "&mdash;"}</div>
            </div>
            <div class="meta-row">
              <div class="meta-key">Curated Lists</div>
              <div class="meta-val"><div class="meta-pills">${listPillsHtml}</div></div>
            </div>
            <div class="meta-row">
              <div class="meta-key">Pennysia Notes</div>
              <div class="meta-val">${notesHtml}${overrideTag ? `<div>${overrideTag}</div>` : ""}</div>
            </div>
          </div>
        </section>
      </main>

      <aside class="detail-aside" aria-label="Trade and token overview">
        <div class="side-card">
          <div class="side-tabs" role="tablist" aria-label="Venue view">
            <button type="button" class="side-tab is-active" data-side-tab="trade" role="tab" aria-selected="true">Trade</button>
            <button type="button" class="side-tab" data-side-tab="inspect" role="tab" aria-selected="false">Inspect</button>
          </div>

          <div id="side-panel-trade" role="tabpanel">
            <div class="venue-list">
              <a class="venue-item" href="${tradeHref}" target="_blank" rel="noopener noreferrer">
                <span class="venue-left">
                  <span class="venue-num">1</span>
                  <span>
                    <div class="venue-name">Pennysia Prime Broker</div>
                    <div class="venue-sub">Trade $${safeSymbol}</div>
                  </span>
                </span>
                <span class="venue-arrow" aria-hidden="true">&#8599;</span>
              </a>
              <a class="venue-item" href="${solscanHref}" target="_blank" rel="noopener noreferrer">
                <span class="venue-left">
                  <span class="venue-num">2</span>
                  <span>
                    <div class="venue-name">Solscan</div>
                    <div class="venue-sub">Mint account</div>
                  </span>
                </span>
                <span class="venue-arrow" aria-hidden="true">&#8599;</span>
              </a>
              <a class="venue-item" href="${birdeyeHref}" target="_blank" rel="noopener noreferrer">
                <span class="venue-left">
                  <span class="venue-num">3</span>
                  <span>
                    <div class="venue-name">Birdeye</div>
                    <div class="venue-sub">On-chain analytics</div>
                  </span>
                </span>
                <span class="venue-arrow" aria-hidden="true">&#8599;</span>
              </a>
              <a class="venue-item" href="${dexScreenerHref}" target="_blank" rel="noopener noreferrer">
                <span class="venue-left">
                  <span class="venue-num">4</span>
                  <span>
                    <div class="venue-name">DexScreener</div>
                    <div class="venue-sub">DEX pools</div>
                  </span>
                </span>
                <span class="venue-arrow" aria-hidden="true">&#8599;</span>
              </a>
            </div>
            <a class="side-primary-cta" href="${tradeHref}" target="_blank" rel="noopener noreferrer">Trade $${safeSymbol} on Pennysia <span aria-hidden="true">&#8599;</span></a>
          </div>

          <div id="side-panel-inspect" role="tabpanel" hidden>
            <div class="inspect-list">
              <div class="inspect-row">
                <span class="inspect-label">Canonical Solana Mint</span>
                <span class="inspect-code">${safeMint}</span>
              </div>
              <div class="inspect-row">
                <span class="inspect-label">Program ID (${escapeHtml(programLabel)})</span>
                <span class="inspect-code">${escapeHtml(programIdStr)}</span>
              </div>
              <div class="inspect-row">
                <span class="inspect-label">Holders Explorer</span>
                <a class="venue-item" href="${solscanHoldersHref}" target="_blank" rel="noopener noreferrer">
                  <span class="venue-name">Inspect holders on Solscan</span>
                  <span class="venue-arrow" aria-hidden="true">&#8599;</span>
                </a>
              </div>
            </div>
          </div>
        </div>

        <div class="side-card">
          <h2 class="about-title">About ${safeName}</h2>
          <p id="about-body-text" class="about-body${isLongAbout ? " is-clamped" : ""}">${aboutText}</p>
          ${
            isLongAbout
              ? `<button type="button" class="about-toggle-btn" id="about-toggle-btn" aria-expanded="false">Read more</button>`
              : ""
          }
        </div>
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

      // Copy-to-clipboard handler
      document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target.closest("[data-copy-mint]") : null;
        if (!target) return;
        const mint = target.getAttribute("data-copy-mint");
        if (!mint) return;
        const label = target.querySelector(".copy-label");
        const onCopied = () => {
          target.classList.add("is-copied");
          if (label) label.textContent = "Copied";
          window.setTimeout(() => {
            target.classList.remove("is-copied");
            if (label) label.textContent = "Copy";
          }, 1400);
        };
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(mint).then(onCopied).catch(() => {});
        }
      });

      // Avatar error fallback
      const avatars = document.querySelectorAll("[data-avatar] img");
      for (const img of avatars) {
        img.addEventListener("error", () => {
          img.hidden = true;
          const fallback = img.nextElementSibling;
          if (fallback) fallback.hidden = false;
        });
      }

      // Sidebar Trade / Inspect segmented tabs
      const sideTabs = Array.from(document.querySelectorAll("[data-side-tab]"));
      const tradePanel = document.getElementById("side-panel-trade");
      const inspectPanel = document.getElementById("side-panel-inspect");
      for (const btn of sideTabs) {
        btn.addEventListener("click", () => {
          const which = btn.getAttribute("data-side-tab");
          for (const b of sideTabs) {
            const act = b === btn;
            b.classList.toggle("is-active", act);
            b.setAttribute("aria-selected", act ? "true" : "false");
          }
          if (tradePanel) tradePanel.hidden = which !== "trade";
          if (inspectPanel) inspectPanel.hidden = which !== "inspect";
        });
      }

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

      // Interactive 24H / 7D area chart switch + hover crosshair readout (real sparkline points only)
      if (chartData) {
        const chartSvg = document.getElementById("detail-chart-svg");
        const rangeBtns = Array.from(document.querySelectorAll("[data-chart-range]"));
        const linePath = document.getElementById("chart-line-path");
        const areaPath = document.getElementById("chart-area-path");
        const refLine = document.getElementById("chart-ref-line");
        const hoverLine = document.getElementById("chart-hover-line");
        const hoverDot = document.getElementById("chart-hover-dot");
        const dot = document.getElementById("chart-dot");
        const dotHalo = document.getElementById("chart-dot-halo");
        const stopTop = document.getElementById("chart-grad-stop-top");
        const stopBot = document.getElementById("chart-grad-stop-bot");
        const tickTop = document.getElementById("chart-tick-top");
        const tickMid = document.getElementById("chart-tick-mid");
        const tickBot = document.getElementById("chart-tick-bot");
        const xTicks = [
          document.getElementById("chart-x-0"),
          document.getElementById("chart-x-1"),
          document.getElementById("chart-x-2"),
          document.getElementById("chart-x-3"),
        ];
        const heroPriceEl = document.getElementById("price-hero-display");
        const heroDateEl = document.getElementById("price-date-display");
        const deltaEl = document.getElementById("price-delta-display");

        let activeRange = "7d";
        let activeCoords = [];
        let activePoints = [];
        let activeStroke = "#00884c";

        function fmtP(v) {
          if (typeof v !== "number" || !Number.isFinite(v)) return "\u2014";
          if (v === 0) return "$0.00";
          const a = Math.abs(v);
          if (a >= 10) return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          if (a >= 1) return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
          if (a >= 0.01) return "$" + v.toFixed(4);
          if (a >= 0.0001) return "$" + v.toFixed(6);
          return "$" + v.toPrecision(3);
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

        function updateChart(range) {
          activeRange = range;
          const pts = range === "24h" ? chartData.day : chartData.full;
          if (!Array.isArray(pts) || pts.length < 2) return;
          const pct = range === "24h" ? chartData.change24h : chartData.change7d;
          const delta = fmtDelta(pct);
          const tone =
            delta.tone !== "flat"
              ? delta.tone
              : pts[pts.length - 1] > pts[0]
                ? "pos"
                : pts[pts.length - 1] < pts[0]
                  ? "neg"
                  : "flat";

          const left = 8;
          const right = 594;
          const top = 16;
          const bottom = 196;
          const plotW = right - left;
          const plotH = bottom - top;

          let min = pts[0];
          let max = pts[0];
          for (const p of pts) {
            if (p < min) min = p;
            if (p > max) max = p;
          }
          const rawRange = max - min;
          const padVal = rawRange > 0 ? rawRange * 0.06 : max * 0.01 || 1;
          const lo = Math.max(0, min - padVal);
          const hi = max + padVal;
          const span = hi - lo || 1;

          const lastIdx = pts.length - 1;
          const parts = [];
          const coords = [];
          let firstX = left;
          let lastX = right;
          let lastY = bottom;
          for (let i = 0; i < pts.length; i += 1) {
            const x = left + (i / lastIdx) * plotW;
            const y = top + plotH - ((pts[i] - lo) / span) * plotH;
            coords.push({ x, y });
            parts.push((i === 0 ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1));
            if (i === 0) firstX = x;
            lastX = x;
            lastY = y;
          }

          activeCoords = coords;
          activePoints = pts;
          const lineD = parts.join(" ");
          const areaD = lineD + " L" + lastX.toFixed(1) + "," + bottom + " L" + firstX.toFixed(1) + "," + bottom + " Z";
          const stroke = tone === "pos" ? "#00884c" : tone === "neg" ? "#9f0712" : "#2d2d2d";
          const grad = tone === "pos" ? "#00a544" : tone === "neg" ? "#e11d48" : "#67656f";
          activeStroke = stroke;

          if (linePath) {
            linePath.setAttribute("d", lineD);
            linePath.setAttribute("stroke", stroke);
          }
          if (areaPath) areaPath.setAttribute("d", areaD);
          if (refLine) {
            refLine.setAttribute("y1", lastY.toFixed(1));
            refLine.setAttribute("y2", lastY.toFixed(1));
          }
          if (dot) {
            dot.setAttribute("cx", lastX.toFixed(1));
            dot.setAttribute("cy", lastY.toFixed(1));
            dot.setAttribute("fill", stroke);
          }
          if (dotHalo) {
            dotHalo.setAttribute("cx", lastX.toFixed(1));
            dotHalo.setAttribute("cy", lastY.toFixed(1));
            dotHalo.setAttribute("fill", stroke);
          }
          if (hoverDot) hoverDot.setAttribute("fill", stroke);
          if (stopTop) stopTop.setAttribute("stop-color", grad);
          if (stopBot) stopBot.setAttribute("stop-color", grad);
          if (tickTop) tickTop.textContent = fmtP(max);
          if (tickMid) tickMid.textContent = fmtP((max + min) / 2);
          if (tickBot) tickBot.textContent = fmtP(min);
          const xl = range === "24h" ? chartData.xLabels24h : chartData.xLabels7d;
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

        // Seed initial coordinate array for hover crosshair
        updateChart("7d");

        if (chartSvg) {
          chartSvg.addEventListener("pointermove", (ev) => {
            if (activeCoords.length < 2) return;
            const rect = chartSvg.getBoundingClientRect();
            if (!rect.width) return;
            const svgX = ((ev.clientX - rect.left) / rect.width) * 680;
            const clampedX = Math.max(8, Math.min(594, svgX));
            const ratio = (clampedX - 8) / (594 - 8);
            const idx = Math.max(0, Math.min(activeCoords.length - 1, Math.round(ratio * (activeCoords.length - 1))));
            const pt = activeCoords[idx];
            const val = activePoints[idx];
            if (!pt || typeof val !== "number") return;
            if (hoverLine) {
              hoverLine.hidden = false;
              hoverLine.setAttribute("x1", pt.x.toFixed(1));
              hoverLine.setAttribute("x2", pt.x.toFixed(1));
            }
            if (hoverDot) {
              hoverDot.hidden = false;
              hoverDot.setAttribute("cx", pt.x.toFixed(1));
              hoverDot.setAttribute("cy", pt.y.toFixed(1));
              hoverDot.setAttribute("fill", activeStroke);
            }
            if (heroPriceEl) heroPriceEl.textContent = fmtP(val);
            if (heroDateEl && detailPayload && typeof detailPayload.updatedAt === "number") {
              const spanMs = activeRange === "24h" ? 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
              const ts = detailPayload.updatedAt - spanMs * (1 - idx / (activeCoords.length - 1));
              const d = new Date(ts);
              heroDateEl.textContent = d.toUTCString().replace("GMT", "UTC");
            }
          });
          chartSvg.addEventListener("pointerleave", () => {
            if (hoverLine) hoverLine.hidden = true;
            if (hoverDot) hoverDot.hidden = true;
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

${COMMAND_PALETTE_CLIENT_JS}
      initCommandPalette(paletteTokens);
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
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Token Not Found — Pennysia Tokens</title>
  <meta name="color-scheme" content="light" />
  <style nonce="${safeNonce}">
${SHARED_THEME_CSS}
    .not-found {
      margin: 72px auto 88px;
      max-width: 480px;
      border: 1px solid var(--border-light);
      border-radius: 16px;
      background: #ffffff;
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
      background: var(--text-extra-high);
      color: #ffffff;
      font-size: 13.5px;
      font-weight: 500;
      text-decoration: none;
    }
    .back-pill:hover { opacity: 0.86; }
  </style>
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
</body>
</html>`;
}
