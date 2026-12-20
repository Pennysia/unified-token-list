import {
  isSafeHttpsUrl,
  type PennysiaPrivateRegistryPayload,
  type RegistryToken,
  resolveUpbAppUrl,
  SOL_NATIVE_MINT,
} from "./types.js";
import {
  buildStrictCsp,
  COMMAND_PALETTE_CLIENT_JS,
  escapeHtml,
  formatChangePct,
  formatCompactNumber,
  formatCompactUsd,
  formatPriceUsd,
  formatSourceLabel,
  PENNYSIA_BRAND_HEAD_LINKS,
  renderCommandPaletteHtml,
  renderMiniSparklineSvg,
  renderSiteFooterHtml,
  renderStickyHeaderHtml,
  safeJsonForScript,
  SHARED_THEME_CSS,
  sliceSparkline24h,
  VERIFIED_CHECK_SVG,
} from "./ui-shared.js";

const PAGE_SIZE = 50;

export interface ShowcaseRenderInput {
  tokens: readonly RegistryToken[];
  sourcesActive?: readonly string[];
  updatedAt: number;
  nonce: string;
  upbAppUrl?: string;
  snapshot?: PennysiaPrivateRegistryPayload;
}

export { escapeHtml };

export function buildShowcaseCsp(nonce: string): string {
  return buildStrictCsp(nonce);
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
  { id: "defi", label: "DeFi" },
  { id: "memes", label: "Memes" },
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
  sp: readonly number[] | null; // compact real 24h sparkline points (null if unavailable)
}

function toCompactClientToken(token: RegistryToken): CompactClientToken {
  const spark24 = sliceSparkline24h(token.market.sparkline7d);
  return {
    m: token.mint,
    s: token.symbol,
    n: token.name,
    st: token.status,
    l: token.lists,
    lg: token.logoUrl && isSafeHttpsUrl(token.logoUrl) ? token.logoUrl : null,
    a: token.advisory,
    pr: token.market.priceUsd,
    c24: token.market.change24hPct,
    mc: token.market.marketCapUsd,
    lq: token.market.liquidityUsd,
    v24: token.market.volume24hUsd,
    sp: spark24,
  };
}

function buildLogoMarkup(
  token: RegistryToken,
  size: "sm" | "md" = "sm",
): string {
  const monogram = escapeHtml(token.symbol.slice(0, 2).toUpperCase());
  const px = size === "md" ? 40 : 28;
  const cls = size === "md" ? "tok-avatar tok-avatar-md" : "tok-avatar";
  if (token.logoUrl && isSafeHttpsUrl(token.logoUrl)) {
    const safeSrc = escapeHtml(token.logoUrl);
    const safeAlt = escapeHtml(`${token.symbol} icon`);
    return `<span class="${cls}" data-avatar><img class="tok-img" src="${safeSrc}" alt="${safeAlt}" width="${px}" height="${px}" loading="lazy" decoding="async" referrerpolicy="no-referrer" /><span class="tok-mono" hidden>${monogram}</span></span>`;
  }
  return `<span class="${cls}"><span class="tok-mono">${monogram}</span></span>`;
}

const FLAME_ICON_SVG = `<svg class="tc-ico" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.5 2.2c.7 3.4 3.4 5.5 5 7.7 1.2 1.7 2 3.6 2 5.5a7.5 7.5 0 0 1-15 0c0-2.6 1.2-4.8 2.8-6.4.1 1.9.8 3.2 2.1 3.8-.5-3.9.9-7.5 3.1-10.6Z"/></svg>`;
const HOLDERS_ICON_SVG = `<svg class="tc-ico" width="14" height="13" viewBox="0 0 26 24" aria-hidden="true"><circle cx="17.5" cy="8" r="3.4" fill="currentColor" opacity="0.6"/><path d="M11.6 20.5a6 6 0 0 1 12 0z" fill="currentColor" opacity="0.6"/><circle cx="9.5" cy="7.5" r="4" fill="currentColor"/><path d="M2 21a7.5 7.5 0 0 1 15 0z" fill="currentColor"/></svg>`;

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

  // 3. Biggest Gainer (24H): highest positive verified change24hPct (preferring liquid tokens >= $500K vol with real sparkline)
  const sparkLiquidGainers = pool.filter(
    (t) =>
      t.mint !== featured?.mint &&
      t.mint !== highestVolume?.mint &&
      t.market.change24hPct !== null &&
      t.market.change24hPct > 0.05 &&
      (t.market.volume24hUsd ?? 0) >= 500_000 &&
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

  // 4. Biggest Loser (24H): sharpest negative verified change24hPct (preferring liquid tokens >= $500K vol with real sparkline)
  const sparkLiquidLosers = pool.filter(
    (t) =>
      t.mint !== featured?.mint &&
      t.mint !== highestVolume?.mint &&
      t.mint !== biggestGainer?.mint &&
      t.market.change24hPct !== null &&
      t.market.change24hPct < -0.05 &&
      (t.market.volume24hUsd ?? 0) >= 500_000 &&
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

/**
 * Renders a hero highlight card using the exact Pennysia main-app `TokenCard`
 * anatomy: 40px logo + verified badge + ticker, bold price + 24h change arrow,
 * edge-to-edge 88px LED DotSpark, and bottom MCap | 24h Vol | Holders bar.
 */
function buildHighlightCardHtml(options: {
  label: string;
  token: RegistryToken | null;
  gradId: string;
}): string {
  const { label, token, gradId } = options;
  if (!token) {
    return `<div class="hl-shell">
      <div class="hl-header">${escapeHtml(label)}</div>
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
  const mcapText = escapeHtml(formatCompactUsd(token.market.marketCapUsd));
  const volText = escapeHtml(formatCompactUsd(token.market.volume24hUsd));
  const holdersText = escapeHtml(formatCompactNumber(token.market.holders));
  const verifiedMark =
    token.status === "verified"
      ? `<span class="tc-verified" title="Verified token">${VERIFIED_CHECK_SVG}</span>`
      : "";

  const spark24 = sliceSparkline24h(token.market.sparkline7d);
  const sparkPoints =
    spark24 && spark24.length >= 2
      ? spark24
      : (token.market.sparkline7d ?? null);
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
          width: 280,
          height: 88,
          tone: sparkTone,
          className: "tc-spark",
          variant: "card",
          gradId,
        })
      : `<div class="tc-spark-empty"><span class="dot-empty-track"><span class="dot-empty-pill">Chart unavailable</span></span></div>`;

  return `<div class="hl-shell">
    <div class="hl-header">${escapeHtml(label)}</div>
    <a class="tc-card" href="${href}">
      <span class="tc-head">
        ${buildLogoMarkup(token, "md")}
        <span class="tc-id">
          <span class="tc-name-row">
            <span class="tc-name">${safeName}</span>
            ${verifiedMark}
          </span>
          <span class="tc-sym">${safeSymbol}</span>
        </span>
      </span>
      <span class="tc-price-row">
        <span class="tc-price tnum">${priceText}</span>
        <span class="tc-change tnum tone-${change24.tone}">${escapeHtml(change24.text)}</span>
      </span>
      <span class="tc-spark-slot">${sparkMarkup}</span>
      <span class="tc-foot">
        <span class="tc-meta tnum">
          <span class="tc-stat" title="Market cap">
            <span class="tc-mcap-label">MCap</span>
            <span>${mcapText}</span>
          </span>
          <span class="tc-sep" aria-hidden="true"></span>
          <span class="tc-stat" title="24h volume">
            ${FLAME_ICON_SVG}
            <span>${volText}</span>
          </span>
          <span class="tc-sep" aria-hidden="true"></span>
          <span class="tc-stat" title="Holders">
            ${HOLDERS_ICON_SVG}
            <span>${holdersText}</span>
          </span>
        </span>
      </span>
    </a>
  </div>`;
}

function buildTokenRow(token: RegistryToken, rowIdx: number): string {
  const safeSymbol = escapeHtml(token.symbol);
  const safeName = escapeHtml(token.name);
  const detailHref = `/token/${encodeURIComponent(token.mint)}`;

  const verifiedMark =
    token.status === "verified"
      ? `<span class="v-mark" title="Verified token">${VERIFIED_CHECK_SVG}</span>`
      : "";

  const flaggedMark =
    token.advisory === "flagged"
      ? `<span class="flag-pill" title="Operator advisory flagged">Caution</span>`
      : "";

  const priceText = escapeHtml(formatPriceUsd(token.market.priceUsd));
  const change24 = formatChangePct(token.market.change24hPct);
  const volText = escapeHtml(formatCompactUsd(token.market.volume24hUsd));

  const sparkPoints = sliceSparkline24h(token.market.sparkline7d);
  const sparkHtml = renderMiniSparklineSvg(sparkPoints, {
    width: 108,
    height: 34,
    tone: change24.tone,
    className: "row-spark-svg",
    variant: "mini",
    gradId: `row-sp-${rowIdx}`,
  });

  let liqMcapHtml: string;
  if (token.market.liquidityUsd !== null) {
    liqMcapHtml = `<span class="tnum">${escapeHtml(formatCompactUsd(token.market.liquidityUsd))}</span>`;
  } else if (token.market.marketCapUsd !== null) {
    liqMcapHtml = `<span class="tnum">${escapeHtml(formatCompactUsd(token.market.marketCapUsd))}</span><span class="mcap-tag">MCap</span>`;
  } else {
    liqMcapHtml = `<span class="tnum tone-flat">&mdash;</span>`;
  }

  return `<tr class="dir-row" data-href="${detailHref}">
  <td class="col-name">
    <a class="row-token-link" href="${detailHref}">
      ${buildLogoMarkup(token)}
      <span class="row-token-text">
        <span class="row-name">${safeName}</span>
        <span class="row-sym">$${safeSymbol}</span>
        ${verifiedMark}
        ${flaggedMark}
      </span>
    </a>
  </td>
  <td class="col-num col-price tnum">${priceText}</td>
  <td class="col-num col-change tnum tone-${change24.tone}">${escapeHtml(change24.text)}</td>
  <td class="col-spark">${sparkHtml}</td>
  <td class="col-num col-vol tnum">${volText}</td>
  <td class="col-num col-liqmcap">${liqMcapHtml}</td>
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

  // Compute live, 100% observed registry stats for the hero strip (never synthesized)
  let verifiedCount = 0;
  let flaggedCount = 0;
  let splCount = 0;
  let token2022Count = 0;
  let pricedCount = 0;
  let liquidCount = 0;
  let totalLiquidityUsd = 0;
  const activeListIds = new Set<string>();

  for (const token of tokens) {
    if (token.status === "verified") {
      verifiedCount += 1;
      if (token.program === "token-2022") token2022Count += 1;
      else splCount += 1;
    }
    if (token.advisory === "flagged") flaggedCount += 1;
    if (token.market.priceUsd !== null) pricedCount += 1;
    if (token.market.liquidityUsd !== null && token.market.liquidityUsd > 0) {
      liquidCount += 1;
      totalLiquidityUsd += token.market.liquidityUsd;
    }
    for (const listId of token.lists) activeListIds.add(listId);
  }

  const verifiedSub = `${splCount.toLocaleString("en-US")} SPL · ${token2022Count.toLocaleString("en-US")} Token-2022`;
  const liquidityValue =
    liquidCount > 0 ? formatCompactUsd(totalLiquidityUsd) : "—";
  const liquiditySub =
    liquidCount > 0
      ? `Across ${liquidCount.toLocaleString("en-US")} liquid Solana assets`
      : "Live on-chain DEX pool depth";
  const pricedValue =
    pricedCount > 0 ? pricedCount.toLocaleString("en-US") : "—";
  const pricedSub =
    flaggedCount > 0
      ? `${activeListIds.size} curated lists · ${flaggedCount} caution`
      : `${activeListIds.size} curated lists · 0 flagged`;

  const { featured, highestVolume, biggestGainer, biggestLoser } =
    pickHighlightCards(tokens);

  const highlightsHtml = [
    buildHighlightCardHtml({
      label: "Featured Asset",
      token: featured,
      gradId: "hl-grad-featured",
    }),
    buildHighlightCardHtml({
      label: "Highest Volume (24H)",
      token: highestVolume,
      gradId: "hl-grad-volume",
    }),
    buildHighlightCardHtml({
      label: "Biggest Gainer (24H)",
      token: biggestGainer,
      gradId: "hl-grad-gainer",
    }),
    buildHighlightCardHtml({
      label: "Biggest Loser (24H)",
      token: biggestLoser,
      gradId: "hl-grad-loser",
    }),
  ].join("\n        ");

  const tabsHtml = DIRECTORY_TABS.map(
    (tab, idx) =>
      `<button type="button" class="${idx === 0 ? "cat-tab is-active" : "cat-tab"}" data-tab="${escapeHtml(tab.id)}" aria-pressed="${idx === 0 ? "true" : "false"}">${escapeHtml(tab.label)}</button>`,
  ).join("\n          ");

  const initialTokens = tokens.slice(0, PAGE_SIZE);
  const rowsHtml = initialTokens
    .map((token, idx) => buildTokenRow(token, idx))
    .join("\n");
  const remainingInitial = Math.max(0, tokens.length - initialTokens.length);
  const nextBatch = Math.min(PAGE_SIZE, remainingInitial);

  const countCaption = `${tokens.length.toLocaleString("en-US")} ${tokens.length === 1 ? "token" : "tokens"} · ${sourceCount} ${sourceCount === 1 ? "source" : "sources"}`;

  const clientDataPayload = safeJsonForScript({
    pageSize: PAGE_SIZE,
    sourceCount,
    tokens: tokens.map(toCompactClientToken),
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Pennysia Tokens — Curated Solana Token Directory</title>
  ${PENNYSIA_BRAND_HEAD_LINKS}
  <meta name="description" content="Curated Solana mainnet token directory aggregating Pennysia Curated, Solana Foundation tokens.xyz, Jupiter Verified, and live CoinGecko market intelligence." />
  <meta name="color-scheme" content="light" />
  <style nonce="${safeNonce}">
${SHARED_THEME_CSS}
    /* Registry Stats Hero Strip */
    .hero-stats {
      margin: 26px 0 18px;
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 24px;
    }

    .hero-stat {
      padding: 8px 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }

    .hero-stat-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 500;
      color: var(--text-low);
      letter-spacing: -0.005em;
    }

    .hero-stat-dot {
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      background: var(--chart-up);
      flex: 0 0 auto;
    }

    .hero-stat-val {
      font-size: 28px;
      font-weight: 600;
      letter-spacing: -0.03em;
      line-height: 1.15;
      color: var(--text-extra-high);
    }

    .hero-stat-sub {
      font-size: 12px;
      color: var(--text-low);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* 4 Pennysia TokenCard Hero Highlights */
    .highlights {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
      margin: 14px 0 34px;
    }

    .hl-shell {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
    }

    .hl-header {
      padding: 0 2px;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--text-low);
      letter-spacing: -0.01em;
    }

    /* Main-web-app TokenCard anatomy (TokenCard.module.css) */
    .tc-card {
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      min-width: 0;
      border: 1px solid var(--border-light);
      border-radius: 12px;
      background: var(--card);
      color: var(--text-extra-high);
      text-decoration: none;
      overflow: hidden;
      container-type: inline-size;
      container-name: tcard;
      transition: border-color 180ms ease, box-shadow 180ms ease;
    }

    .tc-card:hover {
      border-color: var(--border-medium);
      box-shadow: 0 1px 2px rgba(18, 18, 18, 0.04), 0 8px 28px rgba(18, 18, 18, 0.06);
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
      color: var(--text-extra-high);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .tc-verified {
      flex: none;
      display: inline-flex;
      align-items: center;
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
      padding-top: 18px;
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

    .tc-foot {
      display: block;
      padding: 11px 15px 13px;
    }

    .tc-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      min-width: 0;
      color: var(--text-low);
      font-size: 12.5px;
      white-space: nowrap;
    }

    .tc-stat {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
    }

    .tc-mcap-label {
      color: var(--text-extra-low);
      font-weight: 500;
    }

    .tc-ico {
      flex: none;
      display: block;
      color: var(--text-extra-low);
    }

    .tc-sep {
      flex: none;
      width: 1px;
      height: 11px;
      background: var(--border-medium);
    }

    @container tcard (max-width: 245px) {
      .tc-meta {
        gap: 4px;
        font-size: 11.5px;
        letter-spacing: -0.01em;
      }
    }

    /* Category Bar */
    .filter-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }

    .cat-tabs {
      display: flex;
      align-items: center;
      gap: 4px;
      overflow-x: auto;
      scrollbar-width: none;
      padding: 2px 0;
    }

    .cat-tabs::-webkit-scrollbar { display: none; }

    .cat-tab {
      flex: 0 0 auto;
      height: 34px;
      padding: 0 13px;
      border: none;
      border-radius: 9999px;
      background: transparent;
      color: var(--text-low);
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .cat-tab:hover {
      background: var(--surface);
      color: var(--text-extra-high);
    }

    .cat-tab.is-active {
      background: var(--surface);
      color: var(--text-extra-high);
      font-weight: 600;
    }

    .filter-right {
      display: flex;
      align-items: center;
      gap: 12px;
      flex: 0 0 auto;
    }

    .verified-toggle {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 30px;
      padding: 0 11px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: #ffffff;
      color: var(--text-medium);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }

    .verified-toggle:hover {
      border-color: var(--border-medium);
      color: var(--text-extra-high);
    }

    .verified-toggle.is-active {
      background: var(--pos-bg);
      border-color: var(--pos-badge);
      color: var(--pos);
    }

    .verified-dot {
      width: 7px;
      height: 7px;
      border-radius: 9999px;
      background: var(--text-extra-low);
      transition: background-color 120ms ease;
    }

    .verified-toggle.is-active .verified-dot {
      background: var(--pos);
    }

    .count-caption {
      font-size: 12.5px;
      color: var(--text-low);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    /* Airy 64px-Row Directory Table */
    .table-card {
      border: 1px solid var(--border-light);
      border-radius: 14px;
      background: var(--card);
    }

    .table-scroll {
      width: 100%;
      overflow-x: clip;
    }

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
      font-size: 12px;
      font-weight: 500;
      color: var(--muted-head);
      padding: 13px 18px;
      border-bottom: 1px solid var(--border-light);
      background: rgba(255, 255, 255, 0.96);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      white-space: nowrap;
    }

    thead th:first-child { border-top-left-radius: 14px; }
    thead th:last-child { border-top-right-radius: 14px; }

    thead th.col-num,
    td.col-num {
      text-align: right;
      white-space: nowrap;
    }

    thead th.col-spark,
    td.col-spark {
      text-align: center;
      width: 138px;
    }

    .sort-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 0;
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

    .sort-caret {
      font-size: 10px;
      opacity: 0.45;
    }

    .sort-btn.is-sorted .sort-caret { opacity: 1; }

    tbody tr.dir-row {
      height: 64px;
      cursor: pointer;
      transition: background-color 100ms ease;
    }

    tbody tr.dir-row td {
      border-bottom: 1px solid var(--border-light);
    }

    tbody tr.dir-row:last-child td { border-bottom: none; }
    tbody tr.dir-row:hover td { background: #fafafc; }

    td {
      padding: 0 18px;
      vertical-align: middle;
    }

    .row-token-link {
      display: inline-flex;
      align-items: center;
      gap: 12px;
      text-decoration: none;
      color: var(--text-extra-high);
      max-width: 100%;
    }

    .row-token-text {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      flex-wrap: wrap;
    }

    .row-name {
      font-size: 15px;
      font-weight: 500;
      color: var(--text-extra-high);
      letter-spacing: -0.01em;
    }

    .row-sym {
      font-size: 14px;
      font-weight: 400;
      color: var(--text-low);
    }

    .v-mark {
      display: inline-flex;
      align-items: center;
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
    }

    .col-price {
      font-size: 14.5px;
      font-weight: 500;
      color: var(--price-ink);
    }

    .col-change {
      font-size: 13.5px;
      font-weight: 500;
    }

    .col-vol,
    .col-liqmcap {
      font-size: 14px;
      color: var(--text-high);
    }

    .mcap-tag {
      display: inline-block;
      margin-left: 5px;
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--surface);
      color: var(--text-low);
      font-size: 10.5px;
      font-weight: 500;
      vertical-align: middle;
    }

    .row-spark-svg {
      display: inline-block;
      vertical-align: middle;
      overflow: visible;
    }

    .empty-state {
      padding: 48px 20px;
      text-align: center;
      color: var(--text-low);
      font-size: 14px;
    }

    .pager {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
      border-top: 1px solid var(--border-light);
      background: #ffffff;
    }

    .show-more-btn {
      height: 38px;
      padding: 0 20px;
      border-radius: 9999px;
      border: 1px solid var(--border-medium);
      background: #ffffff;
      color: var(--text-extra-high);
      font-family: inherit;
      font-size: 13.5px;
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
    }

    @media (max-width: 900px) {
      .hero-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 24px; }
      .col-spark { display: none; }
    }

    @media (max-width: 680px) {
      .highlights { grid-template-columns: 1fr; }
      .col-liqmcap { display: none; }
      thead th, td { padding: 0 12px; }
      thead th { padding-top: 12px; padding-bottom: 12px; }
      .hero-stats { margin: 18px 0 14px; gap: 14px 18px; }
      .hero-stat { padding: 4px 0; }
      .hero-stat-val { font-size: 22px; }
    }
  </style>
</head>
<body>
  ${renderStickyHeaderHtml(tradeBaseUrl)}

  <div class="page-shell">
    <section class="hero-stats" aria-label="Registry overview statistics">
      <div class="hero-stat">
        <div class="hero-stat-label">
          <span class="hero-stat-dot" aria-hidden="true"></span>
          <span>Verified Tokens</span>
        </div>
        <div class="hero-stat-val tnum">${escapeHtml(verifiedCount.toLocaleString("en-US"))}</div>
        <div class="hero-stat-sub">${escapeHtml(verifiedSub)}</div>
      </div>
      <div class="hero-stat">
        <div class="hero-stat-label">Tracked Liquidity</div>
        <div class="hero-stat-val tnum">${escapeHtml(liquidityValue)}</div>
        <div class="hero-stat-sub">${escapeHtml(liquiditySub)}</div>
      </div>
      <div class="hero-stat">
        <div class="hero-stat-label">Live Priced Assets</div>
        <div class="hero-stat-val tnum">${escapeHtml(pricedValue)}</div>
        <div class="hero-stat-sub">${escapeHtml(pricedSub)}</div>
      </div>
      <div class="hero-stat">
        <div class="hero-stat-label">Trusted Sources</div>
        <div class="hero-stat-val tnum">${escapeHtml(String(sourceCount))}</div>
        <div class="hero-stat-sub" title="${escapeHtml(sourceSummary)}">${escapeHtml(sourceSummary)}</div>
      </div>
    </section>

    <section class="highlights" aria-label="Market highlights">
      ${highlightsHtml}
    </section>

    <section class="filter-bar" aria-label="Token categories and filters">
      <div class="cat-tabs" role="group" aria-label="Token categories">
        ${tabsHtml}
      </div>
      <div class="filter-right">
        <button type="button" class="verified-toggle" id="verified-toggle" aria-pressed="false">
          <span class="verified-dot" aria-hidden="true"></span>
          <span>Verified only</span>
        </button>
        <div class="count-caption" id="count-caption">${escapeHtml(countCaption)}</div>
      </div>
    </section>

    <main class="table-card">
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>
                <button type="button" class="sort-btn" data-sort="name">Token Name <span class="sort-caret" aria-hidden="true"></span></button>
              </th>
              <th class="col-num">
                <button type="button" class="sort-btn" data-sort="price">Price <span class="sort-caret" aria-hidden="true"></span></button>
              </th>
              <th class="col-num">
                <button type="button" class="sort-btn" data-sort="change24h">1D <span class="sort-caret" aria-hidden="true"></span></button>
              </th>
              <th class="col-spark">Last 24h</th>
              <th class="col-num">
                <button type="button" class="sort-btn" data-sort="vol24h">24h Volume <span class="sort-caret" aria-hidden="true"></span></button>
              </th>
              <th class="col-num col-liqmcap">
                <button type="button" class="sort-btn" data-sort="liqmcap">Liquidity / MCap <span class="sort-caret" aria-hidden="true"></span></button>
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

      const tbody = document.getElementById("token-tbody");
      const searchInput = document.getElementById("token-search");
      const tabs = Array.from(document.querySelectorAll("[data-tab]"));
      const sortBtns = Array.from(document.querySelectorAll("[data-sort]"));
      const verifiedToggle = document.getElementById("verified-toggle");
      const countCaption = document.getElementById("count-caption");
      const emptyState = document.getElementById("empty-state");
      const pager = document.getElementById("pager");
      const showMoreBtn = document.getElementById("show-more-btn");

      const CRYPTO_LISTS = new Set(["majors", "defi", "lsts", "memes", "ai", "depin"]);
      const SVG_NS = "http://www.w3.org/2000/svg";

      let activeTab = "all";
      let verifiedOnly = false;
      let sortKey = "default";
      let sortDir = "desc";
      let visibleLimit = pageSize;
      let filteredTokens = allTokens.slice();

      function fmtPrice(v) {
        if (typeof v !== "number" || !Number.isFinite(v)) return "\u2014";
        if (v === 0) return "$0.00";
        const a = Math.abs(v);
        if (a >= 10) return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        if (a >= 1) return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
        if (a >= 0.01) return "$" + v.toFixed(4);
        if (a >= 0.0001) return "$" + v.toFixed(6);
        return "$" + v.toPrecision(3);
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

      function createVerifiedSvg() {
        const svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("class", "verified-icon");
        svg.setAttribute("viewBox", "0 0 16 16");
        svg.setAttribute("width", "14");
        svg.setAttribute("height", "14");
        svg.setAttribute("fill", "none");
        svg.setAttribute("aria-hidden", "true");
        const c = document.createElementNS(SVG_NS, "circle");
        c.setAttribute("cx", "8");
        c.setAttribute("cy", "8");
        c.setAttribute("r", "7");
        c.setAttribute("fill", "#d9fae3");
        const p = document.createElementNS(SVG_NS, "path");
        p.setAttribute("d", "M5.1 8.2L7.1 10.2L11 6.1");
        p.setAttribute("stroke", "#00884c");
        p.setAttribute("stroke-width", "1.6");
        p.setAttribute("stroke-linecap", "round");
        p.setAttribute("stroke-linejoin", "round");
        svg.appendChild(c);
        svg.appendChild(p);
        return svg;
      }

      function createSparklineNode(points, tone) {
        if (!Array.isArray(points) || points.length < 2) {
          return el("span", "spark-empty", "\u2014");
        }
        // Pennysia signature LED DotSpark (8 depth levels + glowing terminal dot)
        const cols = 24;
        const rows = 9;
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
          const x = Math.round((((c + 0.5) / cols) * 300) * 10) / 10;
          const lineY = 12 + (1 - (at(c / (cols - 1)) - lo) / span) * 64;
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
        const color = tone === "neg" ? "var(--chart-down)" : tone === "pos" ? "var(--chart-up)" : "var(--chart-axis)";
        const svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("class", "row-spark-svg");
        svg.setAttribute("viewBox", "0 0 300 100");
        svg.setAttribute("width", "108");
        svg.setAttribute("height", "34");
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

      function buildRowNode(t) {
        const detailHref = "/token/" + encodeURIComponent(t.m);
        const tr = el("tr", "dir-row");
        tr.setAttribute("data-href", detailHref);

        const tdName = el("td", "col-name");
        const link = el("a", "row-token-link");
        link.href = detailHref;

        const avatar = el("span", "tok-avatar");
        const mono = el("span", "tok-mono", t.s.slice(0, 2).toUpperCase());
        if (t.lg) {
          const img = el("img", "tok-img");
          img.src = t.lg;
          img.alt = t.s + " icon";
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
        link.appendChild(avatar);

        const textWrap = el("span", "row-token-text");
        textWrap.appendChild(el("span", "row-name", t.n));
        textWrap.appendChild(el("span", "row-sym", "$" + t.s));
        if (t.st === "verified") {
          const v = el("span", "v-mark");
          v.title = "Verified token";
          v.appendChild(createVerifiedSvg());
          textWrap.appendChild(v);
        }
        if (t.a === "flagged") {
          const fl = el("span", "flag-pill", "Caution");
          fl.title = "Operator advisory flagged";
          textWrap.appendChild(fl);
        }
        link.appendChild(textWrap);
        tdName.appendChild(link);
        tr.appendChild(tdName);

        tr.appendChild(el("td", "col-num col-price tnum", fmtPrice(t.pr)));
        const ch = fmtPct(t.c24);
        tr.appendChild(el("td", "col-num col-change tnum tone-" + ch.tone, ch.text));

        const tdSpark = el("td", "col-spark");
        tdSpark.appendChild(createSparklineNode(t.sp, ch.tone));
        tr.appendChild(tdSpark);

        tr.appendChild(el("td", "col-num col-vol tnum", fmtCompactUsd(t.v24)));

        const tdLiq = el("td", "col-num col-liqmcap");
        if (typeof t.lq === "number" && Number.isFinite(t.lq)) {
          tdLiq.appendChild(el("span", "tnum", fmtCompactUsd(t.lq)));
        } else if (typeof t.mc === "number" && Number.isFinite(t.mc)) {
          tdLiq.appendChild(el("span", "tnum", fmtCompactUsd(t.mc)));
          tdLiq.appendChild(el("span", "mcap-tag", "MCap"));
        } else {
          tdLiq.appendChild(el("span", "tnum tone-flat", "\u2014"));
        }
        tr.appendChild(tdLiq);

        return tr;
      }

      function matchesTab(t, tab) {
        if (tab === "all") return true;
        if (tab === "crypto") return t.l.some((id) => CRYPTO_LISTS.has(id));
        if (tab === "currencies") return t.l.includes("stablecoins");
        if (tab === "ai-depin") return t.l.includes("ai") || t.l.includes("depin");
        if (tab === "trending") return typeof t.v24 === "number" || typeof t.c24 === "number";
        return t.l.includes(tab);
      }

      function renderRows() {
        if (!tbody) return;
        const slice = filteredTokens.slice(0, visibleLimit);
        const frag = document.createDocumentFragment();
        for (const token of slice) {
          frag.appendChild(buildRowNode(token));
        }
        tbody.replaceChildren(frag);

        if (countCaption) {
          const total = filteredTokens.length;
          countCaption.textContent =
            total.toLocaleString("en-US") +
            (total === 1 ? " token" : " tokens") +
            " \u00b7 " +
            sourceCount +
            (sourceCount === 1 ? " source" : " sources");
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
      }

      function syncSortIndicators() {
        for (const btn of sortBtns) {
          const key = btn.getAttribute("data-sort");
          const active = key === sortKey;
          btn.classList.toggle("is-sorted", active);
          const caret = btn.querySelector(".sort-caret");
          if (caret) {
            caret.textContent = active ? (sortDir === "asc" ? "\u25b2" : "\u25bc") : "";
          }
        }
      }

      function recompute(resetPage) {
        if (resetPage) visibleLimit = pageSize;
        const q = (searchInput && searchInput.value ? searchInput.value : "").trim().toLowerCase();

        filteredTokens = allTokens.filter((t) => {
          if (verifiedOnly && t.st !== "verified") return false;
          if (!matchesTab(t, activeTab)) return false;
          if (q.length > 0) {
            return (
              t.s.toLowerCase().includes(q) ||
              t.n.toLowerCase().includes(q) ||
              t.m.toLowerCase().includes(q)
            );
          }
          return true;
        });

        if (sortKey === "name") {
          filteredTokens.sort((a, b) => {
            const diff = a.n.localeCompare(b.n, "en", { sensitivity: "base" });
            return sortDir === "asc" ? diff : -diff;
          });
        } else if (sortKey === "price") {
          filteredTokens.sort((a, b) => cmpNum(a.pr, b.pr, sortDir));
        } else if (sortKey === "change24h") {
          filteredTokens.sort((a, b) => cmpNum(a.c24, b.c24, sortDir));
        } else if (sortKey === "vol24h") {
          filteredTokens.sort((a, b) => cmpNum(a.v24, b.v24, sortDir));
        } else if (sortKey === "liqmcap") {
          filteredTokens.sort((a, b) => {
            const av = typeof a.lq === "number" ? a.lq : a.mc;
            const bv = typeof b.lq === "number" ? b.lq : b.mc;
            return cmpNum(av, bv, sortDir);
          });
        } else if (activeTab === "trending") {
          filteredTokens.sort((a, b) => cmpNum(a.v24, b.v24, "desc") || cmpNum(a.c24, b.c24, "desc"));
        }

        syncSortIndicators();
        renderRows();
      }

      for (const tab of tabs) {
        tab.addEventListener("click", () => {
          activeTab = tab.getAttribute("data-tab") || "all";
          for (const t of tabs) {
            const isAct = t === tab;
            t.classList.toggle("is-active", isAct);
            t.setAttribute("aria-pressed", isAct ? "true" : "false");
          }
          recompute(true);
        });
      }

      if (verifiedToggle) {
        verifiedToggle.addEventListener("click", () => {
          verifiedOnly = !verifiedOnly;
          verifiedToggle.classList.toggle("is-active", verifiedOnly);
          verifiedToggle.setAttribute("aria-pressed", verifiedOnly ? "true" : "false");
          recompute(true);
        });
      }

      for (const btn of sortBtns) {
        btn.addEventListener("click", () => {
          const key = btn.getAttribute("data-sort") || "default";
          if (sortKey === key) {
            sortDir = sortDir === "desc" ? "asc" : "desc";
          } else {
            sortKey = key;
            sortDir = key === "name" ? "asc" : "desc";
          }
          recompute(true);
        });
      }

      if (searchInput) {
        searchInput.addEventListener("input", () => recompute(true));
      }

      if (showMoreBtn) {
        showMoreBtn.addEventListener("click", () => {
          visibleLimit += pageSize;
          renderRows();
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
        img.addEventListener("error", () => {
          img.hidden = true;
          const fallback = img.nextElementSibling;
          if (fallback) fallback.hidden = false;
        });
      }

${COMMAND_PALETTE_CLIENT_JS}
      initCommandPalette(allTokens);
    })();
  </script>
</body>
</html>`;
}
