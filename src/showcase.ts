import {
  CURATED_LIST_SPECS,
  isSafeHttpsUrl,
  type RegistryToken,
  resolveUpbAppUrl,
} from "./types.js";

export interface ShowcaseRenderInput {
  tokens: readonly RegistryToken[];
  updatedAt: number;
  nonce: string;
  upbAppUrl?: string;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function shortenMint(mint: string): string {
  if (mint.length <= 12) return mint;
  return `${mint.slice(0, 6)}...${mint.slice(-4)}`;
}

function formatUpdatedDate(updatedAt: number): string {
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return "—";
  return new Date(updatedAt).toISOString().slice(0, 10);
}

function formatSourceLabel(source: string): string {
  switch (source) {
    case "pennysia":
      return "Pennysia";
    case "kv-override":
      return "Override";
    case "jupiter-verified":
      return "Jupiter";
    case "tokens-xyz":
      return "tokens.xyz";
    default:
      return source;
  }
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
  const searchIndex = escapeHtml(
    `${token.symbol} ${token.name} ${token.mint} ${token.lists.join(" ")} ${token.program}`.toLowerCase(),
  );
  const listsAttr = escapeHtml(token.lists.join(","));
  const tradeHref = escapeHtml(
    `${tradeBaseUrl}/t/${encodeURIComponent(token.symbol)}`,
  );

  const statusBadge =
    token.status === "verified"
      ? `<span class="badge badge-verified" title="Verified by Pennysia"><svg class="icon-check" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M6.5 11.4 3.2 8.1l1.1-1.1 2.2 2.2 5.2-5.2 1.1 1.1-6.3 6.3Z"/></svg>Verified</span>`
      : `<span class="badge badge-unverified">Unverified</span>`;

  const programBadge =
    token.program === "token-2022"
      ? `<span class="pill pill-program" title="SPL Token-2022 Program">Token-2022</span>`
      : `<span class="pill pill-program pill-spl" title="SPL Token Program">SPL</span>`;

  const listPills = token.lists
    .map((listId) => {
      const spec = CURATED_LIST_SPECS.find((s) => s.id === listId);
      const label = spec ? spec.label : listId;
      return `<span class="pill pill-list">${escapeHtml(label)}</span>`;
    })
    .join("");

  const sourcePills = token.sources
    .map(
      (source) =>
        `<span class="pill pill-source">${escapeHtml(formatSourceLabel(source))}</span>`,
    )
    .join("");

  const notesLine = token.notes
    ? `<div class="token-notes">${escapeHtml(token.notes)}</div>`
    : "";

  return `<tr class="token-row" data-lists="${listsAttr}" data-search="${searchIndex}">
  <td class="col-asset">
    <div class="asset-cell">
      ${buildLogoMarkup(token)}
      <div class="asset-meta">
        <div class="asset-top">
          <span class="asset-symbol">${safeSymbol}</span>
          ${statusBadge}
          ${programBadge}
        </div>
        <div class="asset-name">${safeName}</div>
        ${notesLine}
      </div>
    </div>
  </td>
  <td class="col-mint">
    <button type="button" class="mint-copy" data-copy-mint="${safeMint}" title="Copy mint address: ${safeMint}" aria-label="Copy ${safeSymbol} mint address">
      <code class="mint-code">${shortMint}</code>
      <span class="copy-label">Copy</span>
    </button>
    <div class="mint-decimals">${token.decimals} dec</div>
  </td>
  <td class="col-lists">
    <div class="pill-group">${listPills}</div>
  </td>
  <td class="col-provenance">
    <div class="pill-group">${sourcePills}</div>
  </td>
  <td class="col-action">
    <a class="trade-link" href="${tradeHref}" target="_blank" rel="noopener noreferrer">Trade on Pennysia <span aria-hidden="true">&rarr;</span></a>
  </td>
</tr>`;
}

export function buildShowcaseCsp(nonce: string): string {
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

export function renderShowcaseHtml(input: ShowcaseRenderInput): string {
  const { tokens, updatedAt, nonce } = input;
  const tradeBaseUrl = resolveUpbAppUrl(input.upbAppUrl);
  const safeTradeBaseUrl = escapeHtml(tradeBaseUrl);
  const safeNonce = escapeHtml(nonce);

  const listCounts = new Map<string, number>();
  for (const spec of CURATED_LIST_SPECS) {
    listCounts.set(spec.id, 0);
  }
  let verifiedCount = 0;
  let token2022Count = 0;

  for (const token of tokens) {
    if (token.status === "verified") verifiedCount += 1;
    if (token.program === "token-2022") token2022Count += 1;
    for (const listId of token.lists) {
      listCounts.set(listId, (listCounts.get(listId) ?? 0) + 1);
    }
  }

  const tabsHtml = [
    `<button type="button" class="tab is-active" data-tab="all" aria-pressed="true">All <span class="tab-count">${tokens.length}</span></button>`,
    ...CURATED_LIST_SPECS.map((spec) => {
      const count = listCounts.get(spec.id) ?? 0;
      return `<button type="button" class="tab" data-tab="${escapeHtml(spec.id)}" aria-pressed="false" title="${escapeHtml(spec.description)}">${escapeHtml(spec.label)} <span class="tab-count">${count}</span></button>`;
    }),
  ].join("\n        ");

  const rowsHtml = tokens
    .map((token) => buildTokenRow(token, tradeBaseUrl))
    .join("\n");

  const updatedDate = escapeHtml(formatUpdatedDate(updatedAt));

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Pennysia Curated Token Registry</title>
  <meta name="description" content="Canonical Solana mainnet tokens verified and curated by Pennysia." />
  <meta name="color-scheme" content="dark light" />
  <style nonce="${safeNonce}">
    :root {
      --bg: #08090c;
      --bg-elevated: #0f1218;
      --bg-hover: #151923;
      --bg-subtle: #121620;
      --border: #1e2430;
      --border-strong: #2d3546;
      --text: #eef1f6;
      --text-secondary: #9aa4b6;
      --text-muted: #697489;
      --accent: #e5e9f2;
      --accent-ink: #090b0f;
      --verified-bg: rgba(16, 185, 129, 0.12);
      --verified-border: rgba(16, 185, 129, 0.3);
      --verified-text: #34d399;
      --pill-bg: #141923;
      --pill-border: #232b3a;
      --pill-text: #b7c0d1;
      --program-bg: rgba(99, 102, 241, 0.12);
      --program-border: rgba(129, 140, 248, 0.28);
      --program-text: #a5b4fc;
      --radius: 10px;
      --font-sans: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
    }

    @media (prefers-color-scheme: light) {
      :root:not([data-theme="dark"]) {
        --bg: #f7f8fa;
        --bg-elevated: #ffffff;
        --bg-hover: #f2f4f8;
        --bg-subtle: #eef1f6;
        --border: #e2e6ef;
        --border-strong: #cbd2e0;
        --text: #0f131a;
        --text-secondary: #4e596c;
        --text-muted: #768298;
        --accent: #0f131a;
        --accent-ink: #ffffff;
        --verified-bg: rgba(5, 150, 105, 0.1);
        --verified-border: rgba(5, 150, 105, 0.28);
        --verified-text: #047857;
        --pill-bg: #f1f3f8;
        --pill-border: #dfe4ee;
        --pill-text: #3e4758;
        --program-bg: rgba(79, 70, 229, 0.08);
        --program-border: rgba(79, 70, 229, 0.22);
        --program-text: #4338ca;
      }
    }

    :root[data-theme="light"] {
      --bg: #f7f8fa;
      --bg-elevated: #ffffff;
      --bg-hover: #f2f4f8;
      --bg-subtle: #eef1f6;
      --border: #e2e6ef;
      --border-strong: #cbd2e0;
      --text: #0f131a;
      --text-secondary: #4e596c;
      --text-muted: #768298;
      --accent: #0f131a;
      --accent-ink: #ffffff;
      --verified-bg: rgba(5, 150, 105, 0.1);
      --verified-border: rgba(5, 150, 105, 0.28);
      --verified-text: #047857;
      --pill-bg: #f1f3f8;
      --pill-border: #dfe4ee;
      --pill-text: #3e4758;
      --program-bg: rgba(79, 70, 229, 0.08);
      --program-border: rgba(79, 70, 229, 0.22);
      --program-text: #4338ca;
    }

    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: var(--font-sans);
      font-size: 14px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    .shell {
      max-width: 1180px;
      margin: 0 auto;
      padding: 28px 20px 64px;
    }

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 24px;
      border-bottom: 1px solid var(--border);
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      text-decoration: none;
      color: var(--text);
    }

    .brand-mark {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      background: var(--accent);
      color: var(--accent-ink);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 15px;
      letter-spacing: -0.04em;
    }

    .brand-title {
      font-weight: 600;
      font-size: 15px;
      letter-spacing: -0.02em;
    }

    .brand-sub {
      color: var(--text-muted);
      font-size: 12px;
      margin-left: 6px;
    }

    .topbar-actions {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .btn-ghost {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 34px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      text-decoration: none;
      cursor: pointer;
      transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
    }

    .btn-ghost:hover {
      border-color: var(--border-strong);
      color: var(--text);
      background: var(--bg-hover);
    }

    .hero {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 20px;
      padding: 28px 0 22px;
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
      max-width: 600px;
      font-size: 14px;
    }

    .stats {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }

    .stat {
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 10px 14px;
      min-width: 112px;
    }

    .stat-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }

    .stat-value {
      font-size: 16px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      margin-top: 2px;
    }

    .controls {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-bottom: 16px;
    }

    .search-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .search-wrap {
      position: relative;
      flex: 1 1 320px;
      max-width: 460px;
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
      padding: 12px 16px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-subtle);
      white-space: nowrap;
    }

    tbody tr {
      border-bottom: 1px solid var(--border);
      transition: background-color 100ms ease;
    }

    tbody tr:last-child { border-bottom: none; }
    tbody tr:hover { background: var(--bg-hover); }

    td {
      padding: 13px 16px;
      vertical-align: middle;
    }

    .asset-cell {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 220px;
    }

    .token-avatar {
      width: 34px;
      height: 34px;
      border-radius: 999px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      overflow: hidden;
      flex: 0 0 34px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .token-logo {
      width: 34px;
      height: 34px;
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
      gap: 6px;
    }

    .asset-symbol {
      font-weight: 650;
      font-size: 14px;
      letter-spacing: -0.01em;
    }

    .asset-name {
      color: var(--text-secondary);
      font-size: 12.5px;
      margin-top: 1px;
    }

    .token-notes {
      color: var(--text-muted);
      font-size: 11.5px;
      margin-top: 2px;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      height: 20px;
      padding: 0 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid transparent;
    }

    .badge-verified {
      background: var(--verified-bg);
      border-color: var(--verified-border);
      color: var(--verified-text);
    }

    .badge-unverified {
      background: var(--pill-bg);
      border-color: var(--pill-border);
      color: var(--text-muted);
    }

    .icon-check { display: block; }

    .pill-group {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }

    .pill {
      display: inline-flex;
      align-items: center;
      height: 21px;
      padding: 0 8px;
      border-radius: 6px;
      border: 1px solid var(--pill-border);
      background: var(--pill-bg);
      color: var(--pill-text);
      font-size: 11.5px;
      font-weight: 500;
      white-space: nowrap;
    }

    .pill-program {
      background: var(--program-bg);
      border-color: var(--program-border);
      color: var(--program-text);
      height: 20px;
      font-size: 10.5px;
    }

    .pill-spl {
      background: var(--pill-bg);
      border-color: var(--pill-border);
      color: var(--text-muted);
    }

    .mint-copy {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 4px 8px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      color: var(--text);
      font-family: var(--font-mono);
      font-size: 12px;
      cursor: pointer;
      transition: border-color 120ms ease, background-color 120ms ease;
    }

    .mint-copy:hover {
      border-color: var(--border-strong);
      background: var(--bg-hover);
    }

    .mint-copy.is-copied {
      border-color: var(--verified-border);
      color: var(--verified-text);
    }

    .copy-label {
      font-family: var(--font-sans);
      font-size: 11px;
      color: var(--text-muted);
    }

    .mint-copy.is-copied .copy-label { color: var(--verified-text); }

    .mint-decimals {
      margin-top: 4px;
      font-size: 11px;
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
      gap: 5px;
      height: 32px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--border-strong);
      background: var(--bg-subtle);
      color: var(--text);
      font-size: 12.5px;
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

    .footer {
      margin-top: 24px;
      padding-top: 18px;
      border-top: 1px solid var(--border);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 12px;
      color: var(--text-muted);
      font-size: 12px;
    }

    .footer a {
      color: var(--text-secondary);
      text-decoration: none;
    }

    .footer a:hover { text-decoration: underline; }

    @media (max-width: 720px) {
      .col-provenance { display: none; }
      td, thead th { padding: 11px 12px; }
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
          <span class="brand-sub">Solana Mainnet Registry</span>
        </span>
      </a>
      <div class="topbar-actions">
        <button type="button" class="btn-ghost" id="theme-toggle" aria-label="Toggle color theme">Theme</button>
        <a class="btn-ghost" href="${safeTradeBaseUrl}" target="_blank" rel="noopener noreferrer">Open Prime Broker &rarr;</a>
      </div>
    </header>

    <section class="hero">
      <div>
        <h1>Curated Solana Token Registry</h1>
        <p>Canonical Solana mainnet mints reviewed and verified for Pennysia Prime Broker routing. Read-only public showcase.</p>
      </div>
      <div class="stats">
        <div class="stat">
          <div class="stat-label">Verified</div>
          <div class="stat-value">${verifiedCount}</div>
        </div>
        <div class="stat">
          <div class="stat-label">Token-2022</div>
          <div class="stat-value">${token2022Count}</div>
        </div>
        <div class="stat">
          <div class="stat-label">Updated</div>
          <div class="stat-value">${updatedDate}</div>
        </div>
      </div>
    </section>

    <section class="controls" aria-label="Filter tokens">
      <div class="search-row">
        <div class="search-wrap">
          <input
            id="token-search"
            class="search-input"
            type="search"
            placeholder="Search symbol, name, or Solana mint address..."
            autocomplete="off"
            spellcheck="false"
            aria-label="Search curated tokens"
          />
        </div>
        <div class="result-meta" id="result-count">Showing ${tokens.length} of ${tokens.length} tokens</div>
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
              <th>Mint</th>
              <th>Categories</th>
              <th class="col-provenance">Provenance</th>
              <th class="col-action">Trade</th>
            </tr>
          </thead>
          <tbody id="token-tbody">
${rowsHtml}
          </tbody>
        </table>
      </div>
      <div class="empty-state" id="empty-state" hidden>No curated tokens match your filter.</div>
    </main>

    <footer class="footer">
      <div>Curated by Pennysia. Always verify mint addresses before signing on-chain transactions.</div>
      <div>Token artwork referenced via CoinGecko where available. <a href="${safeTradeBaseUrl}" target="_blank" rel="noopener noreferrer">upb.pennysia.com</a></div>
    </footer>
  </div>

  <script nonce="${safeNonce}">
    (() => {
      const searchInput = document.getElementById("token-search");
      const tabs = Array.from(document.querySelectorAll("[data-tab]"));
      const rows = Array.from(document.querySelectorAll(".token-row"));
      const resultCount = document.getElementById("result-count");
      const emptyState = document.getElementById("empty-state");
      const themeToggle = document.getElementById("theme-toggle");
      let activeTab = "all";

      function applyFilters() {
        const query = (searchInput && searchInput.value ? searchInput.value : "").trim().toLowerCase();
        let visible = 0;
        for (const row of rows) {
          const lists = (row.getAttribute("data-lists") || "").split(",");
          const haystack = row.getAttribute("data-search") || "";
          const matchesTab = activeTab === "all" || lists.includes(activeTab);
          const matchesQuery = query.length === 0 || haystack.includes(query);
          const show = matchesTab && matchesQuery;
          row.hidden = !show;
          if (show) visible += 1;
        }
        if (resultCount) {
          resultCount.textContent = "Showing " + visible + " of " + rows.length + " tokens";
        }
        if (emptyState) {
          emptyState.hidden = visible > 0;
        }
      }

      for (const tab of tabs) {
        tab.addEventListener("click", () => {
          activeTab = tab.getAttribute("data-tab") || "all";
          for (const t of tabs) {
            const active = t === tab;
            t.classList.toggle("is-active", active);
            t.setAttribute("aria-pressed", active ? "true" : "false");
          }
          applyFilters();
        });
      }

      if (searchInput) {
        searchInput.addEventListener("input", applyFilters);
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

      const avatars = document.querySelectorAll("[data-avatar] img");
      for (const img of avatars) {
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
