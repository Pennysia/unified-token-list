import { CURATED_LIST_SPECS } from "./types.js";
import { buildStrictCsp, escapeHtml, safeJsonForScript } from "./ui-shared.js";

export function buildAdminCsp(nonce: string): string {
  return buildStrictCsp(nonce, { connectSrc: "'self'" });
}

export interface AdminDerivationRule {
  field: string;
  precedence: string;
  derivation: string;
  storage: string;
}

export const DATA_DERIVATION_MATRIX: readonly AdminDerivationRule[] = [
  {
    field: "Status & Kill-Switch",
    precedence: "Live Override (D1/KV) > data/curated.json > data/blocked.json > Raydium blacklist > Admission sources",
    derivation:
      "Blocked overrides or static blocklists exclude a mint from all public and private token lists immediately.",
    storage: "D1 token_overrides + git data/curated.json & data/blocked.json",
  },
  {
    field: "Identity (symbol, name, decimals, program)",
    precedence: "Live Override > Curated Seed > tokens.xyz > Sanctum > Jupiter v2 > Raydium > Sunrise > Backpack > Orca > Launchpads > CoinGecko",
    derivation:
      "Canonical base58 32-byte mint validation; protected blue-chip tickers reject unverified impersonator mints.",
    storage: "D1 token_overrides / registry_enrichment / curated.json",
  },
  {
    field: "Spot Price (priceUsd)",
    precedence: "3-way Consensus Median > Jupiter/On-chain (if CoinGecko stale >20%) > CoinGecko > tokens.xyz > Jupiter v2 > Launchpads",
    derivation:
      "Overrides stale CoinGecko prices when on-chain liquidity >= $10K and divergence >20%. Rejects uncorroborated >$250K prices on <$10K depth.",
    storage: "In-memory SWR only (zero CoinGecko market data persisted)",
  },
  {
    field: "24h Price Change",
    precedence: "Matched Price Source (CoinGecko / tokens.xyz / Jupiter / Launchpad) > Trailing 24h Sparkline Delta",
    derivation:
      "Follows the winning price provenance; derives exact 24h % delta from real 7D candle endpoints only when upstream omits it.",
    storage: "In-memory SWR only",
  },
  {
    field: "Market Cap & Scope",
    precedence: "CoinGecko (scope: global) > tokens.xyz (scope: solana, guarded >= $10K liq for equities) > Jupiter/On-chain (scope: solana)",
    derivation:
      "Explicitly tags marketCapScope ('global' vs 'solana') so bridged/multi-chain caps are never confused with Solana-only pool liquidity.",
    storage: "In-memory SWR only",
  },
  {
    field: "Volume & Solana DEX Volume",
    precedence: "volume24hUsd: CoinGecko (global) > tokens.xyz > Jupiter; solanaVolume24hUsd: Jupiter v2 on-chain 24h volume",
    derivation:
      "Separates global CEX+DEX volume from Solana on-chain DEX volume; computes buySharePct from Jupiter stats24h buyVolume / (buyVolume + sellVolume).",
    storage: "Jupiter on-chain buy/sell volume cached in D1 registry_enrichment (24h TTL)",
  },
  {
    field: "Liquidity & Holders",
    precedence: "Liquidity: Jupiter v2 > Launchpad > tokens.xyz; Holders: Jupiter v2 > Launchpad > tokens.xyz > Solana RPC",
    derivation:
      "Pure Solana on-chain pool depth and SPL/Token-2022 holder counts. For native SOL, reflects SPL wrapped SOL (wSOL) token accounts.",
    storage: "D1 registry_enrichment & token_audits (24h–72h TTL)",
  },
  {
    field: "Age / Canonical Genesis (createdAtMs)",
    precedence: "Live Override genesisAt > data/curated.json genesisAt > min(Jupiter firstPool.createdAt, createdAt) > Launchpad",
    derivation:
      "Native SOL uses verified Solana Mainnet Beta genesis (2020-03-16) instead of later wSOL pools; rejects Jupiter's June 2024 catalog backfill window.",
    storage: "D1 token_overrides / registry_enrichment + curated.json",
  },
  {
    field: "Official Links & Logo",
    precedence: "Live Override > data/curated.json > tokens.xyz > Jupiter > CoinGecko > Venue lists",
    derivation:
      "HTTPS-only URL sanitization; normalizes official X/Twitter, Telegram, Discord, and GitHub handles; prefers reliable image CDNs over fragile Arweave/IPFS.",
    storage: "D1 token_overrides + git curated.json",
  },
  {
    field: "Safety, Audits & Venue Listings (listedOn)",
    precedence: "D1 Universal Audit (Solana RPC + RugCheck + Jupiter round-trip sellability) + Multi-venue discovery",
    derivation:
      "Auto-revokes honeypots or broken liquidity every 10 minutes via Cron; unions all active registry and DEX venue slugs into listedOn.",
    storage: "D1 discovered_tokens, token_audits, pipeline_runs",
  },
];

export function renderAdminConsoleHtml(params: {
  nonce: string;
  siteOrigin: string;
  theme?: "light" | "dark";
}): string {
  const { nonce, theme = "dark" } = params;
  const listSpecsJson = safeJsonForScript(CURATED_LIST_SPECS);
  const derivationJson = safeJsonForScript(DATA_DERIVATION_MATRIX);

  return `<!DOCTYPE html>
<html lang="en" data-theme="${escapeHtml(theme)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Pennysia Token Console</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <style nonce="${escapeHtml(nonce)}">
    :root {
      color-scheme: dark;
      /* Matched 1:1 to Pennysia web app dark palette (apps/web/styles/tokens.css) */
      --bg: #0f0f0f;
      --bg-2: #1c1c1c;
      --bg-3: #272727;
      --fg: #f1f1f1;
      --fg-2: #d4d4d4;
      --muted: #aaaaaa;
      --faint: #969696;
      --line: #2a2a2a;
      --line-strong: #3f3f3f;
      --accent: #f1f1f1;
      --accent-hover: #d9d9d9;
      --accent-fg: #0f0f0f;
      --pos: #16c784;
      --neg: #f25c64;
      --safe: #55c2b5;
      --warn: #f0b45a;
      --mono: "Geist Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: "Geist", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
    }
    html[data-theme="light"] {
      color-scheme: light;
      /* Matched 1:1 to Pennysia web app light palette (apps/web/styles/tokens.css) */
      --bg: #ffffff;
      --bg-2: #f5f5f5;
      --bg-3: #eaeaea;
      --fg: #000000;
      --fg-2: #313131;
      --muted: #626262;
      --faint: #767676;
      --line: #dedede;
      --line-strong: #c4c4c4;
      --accent: #1d1d1d;
      --accent-hover: #333333;
      --accent-fg: #ffffff;
      --pos: #0b7a4d;
      --neg: #c62831;
      --safe: #0f6e66;
      --warn: #8a4b00;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--fg);
      font-family: var(--sans);
      font-size: 13px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }
    a { color: inherit; text-decoration: none; }
    button, input, select, textarea { font: inherit; color: inherit; }
    .hidden { display: none !important; }
    .gate {
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
    }
    .gate-card {
      width: 100%;
      max-width: 400px;
      background: var(--bg-2);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 28px;
    }
    .gate-card h1 { margin: 0 0 6px; font-size: 18px; font-weight: 600; letter-spacing: -0.02em; }
    .gate-card p { margin: 0 0 18px; color: var(--muted); font-size: 12.5px; }
    .field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
    .field label { font-size: 11.5px; color: var(--muted); font-weight: 500; }
    .input, .select, .textarea {
      width: 100%;
      background: var(--bg);
      border: 1px solid var(--line-strong);
      border-radius: 8px;
      padding: 8px 10px;
      outline: none;
    }
    .input:focus, .select:focus, .textarea:focus { border-color: var(--fg); }
    .textarea { min-height: 68px; resize: vertical; }
    .mono { font-family: var(--mono); }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      height: 34px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--line-strong);
      background: transparent;
      cursor: pointer;
      font-weight: 500;
      font-size: 12.5px;
      white-space: nowrap;
    }
    .btn:hover { background: var(--bg-3); }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-primary {
      background: var(--accent);
      color: var(--accent-fg);
      border-color: transparent;
    }
    .btn-primary:hover { opacity: 0.9; background: var(--accent); }
    .btn-danger { color: var(--neg); border-color: rgba(239, 68, 68, 0.35); }
    .btn-danger:hover { background: rgba(239, 68, 68, 0.1); }
    .btn-sm { height: 28px; padding: 0 9px; font-size: 12px; }
    .btn-full { width: 100%; }
    .err { color: var(--neg); font-size: 12px; margin-top: 8px; min-height: 18px; }
    .ok { color: var(--pos); font-size: 12px; }
    .shell { max-width: 1360px; margin: 0 auto; padding: 20px 24px 64px; }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--line);
      flex-wrap: wrap;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand h1 { margin: 0; font-size: 17px; font-weight: 600; letter-spacing: -0.02em; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--line-strong);
      font-size: 11px;
      color: var(--muted);
    }
    .pill-pos { color: var(--pos); border-color: rgba(34, 197, 94, 0.35); }
    .pill-warn { color: var(--warn); border-color: rgba(245, 158, 11, 0.35); }
    .pill-neg { color: var(--neg); border-color: rgba(239, 68, 68, 0.35); }
    .actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .kpis {
      display: flex;
      gap: 28px;
      padding: 16px 0;
      border-bottom: 1px solid var(--line);
      flex-wrap: wrap;
    }
    .kpi-label { font-size: 11.5px; color: var(--muted); margin-bottom: 2px; }
    .kpi-val { font-size: 18px; font-weight: 600; letter-spacing: -0.02em; }
    .tabs {
      display: flex;
      gap: 20px;
      border-bottom: 1px solid var(--line);
      margin-top: 8px;
    }
    .tab {
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      padding: 10px 2px;
      cursor: pointer;
      color: var(--muted);
      font-weight: 500;
    }
    .tab.active { color: var(--fg); border-bottom-color: var(--fg); }
    .toolbar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 14px 0;
      flex-wrap: wrap;
    }
    .toolbar .search { flex: 1 1 240px; max-width: 360px; }
    .chips { display: flex; gap: 6px; flex-wrap: wrap; }
    .chip {
      height: 28px;
      padding: 0 10px;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: transparent;
      color: var(--muted);
      cursor: pointer;
      font-size: 12px;
    }
    .chip.active { background: var(--accent); color: var(--accent-fg); border-color: transparent; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; }
    th, td {
      text-align: left;
      padding: 10px 8px;
      border-bottom: 1px solid var(--line);
      vertical-align: middle;
    }
    th { font-size: 11.5px; color: var(--muted); font-weight: 500; white-space: nowrap; }
    tbody tr { cursor: pointer; }
    tbody tr:hover { background: var(--bg-2); }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .tok-cell { display: flex; align-items: center; gap: 10px; min-width: 210px; }
    .tok-logo {
      width: 26px;
      height: 26px;
      border-radius: 999px;
      background: var(--bg-3);
      object-fit: cover;
      flex-shrink: 0;
    }
    .tok-sym { font-weight: 600; display: flex; align-items: center; gap: 6px; }
    .tok-sub { font-size: 11.5px; color: var(--muted); }
    .muted { color: var(--muted); }
    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .section { padding: 18px 0; border-bottom: 1px solid var(--line); }
    .section h2 { margin: 0 0 10px; font-size: 14px; font-weight: 600; }
    .drawer-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.55);
      z-index: 40;
      display: flex;
      justify-content: flex-end;
    }
    .drawer {
      width: 100%;
      max-width: 560px;
      height: 100%;
      background: var(--bg-2);
      border-left: 1px solid var(--line-strong);
      overflow-y: auto;
      padding: 20px 22px 40px;
    }
    .drawer-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--line);
      margin-bottom: 16px;
    }
    .drawer-head h2 { margin: 0; font-size: 16px; font-weight: 600; }
    .mint-row { display: flex; gap: 8px; }
    .list-checks { display: flex; flex-wrap: wrap; gap: 6px; }
    .list-check {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 9px;
      border-radius: 999px;
      border: 1px solid var(--line-strong);
      font-size: 11.5px;
      cursor: pointer;
      user-select: none;
    }
    .list-check input { margin: 0; }
    .prov-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px 14px;
      padding: 10px 12px;
      background: var(--bg);
      border: 1px solid var(--line);
      border-radius: 10px;
      margin-bottom: 14px;
      font-size: 12px;
    }
    .prov-row { display: flex; justify-content: space-between; gap: 8px; }
    .toast {
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: var(--accent);
      color: var(--accent-fg);
      padding: 9px 14px;
      border-radius: 9px;
      font-size: 12.5px;
      font-weight: 500;
      z-index: 60;
    }
    .pager { display: flex; align-items: center; justify-content: space-between; padding: 14px 0; }
    @media (max-width: 720px) {
      .shell { padding: 14px 14px 48px; }
      .grid-2, .prov-grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <section id="gate" class="gate">
    <form id="gateForm" class="gate-card">
      <h1>Pennysia Token Console</h1>
      <p>Single source of truth for token listings, official links, canonical genesis dates, and multi-source provenance.</p>
      <div class="field">
        <label for="tokenInput">Admin Bearer Token (ADMIN_TOKEN)</label>
        <input id="tokenInput" class="input mono" type="password" autocomplete="off" required placeholder="Paste ADMIN_TOKEN" />
      </div>
      <button id="unlockBtn" type="submit" class="btn btn-primary btn-full">Unlock Console</button>
      <div id="gateErr" class="err"></div>
    </form>
  </section>

  <main id="app" class="shell hidden">
    <header class="topbar">
      <div class="brand">
        <h1>Pennysia Token Console</h1>
        <span id="storageBadge" class="pill">—</span>
        <span id="cacheBadge" class="pill">—</span>
      </div>
      <div class="actions">
        <button id="newTokenBtn" type="button" class="btn btn-primary">+ List Token</button>
        <button id="sweepBtn" type="button" class="btn">Run Sweep</button>
        <button id="refreshBtn" type="button" class="btn">Refresh</button>
        <a href="/" class="btn" target="_blank" rel="noopener noreferrer">Public Directory ↗</a>
        <button id="lockBtn" type="button" class="btn">Lock</button>
      </div>
    </header>

    <section class="kpis">
      <div><div class="kpi-label">Published tokens</div><div id="kpiTotal" class="kpi-val">—</div></div>
      <div><div class="kpi-label">Verified</div><div id="kpiVerified" class="kpi-val">—</div></div>
      <div><div class="kpi-label">Live overrides</div><div id="kpiOverrides" class="kpi-val">—</div></div>
      <div><div class="kpi-label">Blocked mints</div><div id="kpiBlocked" class="kpi-val">—</div></div>
      <div><div class="kpi-label">Active sources</div><div id="kpiSources" class="kpi-val">—</div></div>
      <div><div class="kpi-label">Snapshot updated</div><div id="kpiUpdated" class="kpi-val">—</div></div>
    </section>

    <nav class="tabs" role="tablist">
      <button type="button" class="tab active" data-tab="tokens">Tokens</button>
      <button type="button" class="tab" data-tab="sources">Sources &amp; Derivation</button>
      <button type="button" class="tab" data-tab="overrides">Overrides &amp; Sweeps</button>
    </nav>

    <section id="panelTokens">
      <div class="toolbar">
        <input id="searchInput" class="input search" type="search" placeholder="Search symbol, name, or Solana mint..." />
        <div class="chips" id="statusChips">
          <button type="button" class="chip active" data-filter="all">All</button>
          <button type="button" class="chip" data-filter="override">Overrides</button>
          <button type="button" class="chip" data-filter="verified">Verified</button>
          <button type="button" class="chip" data-filter="listed">Listed</button>
          <button type="button" class="chip" data-filter="flagged">Flagged</button>
        </div>
        <select id="listFilter" class="select" aria-label="Filter by list">
          <option value="all">All lists</option>
        </select>
        <select id="sourceFilter" class="select" aria-label="Filter by source">
          <option value="all">All sources</option>
        </select>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Token</th>
              <th>Status / Tier</th>
              <th>Origin</th>
              <th class="num">Price</th>
              <th class="num">MCap</th>
              <th class="num">Solana Liq</th>
              <th>Genesis / Age</th>
              <th>Sources</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="tokensTbody"></tbody>
        </table>
      </div>
      <div class="pager">
        <span id="pagerInfo" class="muted"></span>
        <div class="actions">
          <button id="prevPageBtn" type="button" class="btn btn-sm">Prev</button>
          <button id="nextPageBtn" type="button" class="btn btn-sm">Next</button>
        </div>
      </div>
    </section>

    <section id="panelSources" class="hidden">
      <div class="section">
        <h2>Connected Upstream Sources</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Source</th>
                <th class="num">Raw records</th>
                <th>Role in Pennysia SSOT</th>
              </tr>
            </thead>
            <tbody id="sourcesTbody"></tbody>
          </table>
        </div>
      </div>
      <div class="section">
        <h2>How Each Field Is Derived (Source of Truth Precedence)</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Field</th>
                <th>Precedence Ladder</th>
                <th>Derivation &amp; Guards</th>
                <th>Persistence</th>
              </tr>
            </thead>
            <tbody id="derivationTbody"></tbody>
          </table>
        </div>
      </div>
      <div class="section">
        <h2>Live Filtration Funnel</h2>
        <div id="funnelGrid" class="prov-grid"></div>
      </div>
    </section>

    <section id="panelOverrides" class="hidden">
      <div class="section">
        <h2>Active Live Overrides (Applied Immediately to tokens.pennysia.com &amp; UPB)</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mint</th>
                <th>Symbol / Name</th>
                <th>Status</th>
                <th>Lists</th>
                <th>Links</th>
                <th>Updated</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="overridesTbody"></tbody>
          </table>
        </div>
      </div>
      <div class="section">
        <h2>Blocked Mints (Kill-Switch)</h2>
        <div id="blockedList" class="chips"></div>
      </div>
      <div class="section">
        <h2>Recent D1 Scheduled Verification Sweeps</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Run time (UTC)</th>
                <th class="num">Discovered</th>
                <th class="num">Evaluated</th>
                <th class="num">Promoted</th>
                <th class="num">Revoked</th>
                <th class="num">RugCheck Rej.</th>
                <th class="num">Duration</th>
              </tr>
            </thead>
            <tbody id="runsTbody"></tbody>
          </table>
        </div>
      </div>
    </section>
  </main>

  <div id="drawerBackdrop" class="drawer-backdrop hidden">
    <div class="drawer" role="dialog" aria-modal="true" aria-label="Token editor">
      <div class="drawer-head">
        <h2 id="drawerTitle">Edit Token</h2>
        <button id="closeDrawerBtn" type="button" class="btn btn-sm">Close</button>
      </div>

      <div id="provenanceWrap" class="hidden">
        <div class="kpi-label">Live field provenance &amp; venue listings</div>
        <div id="provenanceGrid" class="prov-grid"></div>
      </div>

      <form id="editorForm">
        <div class="field">
          <label for="edMint">Solana Mint Address (Base58)</label>
          <div class="mint-row">
            <input id="edMint" class="input mono" required placeholder="e.g. So11111111111111111111111111111111111111112" />
            <button id="inspectBtn" type="button" class="btn">Lookup on-chain</button>
          </div>
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="edStatus">Status</label>
            <select id="edStatus" class="select">
              <option value="verified">verified</option>
              <option value="listed">listed</option>
              <option value="unverified">unverified</option>
              <option value="blocked">blocked (kill-switch)</option>
            </select>
          </div>
          <div class="field">
            <label for="edProgram">Token Program</label>
            <select id="edProgram" class="select">
              <option value="spl-token">spl-token</option>
              <option value="token-2022">token-2022</option>
            </select>
          </div>
          <div class="field">
            <label for="edSymbol">Symbol</label>
            <input id="edSymbol" class="input" placeholder="SOL" />
          </div>
          <div class="field">
            <label for="edName">Name</label>
            <input id="edName" class="input" placeholder="Solana" />
          </div>
          <div class="field">
            <label for="edDecimals">Decimals (0..18)</label>
            <input id="edDecimals" class="input mono" type="number" min="0" max="18" step="1" placeholder="9" />
          </div>
          <div class="field">
            <label for="edGenesis">Canonical Genesis Date (UTC)</label>
            <input id="edGenesis" class="input mono" type="date" />
          </div>
        </div>

        <div class="field">
          <label>Curated Lists / Categories</label>
          <div id="edLists" class="list-checks"></div>
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="edCoingeckoId">CoinGecko Reference ID</label>
            <input id="edCoingeckoId" class="input mono" placeholder="solana" />
          </div>
          <div class="field">
            <label for="edLogoUrl">Logo URL (HTTPS)</label>
            <input id="edLogoUrl" class="input" placeholder="https://..." />
          </div>
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="edWebsite">Official Website</label>
            <input id="edWebsite" class="input" placeholder="https://..." />
          </div>
          <div class="field">
            <label for="edTwitter">X / Twitter</label>
            <input id="edTwitter" class="input" placeholder="https://x.com/..." />
          </div>
          <div class="field">
            <label for="edTelegram">Telegram</label>
            <input id="edTelegram" class="input" placeholder="https://t.me/..." />
          </div>
          <div class="field">
            <label for="edDiscord">Discord</label>
            <input id="edDiscord" class="input" placeholder="https://discord.gg/..." />
          </div>
        </div>

        <div class="field">
          <label for="edGithub">GitHub</label>
          <input id="edGithub" class="input" placeholder="https://github.com/..." />
        </div>

        <div class="field">
          <label for="edNotes">Operator Notes (max 500 chars)</label>
          <textarea id="edNotes" class="textarea" maxlength="500" placeholder="Reason for listing, issuer notes, or verification context..."></textarea>
        </div>

        <div id="editorErr" class="err"></div>

        <div class="actions">
          <button id="saveOverrideBtn" type="submit" class="btn btn-primary">Save Live Override</button>
          <button id="copySeedBtn" type="button" class="btn">Copy curated.json</button>
          <button id="revertOverrideBtn" type="button" class="btn btn-danger hidden">Revert Override</button>
        </div>
      </form>
    </div>
  </div>

  <div id="toast" class="toast hidden"></div>
  <script id="adminListSpecs" type="application/json">${listSpecsJson}</script>
  <script id="adminDerivationData" type="application/json">${derivationJson}</script>
  <script nonce="${escapeHtml(nonce)}">
    (function () {
      const STORAGE_KEY = "pennysia_admin_bearer_v1";
      const LIST_SPECS = JSON.parse(document.getElementById("adminListSpecs").textContent || "[]");
      const DERIVATION = JSON.parse(document.getElementById("adminDerivationData").textContent || "[]");
      const SOURCE_ROLES = {
        pennysia: "Canonical hand-curated seed in data/curated.json (verified mints, links, genesis dates)",
        "kv-override": "Live operator overrides (D1 token_overrides / KV) taking top precedence immediately",
        "tokens.xyz": "Solana Foundation / tokens.xyz curated lists, equities & advisory flags",
        jupiter: "Jupiter Token API v2 verified catalog, Solana liquidity, holders, buy/sell flow & on-chain age",
        sanctum: "Sanctum Liquid Staking Token (LST) registry",
        raydium: "Raydium official mint list and scam/clone blacklist",
        orca: "Orca whitelisted pool tokens",
        backpack: "Backpack Solana & tokenized securities listings",
        sunrise: "Sunrise tokenized equities & RWA gateway listings",
        launchpads: "12-point RPC + RugCheck + sellability auto-verified graduated launchpad tokens",
        coingecko: "Global reference prices, 7D sparklines, global market cap & 24h volume (in-memory only)",
      };

      const state = {
        token: "",
        data: null,
        tab: "tokens",
        filter: "all",
        listFilter: "all",
        sourceFilter: "all",
        query: "",
        page: 0,
        pageSize: 80,
        editingMint: null,
      };

      const $ = (id) => document.getElementById(id);
      const esc = (s) => String(s == null ? "" : s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

      function toast(msg) {
        const el = $("toast");
        el.textContent = msg;
        el.classList.remove("hidden");
        window.clearTimeout(toast._t);
        toast._t = window.setTimeout(() => el.classList.add("hidden"), 2600);
      }

      function fmtUsd(v) {
        if (typeof v !== "number" || !isFinite(v)) return "—";
        if (v >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
        if (v >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
        if (v >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
        if (v >= 1) return "$" + v.toFixed(2);
        return "$" + v.toPrecision(3);
      }

      function fmtDate(ms) {
        if (typeof ms !== "number" || !isFinite(ms) || ms <= 0) return "—";
        return new Date(ms).toISOString().slice(0, 10);
      }

      function shortMint(m) {
        return m && m.length > 10 ? m.slice(0, 4) + "..." + m.slice(-4) : (m || "");
      }

      async function api(path, opts) {
        const res = await fetch(path, {
          ...(opts || {}),
          headers: {
            accept: "application/json",
            authorization: "Bearer " + state.token,
            ...(opts && opts.body ? { "content-type": "application/json" } : {}),
          },
        });
        if (res.status === 404 || res.status === 401) {
          throw new Error("Unauthorized or invalid ADMIN_TOKEN (HTTP " + res.status + ")");
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json.error || (json.details && json.details.join("; ")) || ("HTTP " + res.status));
        }
        return json;
      }

      function initStaticFilters() {
        const lf = $("listFilter");
        for (const spec of LIST_SPECS) {
          const opt = document.createElement("option");
          opt.value = spec.id;
          opt.textContent = spec.label;
          lf.appendChild(opt);
        }
        const edLists = $("edLists");
        edLists.innerHTML = LIST_SPECS.map((s) =>
          '<label class="list-check"><input type="checkbox" name="lists" value="' + esc(s.id) + '" /> ' + esc(s.label) + '</label>'
        ).join("");
        $("derivationTbody").innerHTML = DERIVATION.map((r) =>
          '<tr><td><strong>' + esc(r.field) + '</strong></td><td>' + esc(r.precedence) + '</td><td class="muted">' + esc(r.derivation) + '</td><td class="muted">' + esc(r.storage) + '</td></tr>'
        ).join("");
      }

      async function loadOverview(forceRefresh) {
        const data = await api(forceRefresh ? "/private/v1/admin/overview?refresh=1" : "/private/v1/admin/overview");
        state.data = data;
        $("storageBadge").textContent = "Store: " + data.storageMode;
        $("cacheBadge").textContent = "Cache: " + data.cacheState;
        $("kpiTotal").textContent = String(data.totalCount);
        $("kpiVerified").textContent = String(data.verifiedCount);
        $("kpiOverrides").textContent = String(data.overrides.length);
        $("kpiBlocked").textContent = String(data.blockedMints.length);
        $("kpiSources").textContent = String(data.sourcesActive.length);
        $("kpiUpdated").textContent = fmtDate(data.updatedAt);

        const sf = $("sourceFilter");
        const prevSrc = sf.value;
        sf.innerHTML = '<option value="all">All sources</option>' + data.sourcesActive.map((s) =>
          '<option value="' + esc(s) + '">' + esc(s) + '</option>'
        ).join("");
        if (data.sourcesActive.includes(prevSrc)) sf.value = prevSrc;

        renderTokens();
        renderSources();
        renderOverrides();
      }

      function filteredTokens() {
        if (!state.data) return [];
        const q = state.query.trim().toLowerCase();
        return state.data.tokens.filter((t) => {
          if (state.filter === "override" && !t.hasOverride) return false;
          if (state.filter === "verified" && t.status !== "verified") return false;
          if (state.filter === "listed" && t.status !== "listed") return false;
          if (state.filter === "flagged" && t.advisory !== "flagged") return false;
          if (state.listFilter !== "all" && !(t.lists || []).includes(state.listFilter)) return false;
          if (state.sourceFilter !== "all" && !(t.sources || []).includes(state.sourceFilter)) return false;
          if (!q) return true;
          return (
            t.symbol.toLowerCase().includes(q) ||
            t.name.toLowerCase().includes(q) ||
            t.mint.toLowerCase().includes(q)
          );
        });
      }

      function renderTokens() {
        const list = filteredTokens();
        const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
        if (state.page >= totalPages) state.page = totalPages - 1;
        const start = state.page * state.pageSize;
        const slice = list.slice(start, start + state.pageSize);

        $("tokensTbody").innerHTML = slice.map((t) => {
          const badgeCls = t.advisory === "flagged" ? "pill-warn" : t.status === "verified" ? "pill-pos" : "";
          const logo = t.logoUrl
            ? '<img class="tok-logo" src="' + esc(t.logoUrl) + '" alt="" loading="lazy" />'
            : '<span class="tok-logo"></span>';
          const ovBadge = t.hasOverride ? '<span class="pill pill-warn">override</span>' : "";
          return '<tr data-mint="' + esc(t.mint) + '">'
            + '<td><div class="tok-cell">' + logo + '<div><div class="tok-sym">' + esc(t.symbol) + ' ' + ovBadge + '</div><div class="tok-sub">' + esc(t.name) + ' · <span class="mono">' + esc(shortMint(t.mint)) + '</span></div></div></div></td>'
            + '<td><span class="pill ' + badgeCls + '">' + esc(t.status) + '</span> <span class="muted">' + esc(t.trustTier || "") + '</span></td>'
            + '<td class="muted">' + esc(t.originLabel || t.origin || "—") + '</td>'
            + '<td class="num">' + esc(fmtUsd(t.priceUsd)) + '</td>'
            + '<td class="num">' + esc(fmtUsd(t.marketCapUsd)) + '</td>'
            + '<td class="num">' + esc(fmtUsd(t.liquidityUsd)) + '</td>'
            + '<td class="mono muted">' + esc(fmtDate(t.createdAtMs)) + '</td>'
            + '<td class="muted">' + esc((t.sources || []).slice(0, 3).join(", ")) + ((t.sources || []).length > 3 ? " +" + ((t.sources || []).length - 3) : "") + '</td>'
            + '<td><button type="button" class="btn btn-sm edit-btn" data-mint="' + esc(t.mint) + '">Edit</button></td>'
            + '</tr>';
        }).join("");

        $("pagerInfo").textContent = "Showing " + (list.length === 0 ? 0 : start + 1) + "–" + Math.min(list.length, start + state.pageSize) + " of " + list.length + " tokens";
        $("prevPageBtn").disabled = state.page <= 0;
        $("nextPageBtn").disabled = state.page >= totalPages - 1;
      }

      function renderSources() {
        if (!state.data) return;
        const p = state.data.pipeline || {};
        const counts = p.sourceCounts || {};
        const keys = Array.from(new Set([...Object.keys(counts), ...(state.data.sourcesActive || [])]));
        $("sourcesTbody").innerHTML = keys.map((k) =>
          '<tr><td><strong>' + esc(k) + '</strong></td><td class="num">' + esc(counts[k] != null ? counts[k] : "active") + '</td><td class="muted">' + esc(SOURCE_ROLES[k] || "Upstream venue/registry source") + '</td></tr>'
        ).join("");

        const funnelEntries = [
          ["Raw candidates", p.rawCandidates],
          ["Blocked / kill-switched", p.blocked],
          ["Deprecated excluded", p.deprecatedExcluded],
          ["Impersonations blocked", p.symbolImpersonationsBlocked],
          ["Stale CG prices overridden", p.stalePricesOverridden],
          ["Price divergence warnings", p.priceDivergenceWarnings],
          ["Dust / unpriced pruned", p.dustOrUnpricedPruned],
          ["D1 auto-verified", p.d1AutoVerified],
          ["D1 audited total", p.d1AuditedTotal],
          ["Published total", p.publishedTotal],
        ];
        $("funnelGrid").innerHTML = funnelEntries.map(([k, v]) =>
          '<div class="prov-row"><span class="muted">' + esc(k) + '</span><strong class="mono">' + esc(v != null ? v : "—") + '</strong></div>'
        ).join("");
      }

      function renderOverrides() {
        if (!state.data) return;
        const ovs = state.data.overrides || [];
        $("overridesTbody").innerHTML = ovs.length === 0
          ? '<tr><td colspan="7" class="muted">No active live overrides yet. Click "+ List Token" or edit any token to create one.</td></tr>'
          : ovs.map((o) => {
              const links = [o.website, o.twitter, o.telegram, o.discord, o.github].filter(Boolean).length;
              return '<tr>'
                + '<td class="mono">' + esc(shortMint(o.mint)) + '</td>'
                + '<td><strong>' + esc(o.symbol || "—") + '</strong> <span class="muted">' + esc(o.name || "") + '</span></td>'
                + '<td><span class="pill ' + (o.status === "blocked" ? "pill-neg" : "pill-pos") + '">' + esc(o.status) + '</span></td>'
                + '<td class="muted">' + esc((o.lists || []).join(", ") || "—") + '</td>'
                + '<td class="muted">' + esc(links) + ' links</td>'
                + '<td class="mono muted">' + esc(fmtDate(o.updatedAt)) + '</td>'
                + '<td><button type="button" class="btn btn-sm edit-btn" data-mint="' + esc(o.mint) + '">Edit</button></td>'
                + '</tr>';
            }).join("");

        $("blockedList").innerHTML = (state.data.blockedMints || []).map((m) =>
          '<span class="pill pill-neg mono">' + esc(m) + '</span>'
        ).join("") || '<span class="muted">None</span>';

        const runs = state.data.recentRuns || [];
        $("runsTbody").innerHTML = runs.length === 0
          ? '<tr><td colspan="7" class="muted">No D1 sweep runs recorded yet.</td></tr>'
          : runs.map((r) =>
              '<tr><td class="mono">' + esc(new Date(r.runAt).toISOString().replace("T", " ").slice(0, 19)) + '</td>'
              + '<td class="num">' + esc(r.discoveredCount) + '</td>'
              + '<td class="num">' + esc(r.evaluatedCount) + '</td>'
              + '<td class="num">' + esc(r.promotedCount) + '</td>'
              + '<td class="num">' + esc(r.revokedCount) + '</td>'
              + '<td class="num">' + esc(r.rugcheckRejected) + '</td>'
              + '<td class="num mono">' + esc(r.durationMs) + 'ms</td></tr>'
            ).join("");
      }

      function setListsChecked(lists) {
        const set = new Set(lists || []);
        document.querySelectorAll('#edLists input[name="lists"]').forEach((cb) => {
          cb.checked = set.has(cb.value);
        });
      }

      function openEditor(mint) {
        state.editingMint = mint || null;
        $("editorErr").textContent = "";
        const tok = mint && state.data ? state.data.tokens.find((t) => t.mint === mint) : null;
        const ov = mint && state.data ? state.data.overrides.find((o) => o.mint === mint) : null;

        $("drawerTitle").textContent = tok ? ("Edit " + tok.symbol + " (" + shortMint(tok.mint) + ")") : ov ? ("Edit Override (" + shortMint(ov.mint) + ")") : "List New Token";
        $("edMint").value = mint || "";
        $("edMint").readOnly = Boolean(mint);
        $("edStatus").value = (ov && ov.status) || (tok && tok.status) || "verified";
        $("edProgram").value = (ov && ov.program) || (tok && tok.program) || "spl-token";
        $("edSymbol").value = (ov && ov.symbol) || (tok && tok.symbol) || "";
        $("edName").value = (ov && ov.name) || (tok && tok.name) || "";
        $("edDecimals").value = (ov && ov.decimals != null ? ov.decimals : tok && tok.decimals != null ? tok.decimals : "");
        const genesisMs = (ov && ov.genesisAt != null ? ov.genesisAt : tok && tok.createdAtMs != null ? tok.createdAtMs : null);
        $("edGenesis").value = genesisMs ? new Date(genesisMs).toISOString().slice(0, 10) : "";
        const defaultLists = (ov && ov.lists) || (tok && tok.lists) || (mint ? [] : ["defi"]);
        setListsChecked(defaultLists);
        const isCgLogo = (u) => typeof u === "string" && /^https:\/\/(?:coin-images|assets)\.coingecko\.com\//i.test(u);
        const pickField = (ovKey, fallbackVal) => (ov && Object.prototype.hasOwnProperty.call(ov, ovKey) ? (ov[ovKey] ?? "") : (fallbackVal ?? ""));
        $("edCoingeckoId").value = pickField("coingeckoId", tok && tok.coingeckoId);
        const rawLogo = pickField("logoUrl", tok && tok.logoUrl);
        $("edLogoUrl").value = isCgLogo(rawLogo) ? "" : rawLogo;
        $("edLogoUrl").placeholder = isCgLogo(rawLogo) ? "Live CoinGecko CDN logo (do not persist)" : "https://...";
        $("edWebsite").value = pickField("website", tok && tok.website);
        const soc = (tok && tok.socials) || {};
        $("edTwitter").value = pickField("twitter", soc.twitter);
        $("edTelegram").value = pickField("telegram", soc.telegram);
        $("edDiscord").value = pickField("discord", soc.discord);
        $("edGithub").value = pickField("github", soc.github);
        $("edNotes").value = pickField("notes", tok && tok.notes);
        state.editOverride = ov || null;
        $("revertOverrideBtn").classList.toggle("hidden", !ov);

        if (tok) {
          const prov = tok.provenance || {};
          const rows = [
            ["Price source", prov.price || "—"],
            ["24h% source", prov.change24h || "—"],
            ["MCap source", (prov.marketCap || "—") + (tok.marketCapScope ? " (" + tok.marketCapScope + ")" : "")],
            ["Volume source", (prov.volume24h || "—") + (tok.volumeScope ? " (" + tok.volumeScope + ")" : "")],
            ["Solana DEX vol", fmtUsd(tok.solanaVolume24hUsd)],
            ["Liquidity source", prov.liquidity || "—"],
            ["Holders source", prov.holders || "—"],
            ["Sparkline source", prov.sparkline7d || "—"],
            ["Listed venues", (tok.listedOn || []).join(", ") || "—"],
            ["Risk flags", (tok.riskFlags || []).join(", ") || "none"],
          ];
          $("provenanceGrid").innerHTML = rows.map(([k, v]) =>
            '<div class="prov-row"><span class="muted">' + esc(k) + '</span><span class="mono">' + esc(v) + '</span></div>'
          ).join("");
          $("provenanceWrap").classList.remove("hidden");
        } else {
          $("provenanceWrap").classList.add("hidden");
        }
        $("drawerBackdrop").classList.remove("hidden");
      }

      function buildPayloadFromForm() {
        const mint = $("edMint").value.trim();
        const status = $("edStatus").value;
        const payload = { mint, status };
        const existingOv = state.editOverride || null;
        const notesVal = $("edNotes").value.trim();
        // Emergency kill-switch: submit minimal payload so pre-filled URLs never block a block!
        if (status === "blocked") {
          if (notesVal !== "") payload.notes = notesVal;
          return payload;
        }
        const symbol = $("edSymbol").value.trim();
        const name = $("edName").value.trim();
        const decRaw = $("edDecimals").value.trim();
        const lists = Array.from(document.querySelectorAll('#edLists input[name="lists"]:checked')).map((el) => el.value);
        if (symbol) payload.symbol = symbol;
        if (name) payload.name = name;
        if (decRaw !== "") payload.decimals = parseInt(decRaw, 10);
        payload.program = $("edProgram").value;
        payload.lists = lists.length > 0 ? lists : ["defi"];
        // Only send explicit null when clearing an existing override; never destructively pin blank fields to null!
        const setOpt = (key, id) => {
          const v = $(id).value.trim();
          if (v !== "") {
            payload[key] = v;
          } else if (existingOv && existingOv[key] != null) {
            payload[key] = null;
          }
        };
        setOpt("coingeckoId", "edCoingeckoId");
        setOpt("logoUrl", "edLogoUrl");
        setOpt("website", "edWebsite");
        setOpt("twitter", "edTwitter");
        setOpt("telegram", "edTelegram");
        setOpt("discord", "edDiscord");
        setOpt("github", "edGithub");
        setOpt("notes", "edNotes");
        const gen = $("edGenesis").value.trim();
        if (gen) {
          const parsed = Date.parse(gen + "T00:00:00Z");
          if (isFinite(parsed) && parsed > 0) payload.genesisAt = Math.trunc(parsed);
        } else if (existingOv && existingOv.genesisAt != null) {
          payload.genesisAt = null;
        }
        return payload;
      }

      async function unlock(token) {
        state.token = token.trim();
        $("gateErr").textContent = "";
        $("unlockBtn").disabled = true;
        try {
          await loadOverview();
          window.sessionStorage.setItem(STORAGE_KEY, state.token);
          $("gate").classList.add("hidden");
          $("app").classList.remove("hidden");
        } catch (err) {
          state.token = "";
          window.sessionStorage.removeItem(STORAGE_KEY);
          $("gateErr").textContent = err instanceof Error ? err.message : String(err);
        } finally {
          $("unlockBtn").disabled = false;
        }
      }

      initStaticFilters();

      $("gateForm").addEventListener("submit", (e) => {
        e.preventDefault();
        unlock($("tokenInput").value);
      });

      $("lockBtn").addEventListener("click", () => {
        state.token = "";
        state.data = null;
        window.sessionStorage.removeItem(STORAGE_KEY);
        $("tokenInput").value = "";
        $("app").classList.add("hidden");
        $("gate").classList.remove("hidden");
      });

      $("refreshBtn").addEventListener("click", async () => {
        try { await loadOverview(true); toast("Refreshed live snapshot"); } catch (e) { toast(String(e.message || e)); }
      });

      $("sweepBtn").addEventListener("click", async () => {
        $("sweepBtn").disabled = true;
        try {
          const res = await api("/private/v1/sweep", { method: "POST" });
          await loadOverview();
          toast("Sweep complete: " + (res.sweep && res.sweep.promotedCount || 0) + " promoted, " + (res.sweep && res.sweep.revokedCount || 0) + " revoked");
        } catch (e) {
          toast("Sweep failed: " + (e.message || e));
        } finally {
          $("sweepBtn").disabled = false;
        }
      });

      $("newTokenBtn").addEventListener("click", () => openEditor(null));
      $("closeDrawerBtn").addEventListener("click", () => $("drawerBackdrop").classList.add("hidden"));
      $("drawerBackdrop").addEventListener("click", (e) => {
        if (e.target === $("drawerBackdrop")) $("drawerBackdrop").classList.add("hidden");
      });

      document.querySelectorAll(".tab").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.tab = btn.dataset.tab;
          document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === btn));
          $("panelTokens").classList.toggle("hidden", state.tab !== "tokens");
          $("panelSources").classList.toggle("hidden", state.tab !== "sources");
          $("panelOverrides").classList.toggle("hidden", state.tab !== "overrides");
        });
      });

      $("statusChips").addEventListener("click", (e) => {
        const chip = e.target.closest(".chip");
        if (!chip) return;
        state.filter = chip.dataset.filter;
        state.page = 0;
        $("statusChips").querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === chip));
        renderTokens();
      });

      $("searchInput").addEventListener("input", (e) => {
        state.query = e.target.value;
        state.page = 0;
        renderTokens();
      });
      $("listFilter").addEventListener("change", (e) => { state.listFilter = e.target.value; state.page = 0; renderTokens(); });
      $("sourceFilter").addEventListener("change", (e) => { state.sourceFilter = e.target.value; state.page = 0; renderTokens(); });
      $("prevPageBtn").addEventListener("click", () => { if (state.page > 0) { state.page -= 1; renderTokens(); } });
      $("nextPageBtn").addEventListener("click", () => { state.page += 1; renderTokens(); });

      $("tokensTbody").addEventListener("click", (e) => {
        const row = e.target.closest("tr[data-mint]");
        if (row) openEditor(row.dataset.mint);
      });
      $("overridesTbody").addEventListener("click", (e) => {
        const btn = e.target.closest(".edit-btn");
        if (btn) openEditor(btn.dataset.mint);
      });

      $("inspectBtn").addEventListener("click", async () => {
        const mint = $("edMint").value.trim();
        if (!mint) return;
        $("inspectBtn").disabled = true;
        $("editorErr").textContent = "";
        try {
          const info = await api("/private/v1/admin/inspect?mint=" + encodeURIComponent(mint));
          if (info.symbol && !$("edSymbol").value) $("edSymbol").value = info.symbol;
          if (info.name && !$("edName").value) $("edName").value = info.name;
          if (info.decimals != null) $("edDecimals").value = String(info.decimals);
          if (info.program) $("edProgram").value = info.program;
          if (info.logoUrl && !$("edLogoUrl").value) $("edLogoUrl").value = info.logoUrl;
          if (info.website && !$("edWebsite").value) $("edWebsite").value = info.website;
          if (info.twitter && !$("edTwitter").value) $("edTwitter").value = info.twitter;
          if (info.telegram && !$("edTelegram").value) $("edTelegram").value = info.telegram;
          if (info.createdAtMs && !$("edGenesis").value) {
            $("edGenesis").value = new Date(info.createdAtMs).toISOString().slice(0, 10);
          }
          toast("Loaded on-chain & Jupiter metadata");
        } catch (err) {
          $("editorErr").textContent = err instanceof Error ? err.message : String(err);
        } finally {
          $("inspectBtn").disabled = false;
        }
      });

      $("editorForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        $("editorErr").textContent = "";
        $("saveOverrideBtn").disabled = true;
        try {
          const payload = buildPayloadFromForm();
          await api("/private/v1/overrides", { method: "POST", body: JSON.stringify(payload) });
          await loadOverview();
          $("drawerBackdrop").classList.add("hidden");
          toast("Saved live override for " + (payload.symbol || shortMint(payload.mint)));
        } catch (err) {
          $("editorErr").textContent = err instanceof Error ? err.message : String(err);
        } finally {
          $("saveOverrideBtn").disabled = false;
        }
      });

      $("revertOverrideBtn").addEventListener("click", async () => {
        const mint = $("edMint").value.trim();
        if (!mint) return;
        $("revertOverrideBtn").disabled = true;
        try {
          await api("/private/v1/overrides/" + encodeURIComponent(mint), { method: "DELETE" });
          await loadOverview();
          $("drawerBackdrop").classList.add("hidden");
          toast("Reverted live override");
        } catch (err) {
          $("editorErr").textContent = err instanceof Error ? err.message : String(err);
        } finally {
          $("revertOverrideBtn").disabled = false;
        }
      });

      $("copySeedBtn").addEventListener("click", async () => {
        const payload = buildPayloadFromForm();
        payload.updatedAt = Date.now();
        try {
          await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
          toast("Copied curated.json snippet");
        } catch {
          toast("Clipboard unavailable");
        }
      });

      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (saved) unlock(saved);
    })();
  </script>
</body>
</html>`;
}
