import {
  CURATED_LIST_SPECS,
  isSafeHttpsUrl,
  type PennysiaPrivateRegistryPayload,
  type RegistryToken,
  resolveUpbAppUrl,
} from "./types.js";
import {
  buildStrictCsp,
  escapeHtml,
  formatChangePct,
  formatCompactUsd,
  formatListLabel,
  formatPriceUsd,
  formatSourceLabel,
  formatUpdatedDate,
  safeJsonForScript,
  SHARED_THEME_CSS,
  shortenMint,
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

interface CompactClientToken {
  m: string; // mint
  s: string; // symbol
  n: string; // name
  d: number | null; // decimals
  p: string; // program
  st: string; // status
  l: string[]; // lists
  sr: string[]; // sources
  lg: string | null; // logoUrl
  a: string; // advisory
  pr: number | null; // priceUsd
  c24: number | null; // change24hPct
  mc: number | null; // marketCapUsd
  v24: number | null; // volume24hUsd
  rk: number | null; // marketCapRank
}

function toCompactClientToken(token: RegistryToken): CompactClientToken {
  return {
    m: token.mint,
    s: token.symbol,
    n: token.name,
    d: token.decimals,
    p: token.program,
    st: token.status,
    l: token.lists,
    sr: token.sources,
    lg: token.logoUrl && isSafeHttpsUrl(token.logoUrl) ? token.logoUrl : null,
    a: token.advisory,
    pr: token.market.priceUsd,
    c24: token.market.change24hPct,
    mc: token.market.marketCapUsd,
    v24: token.market.volume24hUsd,
    rk: token.market.marketCapRank,
  };
}

function buildLogoMarkup(token: RegistryToken): string {
  const monogram = escapeHtml(token.symbol.slice(0, 2).toUpperCase());
  if (token.logoUrl && isSafeHttpsUrl(token.logoUrl)) {
    const safeSrc = escapeHtml(token.logoUrl);
    const safeAlt = escapeHtml(`${token.symbol} icon`);
    return `<span class="token-avatar" data-avatar><img class="token-logo" src="${safeSrc}" alt="${safeAlt}" width="32" height="32" loading="lazy" decoding="async" referrerpolicy="no-referrer" /><span class="token-monogram" hidden>${monogram}</span></span>`;
  }
  return `<span class="token-avatar"><span class="token-monogram">${monogram}</span></span>`;
}

function buildTokenRow(token: RegistryToken, tradeBaseUrl: string): string {
  const safeSymbol = escapeHtml(token.symbol);
  const safeName = escapeHtml(token.name);
  const safeMint = escapeHtml(token.mint);
  const shortMint = escapeHtml(shortenMint(token.mint));
  const detailHref = `/token/${encodeURIComponent(token.mint)}`;
  const tradeHref = escapeHtml(
    `${tradeBaseUrl}/t/${encodeURIComponent(token.symbol)}`,
  );

  const statusBadge =
    token.status === "verified"
      ? `<span class="badge badge-verified" title="Verified token"><svg class="icon-check" viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path fill="currentColor" d="M6.5 11.4 3.2 8.1l1.1-1.1 2.2 2.2 5.2-5.2 1.1 1.1-6.3 6.3Z"/></svg>Verified</span>`
      : `<span class="badge badge-listed">Listed</span>`;

  const programBadge =
    token.program === "token-2022"
      ? `<span class="pill pill-program" title="SPL Token-2022 Program">Token-2022</span>`
      : "";

  const advisoryBadge =
    token.advisory === "flagged"
      ? `<span class="badge badge-warn" title="Operator advisory flagged">Flagged</span>`
      : "";

  const priceText = escapeHtml(formatPriceUsd(token.market.priceUsd));
  const change24 = formatChangePct(token.market.change24hPct);
  const mcapText = escapeHtml(formatCompactUsd(token.market.marketCapUsd));
  const volText = escapeHtml(formatCompactUsd(token.market.volume24hUsd));
  const decText = token.decimals !== null ? `${token.decimals} dec` : "—";

  const listPills =
    token.lists.length > 0
      ? token.lists
          .map(
            (listId) =>
              `<span class="pill pill-list">${escapeHtml(formatListLabel(listId))}</span>`,
          )
          .join("")
      : `<span class="muted-dash">&mdash;</span>`;

  const sourcePills = token.sources
    .map(
      (source) =>
        `<span class="pill pill-source">${escapeHtml(formatSourceLabel(source))}</span>`,
    )
    .join("");

  return `<tr class="token-row">
  <td class="col-asset">
    <div class="asset-cell">
      <a class="asset-link-avatar" href="${detailHref}" tabindex="-1" aria-hidden="true">${buildLogoMarkup(token)}</a>
      <div class="asset-meta">
        <div class="asset-top">
          <a class="asset-link" href="${detailHref}"><span class="asset-symbol">${safeSymbol}</span></a>
          ${statusBadge}
          ${programBadge}
          ${advisoryBadge}
        </div>
        <a class="asset-name-link" href="${detailHref}">${safeName}</a>
      </div>
    </div>
  </td>
  <td class="col-num">${priceText}</td>
  <td class="col-num tone-${change24.tone}">${escapeHtml(change24.text)}</td>
  <td class="col-num">${mcapText}</td>
  <td class="col-num col-vol">${volText}</td>
  <td class="col-lists"><div class="pill-group">${listPills}</div></td>
  <td class="col-sources"><div class="pill-group">${sourcePills}</div></td>
  <td class="col-mint">
    <button type="button" class="mint-copy" data-copy-mint="${safeMint}" title="Copy mint address: ${safeMint}" aria-label="Copy ${safeSymbol} mint address">
      <code class="mint-code">${shortMint}</code>
      <span class="copy-label">Copy</span>
    </button>
    <div class="mint-decimals">${decText}</div>
  </td>
  <td class="col-action">
    <a class="trade-link" href="${tradeHref}" target="_blank" rel="noopener noreferrer">Trade <span aria-hidden="true">&rarr;</span></a>
  </td>
</tr>`;
}

export function renderShowcaseHtml(input: ShowcaseRenderInput): string {
  const tokens = input.tokens;
  const updatedAt = input.updatedAt;
  const nonce = input.nonce;
  const tradeBaseUrl = resolveUpbAppUrl(input.upbAppUrl);
  const safeTradeBaseUrl = escapeHtml(tradeBaseUrl);
  const safeNonce = escapeHtml(nonce);

  const listCounts = new Map<string, number>();
  for (const spec of CURATED_LIST_SPECS) {
    listCounts.set(spec.id, 0);
  }

  let verifiedCount = 0;
  const activeSourceSet = new Set<string>(input.sourcesActive ?? []);

  for (const token of tokens) {
    if (token.status === "verified") verifiedCount += 1;
    for (const listId of token.lists) {
      listCounts.set(listId, (listCounts.get(listId) ?? 0) + 1);
    }
    if (!input.sourcesActive) {
      for (const src of token.sources) activeSourceSet.add(src);
    }
  }

  const activeSourcesList = Array.from(activeSourceSet);
  const activeSourcesSummary =
    activeSourcesList.length > 0
      ? activeSourcesList.map(formatSourceLabel).join(", ")
      : "Pennysia";

  const populatedListsCount = CURATED_LIST_SPECS.filter(
    (spec) => (listCounts.get(spec.id) ?? 0) > 0,
  ).length;

  const tabsHtml = [
    `<button type="button" class="tab is-active" data-tab="all" aria-pressed="true">All <span class="tab-count">${tokens.length.toLocaleString("en-US")}</span></button>`,
    ...CURATED_LIST_SPECS.map((spec) => {
      const count = listCounts.get(spec.id) ?? 0;
      return `<button type="button" class="tab" data-tab="${escapeHtml(spec.id)}" aria-pressed="false" title="${escapeHtml(spec.description)}">${escapeHtml(spec.label)} <span class="tab-count">${count.toLocaleString("en-US")}</span></button>`;
    }),
  ].join("\n        ");

  const initialTokens = tokens.slice(0, PAGE_SIZE);
  const rowsHtml = initialTokens
    .map((token) => buildTokenRow(token, tradeBaseUrl))
    .join("\n");

  const remainingInitial = Math.max(0, tokens.length - initialTokens.length);
  const updatedDate = escapeHtml(formatUpdatedDate(updatedAt));

  const clientDataPayload = safeJsonForScript({
    tradeBaseUrl,
    pageSize: PAGE_SIZE,
    listLabels: Object.fromEntries(
      CURATED_LIST_SPECS.map((s) => [s.id, s.label]),
    ),
    tokens: tokens.map(toCompactClientToken),
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Pennysia Token Directory — Solana Mainnet Asset Registry</title>
  <meta name="description" content="Multi-source Solana mainnet token directory aggregating Pennysia Curated, Solana Foundation tokens.xyz, Jupiter Verified, and CoinGecko market intelligence." />
  <meta name="color-scheme" content="dark light" />
  <style nonce="${safeNonce}">
${SHARED_THEME_CSS}
    .hero {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 20px;
      padding: 26px 0 22px;
    }

    .hero-eyebrow {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--verified-text);
      margin-bottom: 6px;
    }

    .hero h1 {
      margin: 0 0 6px;
      font-size: clamp(24px, 3vw, 32px);
      font-weight: 650;
      letter-spacing: -0.03em;
      line-height: 1.15;
    }

    .hero p {
      margin: 0;
      color: var(--text-secondary);
      max-width: 620px;
      font-size: 14px;
    }

    .kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(112px, 1fr));
      gap: 10px;
    }

    .kpi {
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 11px 14px;
    }

    .kpi-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }

    .kpi-value {
      font-size: 18px;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
      margin-top: 2px;
      letter-spacing: -0.02em;
    }

    .kpi-sub {
      font-size: 11px;
      color: var(--text-muted);
      margin-top: 1px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 150px;
    }

    .controls {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-bottom: 16px;
    }

    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .search-wrap {
      flex: 1 1 280px;
      max-width: 440px;
    }

    .search-input {
      width: 100%;
      height: 38px;
      padding: 0 14px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text);
      font-family: inherit;
      font-size: 13.5px;
      outline: none;
      transition: border-color 120ms ease;
    }

    .search-input::placeholder { color: var(--text-muted); }
    .search-input:focus { border-color: var(--border-strong); }

    .toolbar-right {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }

    .segmented {
      display: inline-flex;
      border: 1px solid var(--border);
      border-radius: 9px;
      background: var(--bg-elevated);
      padding: 2px;
    }

    .seg-btn {
      height: 32px;
      padding: 0 12px;
      border: none;
      border-radius: 7px;
      background: transparent;
      color: var(--text-secondary);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }

    .seg-btn:hover { color: var(--text); }

    .seg-btn.is-active {
      background: var(--accent);
      color: var(--accent-ink);
    }

    .sort-wrap {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--text-muted);
      font-size: 12.5px;
    }

    .sort-select {
      height: 36px;
      padding: 0 10px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text);
      font-family: inherit;
      font-size: 12.5px;
      cursor: pointer;
    }

    .result-meta {
      color: var(--text-muted);
      font-size: 12.5px;
      font-variant-numeric: tabular-nums;
    }

    .tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .tab {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 32px;
      padding: 0 11px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }

    .tab:hover {
      border-color: var(--border-strong);
      color: var(--text);
    }

    .tab.is-active {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-ink);
    }

    .tab-count {
      font-size: 11px;
      opacity: 0.72;
      font-variant-numeric: tabular-nums;
    }

    .table-card {
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }

    .table-scroll {
      width: 100%;
      overflow-x: auto;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    thead th {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
      padding: 12px 14px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-subtle);
      white-space: nowrap;
    }

    thead th.col-num, td.col-num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    tbody tr {
      border-bottom: 1px solid var(--border);
      transition: background-color 100ms ease;
    }

    tbody tr:last-child { border-bottom: none; }
    tbody tr:hover { background: var(--bg-hover); }

    td {
      padding: 12px 14px;
      vertical-align: middle;
    }

    .asset-cell {
      display: flex;
      align-items: center;
      gap: 11px;
      min-width: 210px;
    }

    .asset-link-avatar {
      text-decoration: none;
      display: inline-flex;
    }

    .token-avatar {
      width: 32px;
      height: 32px;
      border-radius: 999px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      overflow: hidden;
      flex: 0 0 32px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .token-logo {
      width: 32px;
      height: 32px;
      object-fit: cover;
      display: block;
    }

    .token-monogram {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.02em;
      color: var(--text-secondary);
    }

    .asset-meta { min-width: 0; }

    .asset-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 5px;
    }

    .asset-link {
      color: var(--text);
      text-decoration: none;
    }

    .asset-link:hover .asset-symbol { text-decoration: underline; }

    .asset-symbol {
      font-weight: 650;
      font-size: 13.5px;
      letter-spacing: -0.01em;
    }

    .asset-name-link {
      display: block;
      color: var(--text-secondary);
      font-size: 12px;
      margin-top: 1px;
      text-decoration: none;
      max-width: 220px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .asset-name-link:hover { color: var(--text); }

    .icon-check { display: block; }
    .muted-dash { color: var(--text-muted); }

    .mint-decimals {
      margin-top: 3px;
      font-size: 10.5px;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
      padding-left: 2px;
    }

    .col-action {
      text-align: right;
      white-space: nowrap;
    }

    .trade-link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 30px;
      padding: 0 11px;
      border-radius: 7px;
      border: 1px solid var(--border-strong);
      background: var(--bg-subtle);
      color: var(--text);
      font-size: 12px;
      font-weight: 550;
      text-decoration: none;
      transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
    }

    .trade-link:hover {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-ink);
    }

    .empty-state {
      padding: 40px 20px;
      text-align: center;
      color: var(--text-secondary);
    }

    .pager {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      border-top: 1px solid var(--border);
      background: var(--bg-subtle);
    }

    .show-more-btn {
      height: 36px;
      padding: 0 18px;
      border-radius: 8px;
      border: 1px solid var(--border-strong);
      background: var(--bg-elevated);
      color: var(--text);
      font-family: inherit;
      font-size: 13px;
      font-weight: 550;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease;
    }

    .show-more-btn:hover {
      background: var(--bg-hover);
      border-color: var(--text-muted);
    }

    @media (max-width: 980px) {
      .kpis { grid-template-columns: repeat(2, minmax(120px, 1fr)); }
      .col-sources, .col-vol { display: none; }
    }

    @media (max-width: 720px) {
      .col-lists { display: none; }
      td, thead th { padding: 10px 10px; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <a class="brand" href="/">
        <span class="brand-mark" aria-hidden="true">P</span>
        <span>
          <span class="brand-title">Pennysia Tokens</span>
          <span class="brand-sub">Solana Asset Directory</span>
        </span>
      </a>
      <div class="topbar-actions">
        <button type="button" class="btn-ghost" id="theme-toggle" aria-label="Toggle color theme">Theme</button>
        <a class="btn-ghost" href="${safeTradeBaseUrl}" target="_blank" rel="noopener noreferrer">Open Prime Broker &rarr;</a>
      </div>
    </header>

    <section class="hero">
      <div>
        <div class="hero-eyebrow">Solana Mainnet Registry &middot; Updated ${updatedDate}</div>
        <h1>Curated Solana Token Registry</h1>
        <p>Multi-source asset directory aggregating Pennysia Curated, Solana Foundation tokens.xyz, Jupiter Verified, and live CoinGecko market intelligence.</p>
      </div>
      <div class="kpis" aria-label="Registry summary">
        <div class="kpi">
          <div class="kpi-label">Total Tokens</div>
          <div class="kpi-value">${tokens.length.toLocaleString("en-US")}</div>
          <div class="kpi-sub">Active mints</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Verified</div>
          <div class="kpi-value">${verifiedCount.toLocaleString("en-US")}</div>
          <div class="kpi-sub">Attested assets</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Curated Lists</div>
          <div class="kpi-value">${populatedListsCount}</div>
          <div class="kpi-sub">Asset categories</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Active Sources</div>
          <div class="kpi-value">${Math.max(1, activeSourcesList.length)}</div>
          <div class="kpi-sub" title="${escapeHtml(activeSourcesSummary)}">${escapeHtml(activeSourcesSummary)}</div>
        </div>
      </div>
    </section>

    <section class="controls" aria-label="Filter and sort tokens">
      <div class="toolbar">
        <div class="search-wrap">
          <input
            id="token-search"
            class="search-input"
            type="search"
            placeholder="Search symbol, name, or Solana mint address..."
            autocomplete="off"
            spellcheck="false"
            aria-label="Search tokens"
          />
        </div>
        <div class="toolbar-right">
          <div class="segmented" role="group" aria-label="Verification status filter">
            <button type="button" class="seg-btn is-active" data-status-filter="all" aria-pressed="true">All</button>
            <button type="button" class="seg-btn" data-status-filter="verified" aria-pressed="false">Verified</button>
          </div>
          <label class="sort-wrap" for="token-sort">
            <span>Sort</span>
            <select id="token-sort" class="sort-select" aria-label="Sort tokens">
              <option value="mcap">Market Cap</option>
              <option value="vol24h">24h Volume</option>
              <option value="chg24h">24h Change</option>
              <option value="rank">Rank</option>
              <option value="symbol">Symbol</option>
            </select>
          </label>
          <div class="result-meta" id="result-count">Showing ${initialTokens.length.toLocaleString("en-US")} of ${tokens.length.toLocaleString("en-US")} tokens</div>
        </div>
      </div>
      <div class="tabs" role="group" aria-label="Token categories">
        ${tabsHtml}
      </div>
    </section>

    <main class="table-card">
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Asset</th>
              <th class="col-num">Price</th>
              <th class="col-num">24h</th>
              <th class="col-num">Market Cap</th>
              <th class="col-num col-vol">24h Vol</th>
              <th class="col-lists">Lists</th>
              <th class="col-sources">Sources</th>
              <th>Mint</th>
              <th class="col-action">Trade</th>
            </tr>
          </thead>
          <tbody id="token-tbody">
${rowsHtml}
          </tbody>
        </table>
      </div>
      <div class="empty-state" id="empty-state" ${tokens.length > 0 ? "hidden" : ""}>No tokens match your filter.</div>
      <div class="pager" id="pager" ${remainingInitial > 0 ? "" : "hidden"}>
        <button type="button" class="show-more-btn" id="show-more-btn">Show more (${remainingInitial.toLocaleString("en-US")} remaining)</button>
      </div>
    </main>

    <footer class="footer">
      <div>Curated by Pennysia. Always verify mint addresses before signing on-chain transactions.</div>
      <div>Market data and token artwork provided by CoinGecko where available. <a href="${safeTradeBaseUrl}" target="_blank" rel="noopener noreferrer">upb.pennysia.com</a></div>
    </footer>
  </div>

  <script type="application/json" id="directory-data" nonce="${safeNonce}">${clientDataPayload}</script>
  <script nonce="${safeNonce}">
    (() => {
      const dataEl = document.getElementById("directory-data");
      const payload = dataEl && dataEl.textContent ? JSON.parse(dataEl.textContent) : null;
      const allTokens = payload && Array.isArray(payload.tokens) ? payload.tokens : [];
      const listLabels = (payload && payload.listLabels) || {};
      const tradeBaseUrl = (payload && payload.tradeBaseUrl) || "https://upb.pennysia.com";
      const pageSize = (payload && payload.pageSize) || 50;

      const tbody = document.getElementById("token-tbody");
      const searchInput = document.getElementById("token-search");
      const sortSelect = document.getElementById("token-sort");
      const tabs = Array.from(document.querySelectorAll("[data-tab]"));
      const statusBtns = Array.from(document.querySelectorAll("[data-status-filter]"));
      const resultCount = document.getElementById("result-count");
      const emptyState = document.getElementById("empty-state");
      const pager = document.getElementById("pager");
      const showMoreBtn = document.getElementById("show-more-btn");
      const themeToggle = document.getElementById("theme-toggle");

      let activeTab = "all";
      let statusFilter = "all";
      let sortBy = "mcap";
      let visibleLimit = pageSize;
      let filteredTokens = allTokens.slice();

      const SOURCE_LABELS = {
        pennysia: "Pennysia",
        "tokens.xyz": "tokens.xyz",
        jupiter: "Jupiter",
        coingecko: "CoinGecko",
        "kv-override": "Override",
      };

      function fmtPrice(v) {
        if (typeof v !== "number" || !Number.isFinite(v)) return "\u2014";
        if (v === 0) return "$0.00";
        const a = Math.abs(v);
        if (a >= 1000) return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        if (a >= 1) return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
        if (a >= 0.01) return "$" + v.toFixed(4);
        if (a >= 0.0001) return "$" + v.toFixed(6);
        return "$" + v.toPrecision(3);
      }

      function fmtPct(v) {
        if (typeof v !== "number" || !Number.isFinite(v)) return { text: "\u2014", tone: "flat" };
        const s = Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2);
        if (v > 0) return { text: "+" + s + "%", tone: "pos" };
        if (v < 0) return { text: s + "%", tone: "neg" };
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

      function shortMint(m) {
        return m.length <= 12 ? m : m.slice(0, 6) + "..." + m.slice(-4);
      }

      function cmpDesc(a, b) {
        const aOk = typeof a === "number" && Number.isFinite(a);
        const bOk = typeof b === "number" && Number.isFinite(b);
        if (aOk && bOk) return b - a;
        if (aOk) return -1;
        if (bOk) return 1;
        return 0;
      }

      function cmpAsc(a, b) {
        const aOk = typeof a === "number" && Number.isFinite(a);
        const bOk = typeof b === "number" && Number.isFinite(b);
        if (aOk && bOk) return a - b;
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

      function buildRowNode(t) {
        const tr = el("tr", "token-row");
        const detailHref = "/token/" + encodeURIComponent(t.m);

        // Asset cell
        const tdAsset = el("td", "col-asset");
        const cell = el("div", "asset-cell");
        const avatarLink = el("a", "asset-link-avatar");
        avatarLink.href = detailHref;
        avatarLink.tabIndex = -1;
        avatarLink.setAttribute("aria-hidden", "true");

        const avatar = el("span", "token-avatar");
        const monogram = el("span", "token-monogram", t.s.slice(0, 2).toUpperCase());
        if (t.lg) {
          const img = el("img", "token-logo");
          img.src = t.lg;
          img.alt = t.s + " icon";
          img.width = 32;
          img.height = 32;
          img.loading = "lazy";
          img.decoding = "async";
          img.referrerPolicy = "no-referrer";
          monogram.hidden = true;
          img.addEventListener("error", () => {
            img.hidden = true;
            monogram.hidden = false;
          });
          avatar.appendChild(img);
        }
        avatar.appendChild(monogram);
        avatarLink.appendChild(avatar);
        cell.appendChild(avatarLink);

        const meta = el("div", "asset-meta");
        const top = el("div", "asset-top");
        const symLink = el("a", "asset-link");
        symLink.href = detailHref;
        symLink.appendChild(el("span", "asset-symbol", t.s));
        top.appendChild(symLink);

        if (t.st === "verified") {
          top.appendChild(el("span", "badge badge-verified", "Verified"));
        } else {
          top.appendChild(el("span", "badge badge-listed", "Listed"));
        }
        if (t.p === "token-2022") {
          top.appendChild(el("span", "pill pill-program", "Token-2022"));
        }
        if (t.a === "flagged") {
          top.appendChild(el("span", "badge badge-warn", "Flagged"));
        }
        meta.appendChild(top);

        const nameLink = el("a", "asset-name-link", t.n);
        nameLink.href = detailHref;
        meta.appendChild(nameLink);
        cell.appendChild(meta);
        tdAsset.appendChild(cell);
        tr.appendChild(tdAsset);

        // Price, 24h, Market Cap, 24h Vol
        tr.appendChild(el("td", "col-num", fmtPrice(t.pr)));
        const ch = fmtPct(t.c24);
        tr.appendChild(el("td", "col-num tone-" + ch.tone, ch.text));
        tr.appendChild(el("td", "col-num", fmtCompactUsd(t.mc)));
        tr.appendChild(el("td", "col-num col-vol", fmtCompactUsd(t.v24)));

        // Lists
        const tdLists = el("td", "col-lists");
        const listGroup = el("div", "pill-group");
        if (t.l.length > 0) {
          for (const lid of t.l) {
            listGroup.appendChild(el("span", "pill pill-list", listLabels[lid] || lid));
          }
        } else {
          listGroup.appendChild(el("span", "muted-dash", "\u2014"));
        }
        tdLists.appendChild(listGroup);
        tr.appendChild(tdLists);

        // Sources
        const tdSources = el("td", "col-sources");
        const srcGroup = el("div", "pill-group");
        for (const src of t.sr) {
          srcGroup.appendChild(el("span", "pill pill-source", SOURCE_LABELS[src] || src));
        }
        tdSources.appendChild(srcGroup);
        tr.appendChild(tdSources);

        // Mint
        const tdMint = el("td", "col-mint");
        const copyBtn = el("button", "mint-copy");
        copyBtn.type = "button";
        copyBtn.setAttribute("data-copy-mint", t.m);
        copyBtn.title = "Copy mint address: " + t.m;
        copyBtn.setAttribute("aria-label", "Copy " + t.s + " mint address");
        copyBtn.appendChild(el("code", "mint-code", shortMint(t.m)));
        copyBtn.appendChild(el("span", "copy-label", "Copy"));
        tdMint.appendChild(copyBtn);
        tdMint.appendChild(el("div", "mint-decimals", typeof t.d === "number" ? t.d + " dec" : "\u2014"));
        tr.appendChild(tdMint);

        // Trade action
        const tdAct = el("td", "col-action");
        const trade = el("a", "trade-link", "Trade \u2192");
        trade.href = tradeBaseUrl + "/t/" + encodeURIComponent(t.s);
        trade.target = "_blank";
        trade.rel = "noopener noreferrer";
        tdAct.appendChild(trade);
        tr.appendChild(tdAct);

        return tr;
      }

      function renderRows() {
        if (!tbody) return;
        const slice = filteredTokens.slice(0, visibleLimit);
        const frag = document.createDocumentFragment();
        for (const token of slice) {
          frag.appendChild(buildRowNode(token));
        }
        tbody.replaceChildren(frag);

        if (resultCount) {
          resultCount.textContent =
            "Showing " + slice.length.toLocaleString("en-US") + " of " + filteredTokens.length.toLocaleString("en-US") + " tokens";
        }
        if (emptyState) {
          emptyState.hidden = filteredTokens.length > 0;
        }
        const remaining = Math.max(0, filteredTokens.length - slice.length);
        if (pager) {
          pager.hidden = remaining === 0;
        }
        if (showMoreBtn && remaining > 0) {
          showMoreBtn.textContent = "Show more (" + remaining.toLocaleString("en-US") + " remaining)";
        }
      }

      function recompute(resetPage) {
        if (resetPage) visibleLimit = pageSize;
        const q = (searchInput && searchInput.value ? searchInput.value : "").trim().toLowerCase();

        filteredTokens = allTokens.filter((t) => {
          if (statusFilter === "verified" && t.st !== "verified") return false;
          if (activeTab !== "all" && !t.l.includes(activeTab)) return false;
          if (q.length > 0) {
            return (
              t.s.toLowerCase().includes(q) ||
              t.n.toLowerCase().includes(q) ||
              t.m.toLowerCase().includes(q)
            );
          }
          return true;
        });

        if (sortBy === "vol24h") {
          filteredTokens.sort((a, b) => cmpDesc(a.v24, b.v24) || cmpDesc(a.mc, b.mc));
        } else if (sortBy === "chg24h") {
          filteredTokens.sort((a, b) => cmpDesc(a.c24, b.c24) || cmpDesc(a.mc, b.mc));
        } else if (sortBy === "rank") {
          filteredTokens.sort((a, b) => cmpAsc(a.rk, b.rk) || cmpDesc(a.mc, b.mc));
        } else if (sortBy === "symbol") {
          filteredTokens.sort((a, b) => a.s.localeCompare(b.s, "en", { sensitivity: "base" }));
        }
        // "mcap" preserves canonical server-sorted Pennysia-verified / marketCapUsd order

        renderRows();
      }

      for (const tab of tabs) {
        tab.addEventListener("click", () => {
          activeTab = tab.getAttribute("data-tab") || "all";
          for (const t of tabs) {
            const active = t === tab;
            t.classList.toggle("is-active", active);
            t.setAttribute("aria-pressed", active ? "true" : "false");
          }
          recompute(true);
        });
      }

      for (const btn of statusBtns) {
        btn.addEventListener("click", () => {
          statusFilter = btn.getAttribute("data-status-filter") || "all";
          for (const b of statusBtns) {
            const active = b === btn;
            b.classList.toggle("is-active", active);
            b.setAttribute("aria-pressed", active ? "true" : "false");
          }
          recompute(true);
        });
      }

      if (sortSelect) {
        sortSelect.addEventListener("change", () => {
          sortBy = sortSelect.value || "mcap";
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

      const initialAvatars = document.querySelectorAll("[data-avatar] img");
      for (const img of initialAvatars) {
        img.addEventListener("error", () => {
          img.hidden = true;
          const fallback = img.nextElementSibling;
          if (fallback) fallback.hidden = false;
        });
      }

      if (themeToggle) {
        const root = document.documentElement;
        const currentTheme = () => {
          const explicit = root.getAttribute("data-theme");
          if (explicit === "light" || explicit === "dark") return explicit;
          return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
        };
        const syncLabel = () => {
          themeToggle.textContent = currentTheme() === "dark" ? "Light mode" : "Dark mode";
        };
        syncLabel();
        themeToggle.addEventListener("click", () => {
          const next = currentTheme() === "dark" ? "light" : "dark";
          root.setAttribute("data-theme", next);
          syncLabel();
        });
      }
    })();
  </script>
</body>
</html>`;
}
