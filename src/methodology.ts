import { createEmptyPipelineStats } from "./filtration.js";
import {
  LAUNCHPAD_SAFETY_THRESHOLDS,
  TRUSTED_SOLANA_LAUNCHPADS,
} from "./sources/launchpads.js";
import {
  DEFAULT_UPB_APP_URL,
  type PennysiaPrivateRegistryPayload,
  type RegistryToken,
} from "./types.js";
import {
  COMMAND_PALETTE_CLIENT_JS,
  computeDuplicateSymbolSet,
  escapeHtml,
  formatInteger,
  PENNYSIA_BRAND_HEAD_LINKS,
  renderCommandPaletteHtml,
  renderHtmlTagOpen,
  renderSiteFooterHtml,
  renderStickyHeaderHtml,
  safeJsonForScript,
  SHARED_THEME_CSS,
  THEME_TOGGLE_CLIENT_JS,
  type ThemePreference,
  toCompactPaletteToken,
} from "./ui-shared.js";

export function buildMethodologyCsp(nonce: string): string {
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "img-src https: data: 'self'",
    "font-src 'self'",
    "connect-src 'none'",
  ].join("; ");
}

export interface RenderMethodologyOptions {
  snapshot: PennysiaPrivateRegistryPayload;
  publicTokens: readonly RegistryToken[];
  nonce: string;
  tradeBaseUrl?: string;
  initialTheme?: ThemePreference | null;
}

export function renderMethodologyHtml(
  options: RenderMethodologyOptions,
): string {
  const { snapshot, publicTokens, nonce } = options;
  const tradeBaseUrl = options.tradeBaseUrl ?? DEFAULT_UPB_APP_URL;
  const pipe = snapshot.pipeline ?? createEmptyPipelineStats();
  const activeSet = new Set(snapshot.sourcesActive);

  const dupSymbols = computeDuplicateSymbolSet(publicTokens);
  const paletteTokens = publicTokens.map((t) =>
    toCompactPaletteToken(t, dupSymbols),
  );
  const paletteJson = safeJsonForScript(paletteTokens);

  const updatedLabel =
    snapshot.updatedAt > 0
      ? new Date(snapshot.updatedAt).toISOString().replace("T", " ").slice(0, 16) +
        " UTC"
      : "Live";

  const sourceRows = [
    {
      id: "pennysia",
      name: "Pennysia Curated Seed",
      role: "Governance & Core",
      trust: "RPC-verified institutional & core Solana mints pinned in git",
      count: pipe.sourceCounts.pennysia ?? 0,
      live: true,
    },
    {
      id: "tokens.xyz",
      name: "Solana Foundation (tokens.xyz)",
      role: "Admission",
      trust: "Official Solana curated lists, tokenized equities & operator advisories",
      count: pipe.sourceCounts["tokens.xyz"] ?? 0,
      live: activeSet.has("tokens.xyz"),
    },
    {
      id: "jupiter",
      name: "Jupiter Verified v2",
      role: "Admission",
      trust: "Verified mints, on-chain liquidity, holder counts, authority flags & organic score",
      count: pipe.sourceCounts.jupiter ?? 0,
      live: activeSet.has("jupiter"),
    },
    {
      id: "sanctum",
      name: "Sanctum Verified LSTs",
      role: "Admission",
      trust: "Canonical Solana liquid staking token registry with stake pool metadata",
      count: pipe.sourceCounts.sanctum ?? 0,
      live: activeSet.has("sanctum"),
    },
    {
      id: "raydium",
      name: "Raydium Official Mint List",
      role: "Admission & Blocklist",
      trust: "Raydium curated Solana mint list plus official scam/unsafe blacklist",
      count: pipe.sourceCounts.raydium ?? 0,
      live: activeSet.has("raydium"),
    },
    {
      id: "orca",
      name: "Orca Whitelisted Registry",
      role: "Corroboration",
      trust: "Independent Orca Whirlpool whitelist corroboration (excludes LP receipt tokens)",
      count: pipe.sourceCounts.orca ?? 0,
      live: activeSet.has("orca"),
    },
    {
      id: "launchpads",
      name: "Audited Solana Launchpads & Direct Venues",
      role: "Zero-Trust Gate",
      trust: "Direct PumpSwap, Raydium LaunchLab, Meteora DAMM v2, DexScreener & Jupiter feeds passing Solana RPC + RugCheck + anti-rug gates",
      count: pipe.sourceCounts.launchpads ?? 0,
      live:
        activeSet.has("launchpads") ||
        activeSet.has("pumpswap") ||
        activeSet.has("raydium-launchlab") ||
        activeSet.has("meteora") ||
        pipe.launchpadEvaluated > 0,
    },
    {
      id: "rugcheck",
      name: "RugCheck On-Chain Safety Engine",
      role: "Independent Audit",
      trust: "Cross-checks normalized risk score (<= 45/100), LP lock/burn %, sniper holder correlation & danger flags for single-venue & launchpad tokens",
      count: pipe.rugcheckEvaluated ?? 0,
      live: (pipe.rugcheckEvaluated ?? 0) > 0 || activeSet.has("dexscreener"),
    },
    {
      id: "coingecko",
      name: "CoinGecko & Jupiter Datapi",
      role: "Enrichment Only",
      trust: "Market caps, supplies, 7D sparklines & hourly on-chain candles (never auto-lists, never persisted to disk/D1)",
      count: pipe.sourceCounts.coingecko ?? 0,
      live: activeSet.has("coingecko"),
    },
  ];

  const sourceRowsHtml = sourceRows
    .map(
      (s) => `<tr>
        <td>
          <div class="m-src-name">${escapeHtml(s.name)}</div>
          <div class="m-src-desc">${escapeHtml(s.trust)}</div>
        </td>
        <td><span class="m-role-pill">${escapeHtml(s.role)}</span></td>
        <td class="col-num tnum">${s.count > 0 ? escapeHtml(formatInteger(s.count)) : "&mdash;"}</td>
        <td class="col-num"><span class="m-status-pill ${s.live ? "m-status-live" : "m-status-idle"}">${s.live ? "Active" : "Standby"}</span></td>
      </tr>`,
    )
    .join("\n");

  const launchpadBadgesHtml = TRUSTED_SOLANA_LAUNCHPADS.map(
    (lp) => `<div class="m-lp-chip">
      <span class="m-lp-name">${escapeHtml(lp.label)}</span>
      <span class="m-lp-dex">${escapeHtml(lp.migrationDex)}</span>
    </div>`,
  ).join("\n");

  const totalPruned =
    pipe.blocked +
    pipe.deprecatedExcluded +
    pipe.symbolImpersonationsBlocked +
    pipe.dustOrUnpricedPruned;

  const rejectionEntries = Object.entries(pipe.launchpadRejectionReasons).sort(
    (a, b) => b[1] - a[1],
  );
  const lpRejectionNote =
    pipe.launchpadEvaluated > 0
      ? `Live snapshot evaluated ${formatInteger(pipe.launchpadEvaluated)} launchpad & venue candidates: ${formatInteger(pipe.launchpadAdmitted)} passed (${formatInteger(pipe.singleVenuePromoted ?? 0)} single-venue RPC+RugCheck, ${formatInteger(pipe.d1AutoVerified ?? 0)} persisted D1), ${formatInteger(pipe.launchpadRejected)} rejected (${formatInteger(pipe.rugcheckRejected ?? 0)} blocked by RugCheck)${
          rejectionEntries.length > 0
            ? ` — top reasons: ${rejectionEntries
                .slice(0, 4)
                .map(([r, c]) => `${r.replace(/_/g, " ")}: ${c}`)
                .join(", ")}`
            : ""
        }.`
      : "Fail-closed: launchpad & single-venue candidates are only admitted when live Solana Mainnet RPC + RugCheck + DEX sellability verification succeed.";

  return `<!DOCTYPE html>
${renderHtmlTagOpen(options.initialTheme)}
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>How It Works — Pennysia Tokens</title>
  <meta name="description" content="How Pennysia Tokens verifies, filters, and continuously audits Solana tokens across 8 independent sources, Solana Mainnet RPC Token-2022 checks, and 12-point launchpad anti-rug gates." />
  <meta property="og:title" content="How It Works — Pennysia Tokens" />
  <meta property="og:description" content="Zero-trust automated Solana token filtration framework, Token-2022 honeypot protection, and live pipeline telemetry." />
  <meta property="og:type" content="website" />
  ${PENNYSIA_BRAND_HEAD_LINKS}
  <style nonce="${nonce}">
    ${SHARED_THEME_CSS}

    .m-hero {
      padding: 36px 0 24px;
    }

    .m-breadcrumb {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      color: var(--text-low);
      margin-bottom: 14px;
    }

    .m-breadcrumb a {
      color: var(--text-medium);
      text-decoration: none;
    }
    .m-breadcrumb a:hover { color: var(--text-extra-high); }

    .m-title {
      margin: 0 0 10px;
      font-size: 32px;
      font-weight: 600;
      letter-spacing: -0.025em;
      line-height: 1.15;
      color: var(--text-extra-high);
    }

    .m-lead {
      margin: 0;
      max-width: 760px;
      font-size: 15px;
      line-height: 1.6;
      color: var(--text-medium);
    }

    .m-meta-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin-top: 16px;
      font-size: 12.5px;
      color: var(--text-low);
    }

    .m-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 26px;
      padding: 0 10px;
      border-radius: 9999px;
      background: var(--card);
      border: 1px solid var(--border-light);
      color: var(--text-high);
      font-size: 12px;
      font-weight: 500;
    }

    .m-dot-ok {
      width: 7px;
      height: 7px;
      border-radius: 9999px;
      background: var(--pos);
      display: inline-block;
    }

    .m-section {
      margin-top: 34px;
    }

    .m-section-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 14px;
    }

    .m-h2 {
      margin: 0;
      font-size: 20px;
      font-weight: 600;
      letter-spacing: -0.02em;
      color: var(--text-extra-high);
    }

    .m-sub {
      font-size: 13px;
      color: var(--text-low);
    }

    /* Live Funnel Cards */
    .m-funnel-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
    }

    .m-stat-card {
      padding: 16px 18px;
      border-radius: 14px;
      border: 1px solid var(--border-light);
      background: var(--card);
    }

    .m-stat-label {
      font-size: 12px;
      font-weight: 500;
      color: var(--text-low);
      margin-bottom: 6px;
    }

    .m-stat-val {
      font-size: 24px;
      font-weight: 600;
      letter-spacing: -0.02em;
      color: var(--text-extra-high);
    }

    .m-stat-val-pos { color: var(--pos); }
    .m-stat-val-warn { color: var(--warn); }

    .m-stat-sub {
      margin-top: 4px;
      font-size: 12px;
      color: var(--text-low);
      line-height: 1.4;
    }

    /* Trust Tier Strip */
    .m-tier-grid {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 10px;
      margin-top: 12px;
    }

    .m-tier-card {
      padding: 12px 14px;
      border-radius: 12px;
      border: 1px solid var(--border-light);
      background: var(--surface);
    }

    .m-tier-name {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-high);
    }

    .m-tier-count {
      font-size: 18px;
      font-weight: 600;
      margin: 4px 0 2px;
      color: var(--text-extra-high);
    }

    .m-tier-desc {
      font-size: 11.5px;
      color: var(--text-low);
      line-height: 1.35;
    }

    /* 6-Stage Pipeline Grid */
    .m-stage-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }

    .m-stage-card {
      padding: 18px 20px;
      border-radius: 14px;
      border: 1px solid var(--border-light);
      background: var(--card);
    }

    .m-stage-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
    }

    .m-stage-num {
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 9999px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      color: var(--text-medium);
    }

    .m-stage-title {
      margin: 0 0 6px;
      font-size: 15.5px;
      font-weight: 600;
      color: var(--text-extra-high);
    }

    .m-stage-body {
      margin: 0;
      font-size: 13.5px;
      line-height: 1.55;
      color: var(--text-medium);
    }

    .m-stage-metric {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid var(--border-light);
      font-size: 12px;
      font-family: var(--font-mono);
      color: var(--text-low);
    }

    /* Tables */
    .m-table-card {
      border-radius: 14px;
      border: 1px solid var(--border-light);
      background: var(--card);
      overflow: hidden;
    }

    .m-table-scroll {
      width: 100%;
      overflow-x: auto;
    }

    .m-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    .m-table thead th {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--muted-head);
      padding: 11px 16px;
      border-bottom: 1px solid var(--border-light);
      background: var(--surface);
      white-space: nowrap;
    }

    .m-table tbody tr {
      border-bottom: 1px solid var(--border-light);
    }
    .m-table tbody tr:last-child { border-bottom: none; }

    .m-table td {
      padding: 13px 16px;
      font-size: 13.5px;
      color: var(--text-high);
      vertical-align: middle;
    }

    .m-table th.col-num,
    .m-table td.col-num {
      text-align: right;
      white-space: nowrap;
    }

    .m-src-name {
      font-weight: 600;
      color: var(--text-extra-high);
    }

    .m-src-desc {
      font-size: 12.5px;
      color: var(--text-low);
      margin-top: 2px;
    }

    .m-role-pill {
      display: inline-flex;
      align-items: center;
      height: 22px;
      padding: 0 9px;
      border-radius: 9999px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      font-size: 11.5px;
      font-weight: 500;
      color: var(--text-medium);
      white-space: nowrap;
    }

    .m-status-pill {
      display: inline-flex;
      align-items: center;
      height: 22px;
      padding: 0 9px;
      border-radius: 9999px;
      font-size: 11.5px;
      font-weight: 600;
    }

    .m-status-live {
      background: var(--pos-bg);
      color: var(--pos);
    }

    .m-status-idle {
      background: var(--surface);
      color: var(--text-low);
    }

    /* Launchpad Anti-Rug Box */
    .m-lp-box {
      padding: 20px 22px;
      border-radius: 14px;
      border: 1px solid var(--border-light);
      background: var(--card);
    }

    .m-lp-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 14px 0 18px;
    }

    .m-lp-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 11px;
      border-radius: 10px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      font-size: 12.5px;
    }

    .m-lp-name {
      font-weight: 600;
      color: var(--text-extra-high);
    }

    .m-lp-dex {
      color: var(--text-low);
      font-size: 11.5px;
    }

    .m-gate-list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px 20px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .m-gate-list li {
      font-size: 13px;
      line-height: 1.5;
      color: var(--text-medium);
      padding-left: 16px;
      position: relative;
    }

    .m-gate-list li::before {
      content: "";
      position: absolute;
      left: 0;
      top: 7px;
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      background: var(--pos);
    }

    .m-gate-list strong {
      color: var(--text-extra-high);
      font-weight: 600;
    }

    .m-lp-live-note {
      margin-top: 16px;
      padding: 10px 14px;
      border-radius: 10px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      font-size: 12.5px;
      color: var(--text-medium);
      font-family: var(--font-mono);
    }

    @media (max-width: 920px) {
      .m-funnel-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .m-tier-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .m-stage-grid { grid-template-columns: 1fr; }
      .m-gate-list { grid-template-columns: 1fr; }
    }

    @media (max-width: 600px) {
      .m-hero { padding: 24px 0 18px; }
      .m-title { font-size: 24px; }
      .m-funnel-grid { grid-template-columns: 1fr 1fr; gap: 10px; }
      .m-tier-grid { grid-template-columns: 1fr; }
      .m-stat-val { font-size: 20px; }
      .m-table td, .m-table thead th { padding: 10px 12px; font-size: 12.5px; }
    }
  </style>
</head>
<body>
  ${renderStickyHeaderHtml(tradeBaseUrl)}

  <div class="page-shell">
    <section class="m-hero">
      <nav class="m-breadcrumb" aria-label="Breadcrumb">
        <a href="/">Tokens</a>
        <span aria-hidden="true">&rsaquo;</span>
        <span>How It Works</span>
      </nav>
      <h1 class="m-title">Zero-Trust Solana Token Filtration Framework</h1>
      <p class="m-lead">
        Pennysia Tokens treats every external API, token list, and launchpad as untrusted input.
        Every asset published here and routed in Pennysia Prime Broker passes an automated 6-stage
        filtration pipeline backed by multi-source corroboration, direct Solana Mainnet RPC
        Token-2022 inspection, and strict fail-closed anti-spoofing rules.
      </p>
      <div class="m-meta-bar">
        <span class="m-pill"><span class="m-dot-ok" aria-hidden="true"></span> ${escapeHtml(String(snapshot.sourcesActive.length))} Active Sources</span>
        <span class="m-pill tnum">${escapeHtml(formatInteger(pipe.publishedTotal || snapshot.totalCount))} Published Tokens</span>
        <span class="m-pill tnum">${escapeHtml(formatInteger(snapshot.blockedMints.length))} Permanently Blocked</span>
        <span>Snapshot updated: ${escapeHtml(updatedLabel)}</span>
      </div>
    </section>

    <section class="m-section" aria-label="Live filtration funnel">
      <div class="m-section-head">
        <h2 class="m-h2">Live Filtration Funnel</h2>
        <span class="m-sub">Real counters from the current in-memory edge snapshot</span>
      </div>
      <div class="m-funnel-grid">
        <div class="m-stat-card">
          <div class="m-stat-label">Raw Candidates Evaluated</div>
          <div class="m-stat-val tnum">${escapeHtml(formatInteger(pipe.rawCandidates))}</div>
          <div class="m-stat-sub">Distinct Solana mints across admission feeds</div>
        </div>
        <div class="m-stat-card">
          <div class="m-stat-label">Blocked or Pruned</div>
          <div class="m-stat-val m-stat-val-warn tnum">${escapeHtml(formatInteger(totalPruned + pipe.launchpadRejected))}</div>
          <div class="m-stat-sub">${escapeHtml(formatInteger(pipe.blocked))} blocked &middot; ${escapeHtml(formatInteger(pipe.symbolImpersonationsBlocked))} impersonators &middot; ${escapeHtml(formatInteger(pipe.dustOrUnpricedPruned + pipe.deprecatedExcluded))} dust/deprecated</div>
        </div>
        <div class="m-stat-card">
          <div class="m-stat-label">Published to Directory</div>
          <div class="m-stat-val m-stat-val-pos tnum">${escapeHtml(formatInteger(pipe.publishedTotal))}</div>
          <div class="m-stat-sub">${escapeHtml(formatInteger(snapshot.verifiedCount))} verified &middot; zero synthetic prices</div>
        </div>
        <div class="m-stat-card">
          <div class="m-stat-label">Stale Feeds Corrected</div>
          <div class="m-stat-val tnum">${escapeHtml(formatInteger(pipe.stalePricesOverridden))}</div>
          <div class="m-stat-sub">${escapeHtml(formatInteger(pipe.priceDivergenceWarnings))} live cross-source divergence alerts (&gt;15%)</div>
        </div>
      </div>

      <div class="m-tier-grid">
        <div class="m-tier-card">
          <div class="m-tier-name">Core Curated</div>
          <div class="m-tier-count tnum">${escapeHtml(formatInteger(pipe.tierCounts["core-curated"]))}</div>
          <div class="m-tier-desc">Pinned in git &amp; verified daily on Solana RPC</div>
        </div>
        <div class="m-tier-card">
          <div class="m-tier-name">Multi-Source Verified</div>
          <div class="m-tier-count tnum">${escapeHtml(formatInteger(pipe.tierCounts["multi-source"]))}</div>
          <div class="m-tier-desc">Corroborated by &ge;2 independent Solana registries</div>
        </div>
        <div class="m-tier-card">
          <div class="m-tier-name">Active Verified</div>
          <div class="m-tier-count tnum">${escapeHtml(formatInteger(pipe.tierCounts["active-verified"]))}</div>
          <div class="m-tier-desc">1 registry + passed liquidity, logo &amp; anti-spoof gates</div>
        </div>
        <div class="m-tier-card">
          <div class="m-tier-name">Launchpad Graduated</div>
          <div class="m-tier-count tnum">${escapeHtml(formatInteger(pipe.tierCounts["launchpad-graduated"]))}</div>
          <div class="m-tier-desc">Passed all 12 anti-rug &amp; Solana RPC gates</div>
        </div>
        <div class="m-tier-card">
          <div class="m-tier-name">Advisory / Caution</div>
          <div class="m-tier-count tnum">${escapeHtml(formatInteger(pipe.tierCounts.flagged))}</div>
          <div class="m-tier-desc">Downgraded to listed with visible warning banner</div>
        </div>
      </div>
    </section>

    <section class="m-section" aria-label="Connected token sources">
      <div class="m-section-head">
        <h2 class="m-h2">Independent Source Matrix</h2>
        <span class="m-sub">Admission sources propose &amp; corroborate; enrichment sources never auto-list</span>
      </div>
      <div class="m-table-card">
        <div class="m-table-scroll">
          <table class="m-table">
            <thead>
              <tr>
                <th>Source</th>
                <th>Role</th>
                <th class="col-num">Observed Mints</th>
                <th class="col-num">Status</th>
              </tr>
            </thead>
            <tbody>
              ${sourceRowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section class="m-section" aria-label="6-stage automated filtration pipeline">
      <div class="m-section-head">
        <h2 class="m-h2">How We Prevent Lies &amp; Spoofing (6-Stage Pipeline)</h2>
        <span class="m-sub">Every check fails closed &mdash; missing data is never guessed</span>
      </div>
      <div class="m-stage-grid">
        <article class="m-stage-card">
          <div class="m-stage-top"><span class="m-stage-num">STAGE 01</span></div>
          <h3 class="m-stage-title">Hard Blocklist &amp; Emergency Kill-Switch</h3>
          <p class="m-stage-body">
            Blocked mints always win regardless of external APIs. Permanent insolvency and exploit
            blocks live in git (<code>data/blocked.json</code>), combined with Raydium's official
            blacklist and instant Cloudflare KV operator blocks.
          </p>
          <div class="m-stage-metric">Blocked this snapshot: ${escapeHtml(formatInteger(pipe.blocked))} &middot; Permanent list: ${escapeHtml(formatInteger(snapshot.blockedMints.length))}</div>
        </article>

        <article class="m-stage-card">
          <div class="m-stage-top"><span class="m-stage-num">STAGE 02</span></div>
          <h3 class="m-stage-title">Solana Mainnet RPC Ground Truth</h3>
          <p class="m-stage-body">
            Third-party APIs can be stale or spoofed; Solana consensus cannot. We call
            <code>getMultipleAccounts</code> directly on Mainnet RPC to inspect real decimals,
            mint/freeze authorities, and dangerous Token-2022 extensions
            (<code>PermanentDelegate</code>, <code>TransferHook</code>, mutable <code>TransferFeeConfig</code>,
            <code>Pausable</code>, <code>NonTransferable</code>, and <code>DefaultAccountState=Frozen</code>).
          </p>
          <div class="m-stage-metric">Fail-closed: unverified Token-2022 launchpad mints are rejected</div>
        </article>

        <article class="m-stage-card">
          <div class="m-stage-top"><span class="m-stage-num">STAGE 03</span></div>
          <h3 class="m-stage-title">Protected Symbol Impersonation Guard</h3>
          <p class="m-stage-body">
            Canonical blue-chip tickers (SOL, USDC, USDT, WBTC, JUP, BONK, NVDAx, etc.) are
            protected against ticker spoofing. Single-source or launchpad tokens reusing a protected
            symbol with an uncorroborated mint are automatically rejected.
          </p>
          <div class="m-stage-metric">Impersonators blocked: ${escapeHtml(formatInteger(pipe.symbolImpersonationsBlocked))}</div>
        </article>

        <article class="m-stage-card">
          <div class="m-stage-top"><span class="m-stage-num">STAGE 04</span></div>
          <h3 class="m-stage-title">Anti-Spoofing &amp; Wash-Trading Gates</h3>
          <p class="m-stage-body">
            Uncorroborated pre-minted market caps (&gt;$100M with &lt;$50K volume), artificial wash
            volume (&gt;50&times; market cap above $100M), and dust-pool tokenized equity shells
            (&lt;$1K liquidity) are stripped to <code>null</code> or pruned entirely before publication.
          </p>
          <div class="m-stage-metric">Dust / unpriced / deprecated pruned: ${escapeHtml(formatInteger(pipe.dustOrUnpricedPruned + pipe.deprecatedExcluded))}</div>
        </article>

        <article class="m-stage-card">
          <div class="m-stage-top"><span class="m-stage-num">STAGE 05</span></div>
          <h3 class="m-stage-title">Cross-Source Price Consensus &amp; Zero Synthetic Data</h3>
          <p class="m-stage-body">
            We compare off-chain CoinGecko feeds against live liquid Solana DEX prices. When an
            off-chain feed has no active sparkline and diverges &gt;20% from liquid on-chain pools,
            we automatically fail over to the live on-chain price and chart. Missing metrics stay
            <code>&mdash;</code> and are never synthesized.
          </p>
          <div class="m-stage-metric">Stale feeds overridden: ${escapeHtml(formatInteger(pipe.stalePricesOverridden))} &middot; Live &gt;15% alerts: ${escapeHtml(formatInteger(pipe.priceDivergenceWarnings))}</div>
        </article>

        <article class="m-stage-card">
          <div class="m-stage-top"><span class="m-stage-num">STAGE 06</span></div>
          <h3 class="m-stage-title">Multi-Source Corroboration &amp; Trust Tiers</h3>
          <p class="m-stage-body">
            Every published token carries its exact provenance (sources matched) and a deterministic
            trust tier. Flagged advisories are automatically downgraded from <code>verified</code> to
            <code>listed</code> and display a high-visibility caution banner on their detail page.
          </p>
          <div class="m-stage-metric">Multi-source corroborated: ${escapeHtml(formatInteger(pipe.tierCounts["multi-source"] + pipe.tierCounts["core-curated"]))} tokens</div>
        </article>
      </div>
    </section>

    <section class="m-section" aria-label="Solana launchpad anti-rug and anti-honeypot framework">
      <div class="m-section-head">
        <h2 class="m-h2">Solana Launchpad Safety &amp; Anti-Honeypot Gates</h2>
        <span class="m-sub">Multi-feed daily discovery + strict program allowlist + 12 mandatory fail-closed checks</span>
      </div>
      <div class="m-lp-box">
        <p class="m-stage-body">
          Permissionless launchpads generate thousands of tokens daily, and legitimate breakout assets
          often trade exclusively on a single venue (such as PumpSwap or Raydium LaunchLab) long before
          traditional registries list them. Pennysia unifies discovery across <strong>Jupiter v2</strong>,
          <strong>PumpSwap</strong>, <strong>Raydium LaunchLab &amp; Pools</strong>, <strong>Meteora DAMM v2</strong>,
          <strong>DexScreener</strong>, and <strong>GeckoTerminal</strong>, restricts admission to
          <strong>${TRUSTED_SOLANA_LAUNCHPADS.length} audited Solana launchpads</strong>, and auto-verifies
          both Jupiter-scored and single-venue tokens only when they pass every mandatory gate below:
        </p>
        <div class="m-lp-chips">
          ${launchpadBadgesHtml}
        </div>
        <ul class="m-gate-list">
          <li><strong>Allowlisted launchpad program:</strong> Rejects unknown or unverified custom bonding-curve contracts.</li>
          <li><strong>Graduated DEX pool required:</strong> Never admits ungraduated bonding-curve tokens.</li>
          <li><strong>Minimum survival age (&ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.minAgeHours}h):</strong> Eliminates instant pump-and-dump launches.</li>
          <li><strong>Authorities revoked:</strong> Both <code>mintAuthority</code> and <code>freezeAuthority</code> must be permanently revoked.</li>
          <li><strong>Universal Solana Mainnet RPC audit (SPL + Token-2022):</strong> Verifies initialized state, revoked authorities, and blocks <code>PermanentDelegate</code>, active <code>TransferHook</code> or hook authority, mutable or non-zero <code>TransferFeeConfig</code>, <code>Pausable</code>, <code>NonTransferable</code>, and <code>MintCloseAuthority</code>. Fails closed if RPC is unreachable.</li>
          <li><strong>Liquidity floor (&ge; $${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.minLiquidityUsd)}):</strong> Ensures real tradeable DEX depth.</li>
          <li><strong>Holder floor (&ge; ${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.minHolders)}):</strong> Blocks single-cluster wallets and micro-cap shells.</li>
          <li><strong>Organic score (&ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicScore}) &amp; real organic 24h volume (&ge; $${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicVolume24hUsd)}):</strong> Filters out bot wash-trading.</li>
          <li><strong>Two-sided honeypot sellability (&ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.minSells24h} sells &amp; &ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.minTraders24h} active traders/24h):</strong> Proves users can actively sell on-chain and blocks buy-only honeypots.</li>
          <li><strong>Concentration caps:</strong> Top-10 holders must be &le; ${LAUNCHPAD_SAFETY_THRESHOLDS.maxTopHoldersPct}% and creator wallet &le; ${LAUNCHPAD_SAFETY_THRESHOLDS.maxDevBalancePct}% of supply.</li>
          <li><strong>Serial rugger / spam-deployer guard:</strong> Rejects deployers with &ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.serialDeployerMinMints} mints and &lt; 5% graduation ratio.</li>
          <li><strong>Independent RugCheck &amp; LP-lock audit:</strong> Rejects any <code>danger</code> risk, normalized risk score &gt; 45/100, or bundled sniper rings (<code>High holder correlation</code>). Single-venue tokens not yet scored by Jupiter must pass live Solana RPC + RugCheck + &ge; $${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinLiquidityUsd)} liquidity + &ge; $${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinVolume24hUsd)} volume + &ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinSells24h} balanced two-sided trades.</li>
          <li><strong>Symbol impersonation &amp; transparent risk flags:</strong> Cannot reuse a protected blue-chip ticker; passing assets publish with unified platform/venue badges and full live parameter flags surfaced on their token page.</li>
        </ul>
        <div class="m-lp-live-note">${escapeHtml(lpRejectionNote)}</div>
      </div>
    </section>

    <section class="m-section" aria-label="Automated re-verification cadence">
      <div class="m-section-head">
        <h2 class="m-h2">Automated Re-Verification Cadence</h2>
        <span class="m-sub">Continuous multi-timescale monitoring without storing CoinGecko data</span>
      </div>
      <div class="m-table-card">
        <div class="m-table-scroll">
          <table class="m-table">
            <thead>
              <tr>
                <th>Cadence</th>
                <th>Layer</th>
                <th>What Is Re-Checked</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="tnum"><strong>Every 3 minutes</strong></td>
                <td><span class="m-role-pill">Edge SWR Cache</span></td>
                <td>Re-fetches all upstream admission &amp; market feeds, re-runs all 6 filtration stages, updates live prices and funnel counters (in-memory only).</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Every 10 minutes</strong></td>
                <td><span class="m-role-pill">Cloudflare Cron + D1</span></td>
                <td>Incrementally ingests active tokens across PumpSwap, Raydium LaunchLab, Meteora, DexScreener &amp; Jupiter, auto-verifies passing mints via Solana RPC + RugCheck, and automatically revokes stale or rugged entries (zero CoinGecko data stored).</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Every 15 minutes</strong></td>
                <td><span class="m-role-pill">On-Chain Charts</span></td>
                <td>Refreshes real 7-day hourly on-chain DEX closes from Jupiter Datapi for active tokens lacking CoinGecko sparklines.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Every 30 minutes</strong></td>
                <td><span class="m-role-pill">Solana RPC Cache</span></td>
                <td>Re-inspects Token-2022 launchpad mint accounts on Solana Mainnet RPC for sleeper authorities or extension changes.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>On-Demand</strong></td>
                <td><span class="m-role-pill">Token Detail Page</span></td>
                <td>Fetches live GeckoTerminal Solana pool depth, CoinGecko project profile, and on-demand 7D on-chain sparklines when inspecting any mint.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Daily (06:00 UTC)</strong></td>
                <td><span class="m-role-pill">GitHub Actions CI</span></td>
                <td>Verifies all ${escapeHtml(formatInteger(pipe.sourceCounts.pennysia ?? 0))} curated core mints on Solana Mainnet RPC (decimals, program, Token-2022 extensions) and checks HTTP-200 reachability of every logo URL.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Instant (&lt; 5 sec)</strong></td>
                <td><span class="m-role-pill">KV Kill-Switch</span></td>
                <td>Operators can block a compromised or exploited mint immediately via authenticated override API without waiting for a code deploy.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  </div>

  ${renderSiteFooterHtml(tradeBaseUrl)}
  ${renderCommandPaletteHtml()}

  <script id="palette-data" type="application/json" nonce="${nonce}">${paletteJson}</script>
  <script nonce="${nonce}">
    (function () {
      ${THEME_TOGGLE_CLIENT_JS}
      initThemeToggle();
      const rawPalette = document.getElementById("palette-data");
      const paletteTokens = rawPalette ? JSON.parse(rawPalette.textContent || "[]") : [];
      ${COMMAND_PALETTE_CLIENT_JS}
      initCommandPalette(paletteTokens);
    })();
  </script>
</body>
</html>`;
}
