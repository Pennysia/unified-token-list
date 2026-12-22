import { createEmptyPipelineStats } from "./filtration.js";
import {
  LAUNCHPAD_SAFETY_THRESHOLDS,
  TRUSTED_SOLANA_LAUNCHPADS,
} from "./sources/launchpads.js";
import { RUGCHECK_MAX_SAFE_RISK_SCORE } from "./sources/rugcheck.js";
import {
  type PennysiaPrivateRegistryPayload,
  type RegistryToken,
  resolveUpbAppUrl,
} from "./types.js";
import {
  buildBrandLogoIndex,
  buildStrictCsp,
  COMMAND_PALETTE_CLIENT_JS,
  computeDuplicateSymbolSet,
  escapeHtml,
  formatInteger,
  PENNYSIA_BRAND_HEAD_LINKS,
  renderBrandLogoHtml,
  renderCommandPaletteHtml,
  renderHtmlTagOpen,
  renderSeoHeadMeta,
  renderSiteFooterHtml,
  renderStickyHeaderHtml,
  safeJsonForScript,
  SHARED_THEME_CSS,
  THEME_TOGGLE_CLIENT_JS,
  type ThemePreference,
  toCompactPaletteToken,
} from "./ui-shared.js";

export function buildMethodologyCsp(nonce: string): string {
  return buildStrictCsp(nonce, { connectSrc: "'self'" });
}

export interface RenderMethodologyOptions {
  snapshot: PennysiaPrivateRegistryPayload;
  publicTokens: readonly RegistryToken[];
  nonce: string;
  tickToken?: string;
  tradeBaseUrl?: string;
  siteOrigin?: string;
  initialTheme?: ThemePreference | null;
}

function buildPipelineDiagramSvg(sourceCount: number): string {
  return `<svg class="doc-diagram-svg" viewBox="0 0 820 186" width="820" height="186" fill="none" role="img" aria-label="Pennysia token verification pipeline architecture">
  <defs>
    <marker id="doc-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="var(--text-low)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </marker>
    <marker id="doc-arrow-rev" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="var(--warn)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </marker>
  </defs>

  <rect x="10" y="16" width="166" height="92" rx="10" class="dg-node" />
  <text x="24" y="38" class="dg-kicker">01 DISCOVERY</text>
  <text x="24" y="57" class="dg-title">${escapeHtml(String(sourceCount))} Solana Sources</text>
  <text x="24" y="75" class="dg-sub">Registries, Backpack,</text>
  <text x="24" y="90" class="dg-sub">Sunrise, 40+ DEXs</text>

  <line x1="176" y1="62" x2="210" y2="62" class="dg-edge" marker-end="url(#doc-arrow)" />

  <rect x="214" y="16" width="174" height="92" rx="10" class="dg-node" />
  <text x="228" y="38" class="dg-kicker">02 ON-CHAIN AUDIT</text>
  <text x="228" y="57" class="dg-title">Solana RPC + RugCheck</text>
  <text x="228" y="75" class="dg-sub">Authorities, Token-2022,</text>
  <text x="228" y="90" class="dg-sub">LP lock &amp; risk score</text>

  <line x1="388" y1="62" x2="422" y2="62" class="dg-edge" marker-end="url(#doc-arrow)" />

  <rect x="426" y="16" width="174" height="92" rx="10" class="dg-node" />
  <text x="440" y="38" class="dg-kicker">03 QUALITY GATES</text>
  <text x="440" y="57" class="dg-title">Market &amp; Consensus</text>
  <text x="440" y="75" class="dg-sub">3-source median, issuers,</text>
  <text x="440" y="90" class="dg-sub">anti-spoof &amp; sellability</text>

  <line x1="600" y1="62" x2="634" y2="62" class="dg-edge" marker-end="url(#doc-arrow)" />

  <rect x="638" y="16" width="172" height="92" rx="10" class="dg-node dg-node-accent" />
  <text x="652" y="38" class="dg-kicker dg-kicker-pos">04 OUTPUT</text>
  <text x="652" y="57" class="dg-title">Verified Registry</text>
  <text x="652" y="75" class="dg-sub">Public showcase &amp;</text>
  <text x="652" y="90" class="dg-sub">private UPB API / RPC</text>

  <path d="M 724 108 L 724 148 Q 724 156 716 156 L 309 156 Q 301 156 301 148 L 301 112" class="dg-edge-rev" marker-end="url(#doc-arrow-rev)" />
  <rect x="404" y="143" width="218" height="24" rx="12" class="dg-pill" />
  <text x="513" y="159" text-anchor="middle" class="dg-pill-text">10-min Cron D1 re-check &amp; auto-revocation</text>
</svg>`;
}

const TOC_ITEMS = [
  { id: "overview", label: "Overview & Guarantees" },
  { id: "pipeline", label: "Filtration Pipeline" },
  { id: "tiers", label: "Trust Tiers" },
  { id: "sources", label: "Connected Sources" },
  { id: "launchpads", label: "Launchpad & Venue Rules" },
  { id: "cadence", label: "Refresh & Revocation" },
  { id: "developers", label: "For Users & Developers" },
  { id: "open-source", label: "Open Source & Self-Hosting" },
] as const;

export function renderMethodologyHtml(
  options: RenderMethodologyOptions,
): string {
  const { snapshot, publicTokens, nonce } = options;
  const safeNonce = escapeHtml(nonce);
  const tradeBaseUrl = resolveUpbAppUrl(options.tradeBaseUrl);
  const pipe = snapshot.pipeline ?? createEmptyPipelineStats();
  const activeSet = new Set(snapshot.sourcesActive);

  const dupSymbols = computeDuplicateSymbolSet(publicTokens);
  const paletteDeferred = publicTokens.length > 100 && Boolean(options.tickToken);
  const inlinePalette = paletteDeferred ? publicTokens.slice(0, 100) : publicTokens;
  const paletteTokens = inlinePalette.map((t, idx) =>
    toCompactPaletteToken(t, dupSymbols, idx < 36),
  );
  const paletteJson = safeJsonForScript(
    paletteDeferred
      ? { tokens: paletteTokens, deferred: true, tickToken: options.tickToken ?? "" }
      : { tokens: paletteTokens, deferred: false, tickToken: "" },
  );

  const updatedLabel =
    snapshot.updatedAt > 0
      ? `${new Date(snapshot.updatedAt).toISOString().replace("T", " ").slice(0, 16)} UTC`
      : "Live";

  const brandLogos = buildBrandLogoIndex(publicTokens);

  const sourceRows: Array<{
    id: string;
    logoId?: string;
    filterSourceId?: string;
    filterHref?: string;
    name: string;
    role: string;
    trust: string;
    count: number;
    live: boolean;
  }> = [
    {
      id: "pennysia",
      filterSourceId: "pennysia",
      name: "Pennysia Curated Seed",
      role: "Governance",
      trust: "Core institutional and canonical Solana mints pinned in git and audited daily on Mainnet RPC.",
      count: pipe.sourceCounts.pennysia ?? 0,
      live: true,
    },
    {
      id: "tokens.xyz",
      filterSourceId: "tokens.xyz",
      name: "Solana Foundation (tokens.xyz)",
      role: "Admission",
      trust: "Official Solana curated lists, tokenized equities, and operator safety advisories.",
      count: pipe.sourceCounts["tokens.xyz"] ?? 0,
      live: activeSet.has("tokens.xyz"),
    },
    {
      id: "jupiter",
      filterSourceId: "jupiter",
      name: "Jupiter Verified v2",
      role: "Admission",
      trust: "Verified mints, on-chain liquidity, holder counts, authority flags, and organic score telemetry.",
      count: pipe.sourceCounts.jupiter ?? 0,
      live: activeSet.has("jupiter"),
    },
    {
      id: "sanctum",
      filterHref: "/?issuer=sanctum",
      name: "Sanctum Verified LSTs",
      role: "Admission",
      trust: "Canonical Solana liquid staking token registry with stake pool metadata. Filtered under Asset Issuer to avoid duplicating provider and data source controls.",
      count: pipe.sourceCounts.sanctum ?? 0,
      live: activeSet.has("sanctum"),
    },
    {
      id: "raydium",
      filterSourceId: "raydium",
      name: "Raydium Official List & Pools",
      role: "Admission & Blocklist",
      trust: "Raydium curated Solana mint list, live top-volume pools, and official scam blacklist.",
      count: pipe.sourceCounts.raydium ?? 0,
      live: activeSet.has("raydium"),
    },
    {
      id: "orca",
      filterSourceId: "orca",
      name: "Orca Whitelisted Registry",
      role: "Corroboration",
      trust: "Independent Orca Whirlpool whitelist corroboration (excludes LP receipt tokens).",
      count: pipe.sourceCounts.orca ?? 0,
      live: activeSet.has("orca"),
    },
    {
      id: "backpack",
      filterHref: "/?issuer=backpack-securities",
      name: "Backpack Exchange",
      role: "Admission",
      trust: "Public Solana spot crypto assets and Backpack Securities tokenized US equities (.US), gated on live liquidity and pricing. Tokenized equities filter under Asset Issuer.",
      count: pipe.sourceCounts.backpack ?? 0,
      live: activeSet.has("backpack"),
    },
    {
      id: "sunrise",
      filterHref: "/?issuer=sunrise",
      name: "Sunrise (Wormhole Labs)",
      role: "Admission",
      trust: "Canonical day-one Solana gateway assets bridged via Wormhole NTT, LayerZero, and Hyperlane with exact origin provenance. Filtered under Asset Issuer.",
      count: pipe.sourceCounts.sunrise ?? 0,
      live: activeSet.has("sunrise"),
    },
    {
      id: "launchpads",
      filterSourceId: "launchpads",
      name: "Direct Launchpad & DEX Venues",
      role: "Discovery",
      trust: "Paginated pools across PumpSwap, Pump.fun live graduates, Raydium LaunchLab, Meteora DLMM & DAMM v2, Orca v2, DexScreener, and 40-DEX GeckoTerminal feeds.",
      count: pipe.sourceCounts.launchpads ?? 0,
      live:
        activeSet.has("launchpads") ||
        activeSet.has("pumpswap") ||
        activeSet.has("raydium-launchlab") ||
        activeSet.has("meteora") ||
        activeSet.has("geckoterminal") ||
        pipe.launchpadEvaluated > 0,
    },
    {
      id: "rugcheck",
      name: "RugCheck On-Chain Safety Engine",
      role: "Independent Audit",
      trust: `Cross-checks normalized risk score (<= ${RUGCHECK_MAX_SAFE_RISK_SCORE}/100), LP lock/burn %, sniper holder correlation, and danger flags.`,
      count: pipe.rugcheckEvaluated ?? 0,
      live: (pipe.rugcheckEvaluated ?? 0) > 0 || activeSet.has("dexscreener"),
    },
    {
      id: "coingecko",
      filterSourceId: "coingecko",
      name: "CoinGecko",
      role: "Enrichment Only",
      trust: "Market caps, circulating supply, and spot price/sparkline feeds in memory only. Never auto-lists tokens and strictly never persisted to disk, KV, or D1. /coins/list is cached 6h in memory to cut paid API calls.",
      count: pipe.sourceCounts.coingecko ?? 0,
      live: activeSet.has("coingecko"),
    },
    {
      id: "jupiter-datapi",
      logoId: "jupiter",
      filterSourceId: "jupiter",
      name: "Jupiter Datapi (On-Chain Charts)",
      role: "On-Chain Charts",
      trust: "Real 7-day hourly DEX price candles cached in D1 (onchain_sparklines, 24h TTL) to eliminate missing charts with zero CoinGecko persistence.",
      count: 0,
      live: activeSet.has("jupiter"),
    },
  ];

  const sourceRowsHtml = sourceRows
    .map((s) => {
      const logoKey = s.logoId ?? s.id;
      const logoHtml = renderBrandLogoHtml(
        logoKey,
        s.name,
        brandLogos.resolveLogo(logoKey),
        20,
      );
      const href = s.filterHref ?? (s.filterSourceId ? `/?source=${encodeURIComponent(s.filterSourceId)}` : null);
      const titleHtml = href
        ? `<a class="doc-source-link" href="${escapeHtml(href)}">${escapeHtml(s.name)}</a>`
        : escapeHtml(s.name);
      return `<tr>
        <td>
          <div class="doc-source-head">
            ${logoHtml}
            <div class="doc-source-body">
              <div class="doc-cell-title">${titleHtml}</div>
              <div class="doc-cell-sub">${escapeHtml(s.trust)}</div>
            </div>
          </div>
        </td>
        <td><span class="doc-tag">${escapeHtml(s.role)}</span></td>
        <td class="col-num tnum">${s.count > 0 ? escapeHtml(formatInteger(s.count)) : "-"}</td>
        <td class="col-num"><span class="doc-status ${s.live ? "is-live" : "is-idle"}"><span class="doc-status-dot" aria-hidden="true"></span>${s.live ? "Active" : "Standby"}</span></td>
      </tr>`;
    })
    .join("\n");

  const issuerCountMap = new Map<string, { id: string; name: string; count: number }>();
  for (const t of publicTokens) {
    if (!t.issuer) continue;
    const prev = issuerCountMap.get(t.issuer.id);
    if (prev) {
      prev.count += 1;
    } else {
      issuerCountMap.set(t.issuer.id, {
        id: t.issuer.id,
        name: t.issuer.name,
        count: 1,
      });
    }
  }
  const topIssuers = [...issuerCountMap.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 16);

  const issuerGridHtml =
    topIssuers.length > 0
      ? `<div class="doc-issuer-section">
          <div class="doc-issuer-kicker">Tracked Asset Issuers &amp; Providers</div>
          <div class="doc-issuer-grid" aria-label="Tracked asset issuers and providers">
            ${topIssuers
              .map((iss) => {
                const logoHtml = renderBrandLogoHtml(
                  iss.id,
                  iss.name,
                  brandLogos.resolveLogo(iss.id),
                  18,
                );
                return `<a class="doc-issuer-pill" href="/?issuer=${encodeURIComponent(iss.id)}">${logoHtml}<span class="doc-issuer-name">${escapeHtml(iss.name)}</span><span class="doc-issuer-count tnum">${escapeHtml(formatInteger(iss.count))}</span></a>`;
              })
              .join("\n            ")}
          </div>
        </div>`
      : "";

  const launchpadRowsHtml = TRUSTED_SOLANA_LAUNCHPADS.map((lp) => {
    const logoHtml = renderBrandLogoHtml(
      lp.id,
      lp.label,
      brandLogos.resolveLogo(lp.id),
      20,
    );
    return `<div class="doc-lp-item">
      ${logoHtml}
      <div class="doc-lp-meta">
        <span class="doc-lp-name">${escapeHtml(lp.label)}</span>
        <span class="doc-lp-dex">${escapeHtml(lp.migrationDex)}</span>
      </div>
    </div>`;
  }).join("\n");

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
      ? `Current snapshot evaluated ${formatInteger(pipe.launchpadEvaluated)} launchpad and venue candidates: ${formatInteger(pipe.launchpadAdmitted)} passed (${formatInteger(pipe.singleVenuePromoted ?? 0)} single-venue RPC+RugCheck, ${formatInteger(pipe.d1AutoVerified ?? 0)} persisted in D1) and ${formatInteger(pipe.launchpadRejected)} were rejected (${formatInteger(pipe.rugcheckRejected ?? 0)} blocked by RugCheck)${
          rejectionEntries.length > 0
            ? `. Top rejection reasons: ${rejectionEntries
                .slice(0, 4)
                .map(([r, c]) => `${r.replace(/_/g, " ")} (${c})`)
                .join(", ")}.`
            : "."
        }`
      : "Fail closed: launchpad and single-venue candidates are only admitted when live Solana Mainnet RPC, RugCheck, and two-sided DEX sellability checks succeed.";

  const tocLinksHtml = TOC_ITEMS.map(
    (item, idx) =>
      `<a class="doc-toc-link${idx === 0 ? " is-active" : ""}" href="#${item.id}" data-toc-link="${item.id}">${escapeHtml(item.label)}</a>`,
  ).join("\n");

  const mobileTocLinksHtml = TOC_ITEMS.map(
    (item, idx) =>
      `<a class="doc-mobile-item${idx === 0 ? " is-active" : ""}" href="#${item.id}" data-toc-link="${item.id}" data-toc-label="${escapeHtml(item.label)}"><span class="doc-mobile-num tnum">0${idx + 1}</span><span>${escapeHtml(item.label)}</span></a>`,
  ).join("\n");

  return `<!DOCTYPE html>
${renderHtmlTagOpen(options.initialTheme)}
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>How It Works | Pennysia Tokens</title>
  ${PENNYSIA_BRAND_HEAD_LINKS}
  <meta name="color-scheme" content="light dark" />
  ${renderSeoHeadMeta({
    title: "How It Works | Pennysia Tokens",
    description:
      "Technical specification for how Pennysia Tokens discovers, verifies, filters, and continuously audits Solana tokens across curated registries, live DEX venues, Solana Mainnet RPC, and RugCheck.",
    canonicalPath: "/methodology",
    siteOrigin: options.siteOrigin,
    ogType: "article",
    imageAlt: "How Pennysia verifies Solana tokens",
    nonce,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: "How Pennysia verifies Solana tokens",
      description:
        "Technical specification for how Pennysia Tokens discovers, verifies, filters, and continuously audits Solana tokens across curated registries, live DEX venues, Solana Mainnet RPC, and RugCheck.",
      url: `${(options.siteOrigin || "https://tokens.pennysia.com").replace(/\/+$/, "")}/methodology`,
      publisher: {
        "@type": "Organization",
        name: "Pennysia",
        url: "https://pennysia.com",
      },
    },
  })}
  <style nonce="${safeNonce}">
    ${SHARED_THEME_CSS}

    html {
      scroll-behavior: smooth;
    }

    /* Editorial Documentation Shell */
    .doc-shell {
      max-width: 1180px;
      margin: 0 auto;
      padding: 36px 28px 80px;
      display: grid;
      grid-template-columns: 224px minmax(0, 1fr);
      gap: 56px;
      align-items: start;
    }

    /* Sticky Left Sidebar TOC */
    .doc-sidebar {
      position: sticky;
      top: 86px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    .doc-side-brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--text-low);
    }

    .doc-side-mark {
      width: 16px;
      height: 16px;
      display: block;
    }

    .doc-toc-label {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-extra-low);
      margin-bottom: 8px;
    }

    .doc-toc-nav {
      display: flex;
      flex-direction: column;
      border-left: 1px solid var(--border-light);
    }

    .doc-toc-link {
      position: relative;
      display: block;
      padding: 6px 0 6px 14px;
      margin-left: -1px;
      border-left: 2px solid transparent;
      font-size: 13px;
      font-weight: 500;
      color: var(--text-low);
      text-decoration: none;
      transition: color 140ms ease, border-color 140ms ease;
    }

    .doc-toc-link:hover {
      color: var(--text-extra-high);
    }

    .doc-toc-link.is-active {
      color: var(--text-extra-high);
      border-left-color: var(--text-extra-high);
      font-weight: 600;
    }

    .doc-side-meta {
      padding-top: 16px;
      border-top: 1px solid var(--border-light);
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 12px;
      color: var(--text-low);
    }

    .doc-side-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .doc-side-val {
      font-weight: 600;
      color: var(--text-high);
    }

    .doc-side-updated {
      font-size: 11.5px;
      color: var(--text-extra-low);
      padding-top: 4px;
    }

    /* Sticky Mobile Documentation Drawer Bar (hidden on desktop) */
    .doc-mobile-bar {
      display: none;
    }

    .doc-diagram-hint {
      display: none;
    }

    /* Main Editorial Article Column */
    .doc-article {
      min-width: 0;
      max-width: 820px;
    }

    .doc-header {
      padding-bottom: 28px;
      border-bottom: 1px solid var(--border-light);
    }

    .doc-breadcrumb {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 13px;
      color: var(--text-low);
      margin-bottom: 16px;
    }

    .doc-breadcrumb a {
      color: var(--text-low);
      text-decoration: none;
      transition: color 120ms ease;
    }
    .doc-breadcrumb a:hover { color: var(--text-extra-high); }
    .doc-crumb-sep { color: var(--text-extra-low); }
    .doc-crumb-current {
      color: var(--text-extra-high);
      font-weight: 600;
    }

    .doc-eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-low);
      margin-bottom: 10px;
    }

    .doc-eyebrow-dot {
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      background: var(--pos);
    }

    .doc-h1 {
      margin: 0 0 14px;
      font-size: 36px;
      font-weight: 600;
      letter-spacing: -0.03em;
      line-height: 1.12;
      color: var(--text-extra-high);
    }

    .doc-lead {
      margin: 0;
      font-size: 16px;
      line-height: 1.65;
      color: var(--text-medium);
      max-width: 720px;
    }

    /* Compact Live Telemetry Strip */
    .doc-metrics-strip {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 16px;
      margin-top: 24px;
      padding-top: 20px;
      border-top: 1px solid var(--border-light);
    }

    .doc-metric {
      min-width: 0;
    }

    .doc-metric-val {
      font-size: 20px;
      font-weight: 600;
      letter-spacing: -0.02em;
      color: var(--text-extra-high);
      line-height: 1.2;
    }

    .doc-metric-label {
      margin-top: 3px;
      font-size: 12px;
      color: var(--text-low);
    }

    /* Documentation Sections */
    .doc-section {
      padding-top: 40px;
      margin-top: 40px;
      border-top: 1px solid var(--border-light);
      scroll-margin-top: 84px;
    }

    .doc-section:first-of-type {
      border-top: none;
      margin-top: 0;
      padding-top: 32px;
    }

    .doc-section-kicker {
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--text-extra-low);
      margin-bottom: 6px;
    }

    .doc-h2 {
      margin: 0 0 10px;
      font-size: 22px;
      font-weight: 600;
      letter-spacing: -0.022em;
      line-height: 1.25;
      color: var(--text-extra-high);
    }

    .doc-h3 {
      margin: 24px 0 8px;
      font-size: 15.5px;
      font-weight: 600;
      letter-spacing: -0.015em;
      color: var(--text-extra-high);
    }

    .doc-p {
      margin: 0 0 14px;
      font-size: 14.5px;
      line-height: 1.68;
      color: var(--text-medium);
    }

    .doc-p strong {
      color: var(--text-extra-high);
      font-weight: 600;
    }

    .doc-article code {
      font-family: var(--font-mono);
      font-size: 12.5px;
      padding: 1px 5px;
      border-radius: 5px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      color: var(--text-high);
    }

    /* Principles Grid (Hairline Editorial Grid) */
    .doc-principles {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px 28px;
      margin: 22px 0 28px;
      padding: 22px 24px;
      border-radius: 12px;
      border: 1px solid var(--border-light);
      background: var(--card);
    }

    .doc-principle-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--text-extra-high);
      margin: 0 0 5px;
    }

    .doc-principle-body {
      margin: 0;
      font-size: 13.5px;
      line-height: 1.58;
      color: var(--text-medium);
    }

    /* SVG Pipeline Architecture Diagram */
    .doc-diagram-frame {
      margin: 22px 0 4px;
      padding: 18px 16px 14px;
      border-radius: 12px;
      border: 1px solid var(--border-light);
      background: var(--card);
      overflow-x: auto;
    }

    .doc-diagram-svg {
      display: block;
      width: 100%;
      min-width: 640px;
      height: auto;
    }

    .dg-node {
      fill: var(--surface);
      stroke: var(--border-medium);
      stroke-width: 1;
    }

    .dg-node-accent {
      fill: var(--pos-bg);
      stroke: color-mix(in srgb, var(--pos) 40%, var(--border-medium));
    }

    .dg-kicker {
      font-family: var(--font-mono);
      font-size: 9.5px;
      font-weight: 600;
      letter-spacing: 0.05em;
      fill: var(--text-extra-low);
    }

    .dg-kicker-pos {
      fill: var(--pos);
    }

    .dg-title {
      font-family: var(--font-sans);
      font-size: 13px;
      font-weight: 600;
      fill: var(--text-extra-high);
    }

    .dg-sub {
      font-family: var(--font-sans);
      font-size: 11px;
      fill: var(--text-low);
    }

    .dg-edge {
      stroke: var(--text-low);
      stroke-width: 1.3;
    }

    .dg-edge-rev {
      fill: none;
      stroke: var(--warn);
      stroke-width: 1.3;
      stroke-dasharray: 4 3;
    }

    .dg-pill {
      fill: var(--card);
      stroke: var(--border-medium);
      stroke-width: 1;
    }

    .dg-pill-text {
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 500;
      fill: var(--text-medium);
    }

    /* Vertical Step-by-Step Spec List */
    .doc-steps {
      list-style: none;
      margin: 20px 0 0;
      padding: 0;
      border-left: 1px solid var(--border-light);
      margin-left: 14px;
    }

    .doc-step {
      position: relative;
      padding: 0 0 26px 26px;
    }

    .doc-step:last-child {
      padding-bottom: 0;
    }

    .doc-step-num {
      position: absolute;
      left: -14px;
      top: 0;
      width: 27px;
      height: 27px;
      border-radius: 9999px;
      background: var(--card);
      border: 1px solid var(--border-medium);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
      color: var(--text-high);
    }

    .doc-step-title {
      margin: 2px 0 6px;
      font-size: 15.5px;
      font-weight: 600;
      color: var(--text-extra-high);
      line-height: 1.35;
    }

    .doc-step-body {
      margin: 0;
      font-size: 14px;
      line-height: 1.62;
      color: var(--text-medium);
    }

    .doc-step-stat {
      margin-top: 8px;
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-low);
    }

    /* Specification Tables */
    .doc-table-wrap {
      margin-top: 16px;
      border-radius: 12px;
      border: 1px solid var(--border-light);
      background: var(--card);
      overflow-x: auto;
    }

    .doc-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    .doc-table thead th {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--muted-head);
      padding: 10px 14px;
      border-bottom: 1px solid var(--border-light);
      background: var(--surface);
      white-space: nowrap;
    }

    .doc-table tbody tr {
      border-bottom: 1px solid var(--border-light);
    }

    .doc-table tbody tr:last-child {
      border-bottom: none;
    }

    .doc-table td {
      padding: 12px 14px;
      font-size: 13.5px;
      line-height: 1.5;
      color: var(--text-high);
      vertical-align: top;
    }

    .doc-table th.col-num,
    .doc-table td.col-num {
      text-align: right;
      white-space: nowrap;
    }

    .doc-cell-title {
      font-weight: 600;
      color: var(--text-extra-high);
    }

    .doc-cell-sub {
      font-size: 12.5px;
      color: var(--text-low);
      margin-top: 2px;
      line-height: 1.45;
    }

    .doc-tag {
      display: inline-flex;
      align-items: center;
      height: 22px;
      padding: 0 8px;
      border-radius: 6px;
      background: var(--surface);
      border: 1px solid var(--border-light);
      font-size: 11.5px;
      font-weight: 500;
      color: var(--text-medium);
      white-space: nowrap;
    }

    .doc-status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 500;
      white-space: nowrap;
    }

    .doc-status.is-live { color: var(--pos); }
    .doc-status.is-idle { color: var(--text-low); }

    .doc-status-dot {
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      background: currentColor;
    }

    .doc-source-head {
      display: flex;
      align-items: flex-start;
      gap: 10px;
    }

    .doc-source-head .brand-ico-wrap {
      margin-top: 1px;
    }

    .doc-source-body {
      min-width: 0;
      flex: 1 1 auto;
    }

    .doc-source-link {
      color: inherit;
      text-decoration: none;
      transition: color 120ms ease;
    }

    .doc-source-link:hover {
      color: var(--pos);
      text-decoration: underline;
      text-underline-offset: 3px;
    }

    /* Tracked Issuers Pill Grid */
    .doc-issuer-section {
      margin-top: 16px;
    }

    .doc-issuer-kicker {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--text-extra-low);
      margin-bottom: 10px;
    }

    .doc-issuer-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .doc-issuer-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 10px 6px 7px;
      border-radius: 9999px;
      border: 1px solid var(--border-light);
      background: var(--card);
      color: var(--text-high);
      font-size: 12.5px;
      font-weight: 500;
      text-decoration: none;
      transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
    }

    .doc-issuer-pill:hover {
      border-color: var(--border-medium);
      background: var(--surface);
      color: var(--text-extra-high);
    }

    .doc-issuer-name {
      white-space: nowrap;
    }

    .doc-issuer-count {
      font-size: 11.5px;
      color: var(--text-low);
    }

    /* Launchpad Allowlist Grid */
    .doc-lp-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin: 16px 0 22px;
    }

    .doc-lp-item {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border-light);
      background: var(--card);
      min-width: 0;
    }

    .doc-lp-meta {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }

    .doc-lp-name {
      font-size: 13px;
      font-weight: 600;
      color: var(--text-extra-high);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .doc-lp-dex {
      font-size: 11.5px;
      color: var(--text-low);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Callout Note */
    .doc-link {
      color: var(--text-extra-high);
      text-decoration: underline;
      text-underline-offset: 3px;
      text-decoration-color: var(--border-medium);
      transition: color 120ms ease, text-decoration-color 120ms ease;
    }

    .doc-link:hover {
      color: var(--text-extra-high);
      text-decoration-color: var(--text-extra-high);
    }

    .doc-callout {
      margin-top: 16px;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--border-light);
      border-left: 3px solid var(--text-medium);
      background: var(--surface);
      font-size: 13px;
      line-height: 1.55;
      color: var(--text-medium);
      font-family: var(--font-sans);
    }

    /* Audience Guidance Grid (For Users / For Developers) */
    .doc-audience-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
      margin-top: 16px;
    }

    .doc-audience-card {
      padding: 20px 22px;
      border-radius: 12px;
      border: 1px solid var(--border-light);
      background: var(--card);
    }

    .doc-audience-title {
      margin: 0 0 10px;
      font-size: 15px;
      font-weight: 600;
      color: var(--text-extra-high);
    }

    .doc-bullet-list {
      margin: 0;
      padding-left: 18px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 13.5px;
      line-height: 1.55;
      color: var(--text-medium);
    }

    .doc-bullet-list strong {
      color: var(--text-extra-high);
      font-weight: 600;
    }

    .doc-code {
      padding: 14px 16px;
      border-radius: 10px;
      border: 1px solid var(--border-light);
      background: var(--surface);
      font-family: var(--font-mono);
      font-size: 12.5px;
      line-height: 1.6;
      overflow-x: auto;
      color: var(--text-extra-high);
      margin: 14px 0 0;
    }

    .doc-code code {
      font-family: inherit;
      background: transparent;
      padding: 0;
      border: 0;
      font-size: inherit;
    }

    @media (max-width: 960px) {
      .doc-shell {
        grid-template-columns: 1fr;
        gap: 0;
        padding: 20px 16px 64px;
      }
      .doc-sidebar {
        display: none;
      }
      .doc-mobile-bar {
        display: block;
        position: sticky;
        top: 64px;
        z-index: 30;
        background: var(--header-bg);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border-top: 1px solid var(--border-light);
        border-bottom: 1px solid var(--border-light);
      }
      .doc-mobile-trigger {
        width: 100%;
        height: 44px;
        padding: 0 16px;
        border: none;
        background: transparent;
        color: var(--text-high);
        font-family: inherit;
        font-size: 13px;
        font-weight: 500;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        cursor: pointer;
        text-align: left;
      }
      .doc-mobile-trigger-left {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        overflow: hidden;
      }
      .doc-mobile-kicker {
        flex: none;
        color: var(--text-low);
        font-weight: 500;
      }
      .doc-mobile-sep {
        flex: none;
        color: var(--text-extra-low);
      }
      .doc-mobile-current {
        color: var(--text-extra-high);
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .doc-mobile-chevron {
        flex: none;
        color: var(--text-low);
        transition: transform 180ms ease;
      }
      .doc-mobile-trigger[aria-expanded="true"] .doc-mobile-chevron {
        transform: rotate(180deg);
      }
      .doc-mobile-drawer {
        position: absolute;
        left: 0;
        right: 0;
        top: 100%;
        background: var(--bg);
        border-bottom: 1px solid var(--border-medium);
        box-shadow: var(--shadow-3);
        padding: 10px 12px 14px;
        max-height: min(68vh, 420px);
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      .doc-mobile-list {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .doc-mobile-item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 10px;
        border-radius: 9px;
        font-size: 13.5px;
        font-weight: 500;
        color: var(--text-medium);
        text-decoration: none;
        transition: background-color 120ms ease, color 120ms ease;
      }
      .doc-mobile-item:hover {
        background: var(--surface);
        color: var(--text-extra-high);
      }
      .doc-mobile-item.is-active {
        background: var(--surface);
        color: var(--text-extra-high);
        font-weight: 600;
      }
      .doc-mobile-num {
        font-family: var(--font-mono);
        font-size: 11px;
        color: var(--text-extra-low);
        width: 20px;
        flex: none;
      }
      .doc-mobile-item.is-active .doc-mobile-num {
        color: var(--pos);
      }
      .doc-mobile-meta {
        margin-top: 10px;
        padding: 10px 10px 0;
        border-top: 1px solid var(--border-light);
        font-size: 11.5px;
        color: var(--text-extra-low);
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
      }
      .doc-section {
        scroll-margin-top: 118px;
      }
      .doc-article {
        max-width: 100%;
      }
    }

    @media (max-width: 680px) {
      .doc-h1 { font-size: 27px; }
      .doc-h2 { font-size: 20px; }
      .doc-lead { font-size: 14.5px; line-height: 1.62; }
      .doc-header { padding-bottom: 22px; }
      .doc-section { padding-top: 30px; margin-top: 30px; }
      .doc-section:first-of-type { padding-top: 24px; }
      .doc-metrics-strip {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px 16px;
        margin-top: 18px;
        padding-top: 16px;
      }
      .doc-principles { grid-template-columns: 1fr; padding: 16px; gap: 16px; }
      .doc-lp-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .doc-audience-grid { grid-template-columns: 1fr; gap: 12px; }
      .doc-audience-card { padding: 16px; }
      .doc-steps { margin-left: 10px; }
      .doc-step { padding: 0 0 22px 22px; }
      .doc-step-num { left: -13px; width: 25px; height: 25px; font-size: 10.5px; }
      .doc-diagram-frame {
        padding: 14px 12px 10px;
        -webkit-overflow-scrolling: touch;
      }
      .doc-diagram-hint {
        display: block;
        margin-top: 8px;
        font-size: 11px;
        color: var(--text-extra-low);
        text-align: right;
      }
      .doc-table-wrap {
        -webkit-overflow-scrolling: touch;
      }
      .doc-table {
        min-width: 520px;
      }
      .doc-table td,
      .doc-table thead th { padding: 10px 11px; font-size: 12.5px; }
    }

    @media (max-width: 600px) {
      .doc-mobile-bar { top: 58px; }
    }
  </style>
  <style id="theme-wave-dyn" nonce="${safeNonce}"></style>
</head>
<body>
  ${renderStickyHeaderHtml(tradeBaseUrl)}

  <div class="doc-mobile-bar" id="doc-mobile-bar">
    <button
      type="button"
      class="doc-mobile-trigger"
      id="doc-mobile-trigger"
      aria-expanded="false"
      aria-controls="doc-mobile-drawer"
    >
      <span class="doc-mobile-trigger-left">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.5 4h11M2.5 8h8M2.5 12h11" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
        <span class="doc-mobile-kicker">On this page</span>
        <span class="doc-mobile-sep" aria-hidden="true">&rsaquo;</span>
        <span class="doc-mobile-current" id="doc-mobile-current">${escapeHtml(TOC_ITEMS[0].label)}</span>
      </span>
      <svg class="doc-mobile-chevron" width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M4 6.2L8 10.2L12 6.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </button>
    <nav class="doc-mobile-drawer" id="doc-mobile-drawer" aria-label="On this page" hidden>
      <div class="doc-mobile-list">
        ${mobileTocLinksHtml}
      </div>
      <div class="doc-mobile-meta">
        <span>${escapeHtml(formatInteger(snapshot.verifiedCount))} verified</span>
        <span>&middot;</span>
        <span>${escapeHtml(String(snapshot.sourcesActive.length))} sources</span>
        <span>&middot;</span>
        <span>Updated ${escapeHtml(updatedLabel)}</span>
      </div>
    </nav>
  </div>

  <div class="doc-shell">
    <aside class="doc-sidebar" aria-label="Document navigation">
      <div class="doc-side-brand">
        <img class="doc-side-mark" src="/favicon.svg" alt="" width="16" height="16" aria-hidden="true" />
        <span>Registry Spec</span>
      </div>
      <div>
        <div class="doc-toc-label">On this page</div>
        <nav class="doc-toc-nav" aria-label="Table of contents">
          ${tocLinksHtml}
        </nav>
      </div>
      <div class="doc-side-meta">
        <div class="doc-side-row">
          <span>Verified tokens</span>
          <span class="doc-side-val tnum">${escapeHtml(formatInteger(snapshot.verifiedCount))}</span>
        </div>
        <div class="doc-side-row">
          <span>Active sources</span>
          <span class="doc-side-val tnum">${escapeHtml(String(snapshot.sourcesActive.length))}</span>
        </div>
        <div class="doc-side-row">
          <span>Blocked mints</span>
          <span class="doc-side-val tnum">${escapeHtml(formatInteger(snapshot.blockedMints.length))}</span>
        </div>
        <div class="doc-side-updated">Updated ${escapeHtml(updatedLabel)}</div>
      </div>
    </aside>

    <main class="doc-article">
      <header class="doc-header">
        <nav class="doc-breadcrumb" aria-label="Breadcrumb">
          <a href="/">Tokens</a>
          <span class="doc-crumb-sep" aria-hidden="true">&rsaquo;</span>
          <span class="doc-crumb-current" aria-current="page">How It Works</span>
        </nav>
        <div class="doc-eyebrow">
          <span class="doc-eyebrow-dot" aria-hidden="true"></span>
          <span>Pennysia Tokens Specification</span>
        </div>
        <h1 class="doc-h1">How Pennysia verifies Solana tokens</h1>
        <p class="doc-lead">
          Solana creates thousands of new token mints every day, and most are inactive, spoofed,
          or unsafe to trade. This page documents how Pennysia discovers assets across Solana venues,
          verifies contract and market integrity directly on-chain, and removes tokens that stop
          meeting our standard.
        </p>
        <div class="doc-metrics-strip" aria-label="Live registry summary">
          <div class="doc-metric">
            <div class="doc-metric-val tnum">${escapeHtml(formatInteger(snapshot.verifiedCount))}</div>
            <div class="doc-metric-label">Verified tokens live</div>
          </div>
          <div class="doc-metric">
            <div class="doc-metric-val tnum">${escapeHtml(formatInteger(pipe.rawCandidates))}</div>
            <div class="doc-metric-label">Candidates checked</div>
          </div>
          <div class="doc-metric">
            <div class="doc-metric-val tnum">${escapeHtml(formatInteger(totalPruned + pipe.launchpadRejected))}</div>
            <div class="doc-metric-label">Blocked or filtered out</div>
          </div>
          <div class="doc-metric">
            <div class="doc-metric-val tnum">${escapeHtml(String(snapshot.sourcesActive.length))}</div>
            <div class="doc-metric-label">Live Solana sources</div>
          </div>
        </div>
      </header>

      <section class="doc-section" id="overview">
        <div class="doc-section-kicker">01 / Overview</div>
        <h2 class="doc-h2">Why you can rely on this list</h2>
        <p class="doc-p">
          Most token registries break down in one of two ways: manual committees stay small and miss
          legitimate on-chain assets for weeks, while open feeds mix real markets with honeypots,
          dead pools, and copycat tickers.
        </p>
        <p class="doc-p">
          Pennysia solves this by separating <strong>contract and market safety</strong> from
          <strong>brand identity</strong>. Safety checks run automatically against Solana consensus
          and live pool activity across every major venue. Canonical blue-chip tickers are protected
          against impersonation, and every published entry is re-checked continuously.
        </p>

        <div class="doc-principles">
          <div>
            <h3 class="doc-principle-title">Fail closed on missing data</h3>
            <p class="doc-principle-body">
              If an RPC call fails, a price is unavailable, or a mint authority cannot be verified,
              the candidate is rejected or the metric stays empty. Missing data is never filled with zero.
            </p>
          </div>
          <div>
            <h3 class="doc-principle-title">On-chain truth over third-party APIs</h3>
            <p class="doc-principle-body">
              External feeds can go stale or report misleading stats. Decimals, mint and freeze
              authorities, and Token-2022 extensions are verified directly via Solana Mainnet RPC.
            </p>
          </div>
          <div>
            <h3 class="doc-principle-title">No synthetic prices or charts</h3>
            <p class="doc-principle-body">
              Every spot price, 24h change, volume figure, and chart point is derived from real
              observed market data. Tokens without active trading or real liquidity are pruned.
            </p>
          </div>
          <div>
            <h3 class="doc-principle-title">Continuous auto-revocation</h3>
            <p class="doc-principle-body">
              Verification is never permanent. Scheduled sweeps re-audit listed assets and revoke
              tokens whose liquidity collapses, trading dies, or safety checks turn critical.
            </p>
          </div>
        </div>

        <div class="doc-diagram-frame">
          ${buildPipelineDiagramSvg(snapshot.sourcesActive.length)}
        </div>
        <div class="doc-diagram-hint" aria-hidden="true">Swipe diagram horizontally &rarr;</div>
      </section>

      <section class="doc-section" id="pipeline">
        <div class="doc-section-kicker">02 / Filtration Pipeline</div>
        <h2 class="doc-h2">How every token is filtered before publication</h2>
        <p class="doc-p">
          Every external API, registry, and launchpad is treated as untrusted input. Each candidate
          mint passes through six deterministic stages in strict order.
        </p>

        <ol class="doc-steps">
          <li class="doc-step">
            <span class="doc-step-num">01</span>
            <h3 class="doc-step-title">Blocklist and emergency kill-switch</h3>
            <p class="doc-step-body">
              Blocked mints are excluded before any other rule runs. Permanent exploit and insolvent
              wrapper blocks live in git (<code>data/blocked.json</code>), combined with Raydium's
              official blacklist and instant Cloudflare KV operator blocks.
            </p>
            <div class="doc-step-stat">Current snapshot: ${escapeHtml(formatInteger(pipe.blocked))} blocked, ${escapeHtml(formatInteger(snapshot.blockedMints.length))} permanent blocklist entries</div>
          </li>

          <li class="doc-step">
            <span class="doc-step-num">02</span>
            <h3 class="doc-step-title">Unified multi-venue discovery</h3>
            <p class="doc-step-body">
              Legitimate tokens often launch and build deep liquidity on a single venue before
              traditional aggregators list them. We pull candidates in parallel from established
              registries (Pennysia seed, <code>tokens.xyz</code>, Jupiter Verified, Sanctum, Raydium,
              Orca, Backpack Exchange spot crypto and <code>.US</code> tokenized equities, and Sunrise
              Wormhole gateway assets) and direct DEX venues (PumpSwap, Raydium LaunchLab, Meteora
              DLMM and DAMM v2, Orca v2, DexScreener, and 40-DEX GeckoTerminal crawling), recording
              every platform where each mint is active.
            </p>
            <div class="doc-step-stat">Current snapshot: ${escapeHtml(formatInteger(pipe.rawCandidates))} distinct Solana mints across ${escapeHtml(String(snapshot.sourcesActive.length))} active sources</div>
          </li>

          <li class="doc-step">
            <span class="doc-step-num">03</span>
            <h3 class="doc-step-title">Solana Mainnet RPC and Token-2022 audit</h3>
            <p class="doc-step-body">
              We inspect mint accounts directly on Solana Mainnet via <code>getMultipleAccounts</code>.
              For permissionless and launchpad assets, both <code>mintAuthority</code> and
              <code>freezeAuthority</code> must be revoked, and any Token-2022 mint carrying
              <code>PermanentDelegate</code>, active <code>TransferHook</code>, mutable or non-zero
              <code>TransferFeeConfig</code>, <code>Pausable</code>, <code>NonTransferable</code>,
              <code>DefaultAccountState=Frozen</code>, or <code>MintCloseAuthority</code> is rejected.
              For small permissioned RWAs lacking upstream holder counts, we run fail-closed exact
              holder checks via <code>getTokenLargestAccounts</code>, recording the count only when
              fewer than 20 non-zero token accounts exist.
            </p>
            <div class="doc-step-stat">Fail closed: unverified Token-2022 launchpad mints are rejected if RPC is unreachable; ${escapeHtml(formatInteger(pipe.d1AuditedTotal ?? 0))} published tokens carry persisted universal D1 RPC/RugCheck audits</div>
          </li>

          <li class="doc-step">
            <span class="doc-step-num">04</span>
            <h3 class="doc-step-title">Independent RugCheck, round-trip sellability, and anti-rug screening</h3>
            <p class="doc-step-body">
              Launchpad and single-venue candidates are cross-checked against RugCheck's on-chain
              safety summary and probed with a live two-way Jupiter swap quote (SOL &rarr; Token &rarr; SOL)
              before promotion. Any token with a <code>danger</code> risk, normalized risk score above
              <code>${RUGCHECK_MAX_SAFE_RISK_SCORE}/100</code>, bundled sniper ring warning
              (<code>High holder correlation</code>), blocked sell route, or &gt;35% round-trip tax is
              rejected automatically. Every token is also classified by its true on-chain origin
              (Native Solana, Regulated Issuer, Stake Pool LST, Bridged Asset, or Launchpad Graduated)
              so expected institutional authorities are clearly distinguished from unknown EOA keys.
            </p>
            <div class="doc-step-stat">Current snapshot: ${escapeHtml(formatInteger(pipe.rugcheckEvaluated ?? 0))} RugCheck audits run, ${escapeHtml(formatInteger(pipe.rugcheckRejected ?? 0))} blocked by RugCheck</div>
          </li>

          <li class="doc-step">
            <span class="doc-step-num">05</span>
            <h3 class="doc-step-title">Anti-impersonation, liquidity floors, and clone cleanup</h3>
            <p class="doc-step-body">
              Canonical symbols (such as <code>SOL</code>, <code>USDC</code>, <code>USDT</code>,
              <code>WBTC</code>, <code>JUP</code>, and <code>BONK</code>) cannot be spoofed by
              uncorroborated mints. Non-core tokens must pass real Solana DEX liquidity
              (at least $1,000, with Jupiter-verified pools admitted unconditionally at $5,000+),
              live trading activity, and holder floors (at least 50 holders, except deep
              institutional LSTs, PreStocks, and regulated fiat assets with at least $10,000
              liquidity). Verified tokenized equities, ETFs, PreStocks, leveraged stocks, and
              tokenized commodities (including Ondo <code>*on</code>, Backed xStocks <code>*x</code>,
              Backpack Securities <code>.US</code>, Shift, and gold/silver assets) remain listed
              over weekends even when off-hours DEX liquidity or volume pauses, carrying explicit
              <code>Weekdays</code> market-hours tags. Permissioned Mint/Redeem RWAs (such as
              <code>BUIDL</code>, <code>USYC</code>, <code>USTB</code>, and <code>JAAA</code>)
              settle directly with regulated issuers and display explicit <code>Mint/Redeem</code>
              labels when DEX pools are empty. When multiple tokens share a ticker, dormant clones
              and migrated v1 shells are automatically pruned in favor of the active market.
            </p>
            <div class="doc-step-stat">Current snapshot: ${escapeHtml(formatInteger(pipe.symbolImpersonationsBlocked))} impersonators blocked, ${escapeHtml(formatInteger(pipe.dustOrUnpricedPruned + pipe.deprecatedExcluded))} dust/clone/deprecated mints pruned</div>
          </li>

          <li class="doc-step">
            <span class="doc-step-num">06</span>
            <h3 class="doc-step-title">3-source price consensus and per-metric provenance</h3>
            <p class="doc-step-body">
              When CoinGecko, <code>tokens.xyz</code>, and Jupiter on-chain feeds all report positive
              prices with at least $10,000 in on-chain liquidity, we compute the 3-way median and
              override CoinGecko outliers that diverge by more than 20%, tagging the price
              <code>via Consensus</code>. If CoinGecko lacks an active sparkline and diverges over
              20% from liquid on-chain pools, we fail over to the live DEX price and hourly chart.
              Every asset detail page surfaces per-metric provenance labels (<code>via CoinGecko</code>,
              <code>via Jupiter</code>, <code>via Solana RPC</code>, or <code>via Consensus</code>)
              directly under each stat card, and divergence above 15% raises an explicit risk flag.
            </p>
            <div class="doc-step-stat">Current snapshot: ${escapeHtml(formatInteger(pipe.stalePricesOverridden))} stale feeds overridden, ${escapeHtml(formatInteger(pipe.priceDivergenceWarnings))} divergence alerts (&gt;15%)</div>
          </li>
        </ol>
      </section>

      <section class="doc-section" id="tiers">
        <div class="doc-section-kicker">03 / Trust Tiers</div>
        <h2 class="doc-h2">Classification and provenance</h2>
        <p class="doc-p">
          Every published asset carries a deterministic trust tier and the exact list of registries
          and trading venues where it was observed. Only clean verified tokens appear in the default
          public directory.
        </p>

        <div class="doc-table-wrap">
          <table class="doc-table">
            <thead>
              <tr>
                <th>Tier</th>
                <th class="col-num">Live Count</th>
                <th>Qualification Rule</th>
                <th>Directory Visibility</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><div class="doc-cell-title">Core Curated</div></td>
                <td class="col-num tnum">${escapeHtml(formatInteger(pipe.tierCounts["core-curated"]))}</td>
                <td>Canonical majors, stablecoins, LSTs, and regulated RWAs pinned in git and checked daily on Mainnet RPC.</td>
                <td><span class="doc-tag">Verified default</span></td>
              </tr>
              <tr>
                <td><div class="doc-cell-title">Multi-Source Verified</div></td>
                <td class="col-num tnum">${escapeHtml(formatInteger(pipe.tierCounts["multi-source"]))}</td>
                <td>Independently corroborated by 2 or more Solana registries plus real on-chain liquidity and activity.</td>
                <td><span class="doc-tag">Verified default</span></td>
              </tr>
              <tr>
                <td><div class="doc-cell-title">Active Verified</div></td>
                <td class="col-num tnum">${escapeHtml(formatInteger(pipe.tierCounts["active-verified"]))}</td>
                <td>Listed on an admission registry and passed all liquidity, holder, logo, and anti-spoofing gates.</td>
                <td><span class="doc-tag">Verified default</span></td>
              </tr>
              <tr>
                <td><div class="doc-cell-title">Auto-Verified Launchpad</div></td>
                <td class="col-num tnum">${escapeHtml(formatInteger(pipe.tierCounts["launchpad-graduated"]))}</td>
                <td>Graduated from an allowlisted Solana launchpad and passed Solana RPC, RugCheck, and two-sided sellability rules.</td>
                <td><span class="doc-tag">Verified default</span></td>
              </tr>
              <tr>
                <td><div class="doc-cell-title">Advisory / Caution</div></td>
                <td class="col-num tnum">${escapeHtml(formatInteger(pipe.tierCounts.flagged))}</td>
                <td>Carries an operator advisory warning. Downgraded from <code>verified</code> to <code>listed</code> with a visible caution banner on direct lookup.</td>
                <td><span class="doc-tag">Hidden from directory</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="doc-callout">
          <strong>Structured asset issuer vs. data source categorization:</strong> Pennysia
          separates <em>who issued or wrapped the asset</em> (such as BlackRock, Circle, SoFi Bank,
          Bridge, Ondo, Backed / xStocks, Backpack Securities, Superstate, Centrifuge, Hastra,
          Sunrise, Sanctum, Jito, or Pump.fun) from <em>which independent data source verified or
          priced it</em> (<code>tokens.xyz</code>, Jupiter, CoinGecko, Orca, Raydium, or Launchpads).
          Issuer-native protocols like Sanctum, Sunrise, and Backpack Securities live under
          <strong>Asset Issuer</strong> in the left filter sidebar rather than duplicating inside
          <strong>Data Source</strong>. Click any issuer, venue, or source pill on a token detail
          page or below to jump straight to that filtered view.
        </div>
        ${issuerGridHtml}
      </section>

      <section class="doc-section" id="sources">
        <div class="doc-section-kicker">04 / Connected Sources</div>
        <h2 class="doc-h2">Source matrix and strict separation of roles</h2>
        <p class="doc-p">
          Not every source has the same permission. Governance and admission sources can propose
          tokens; audit sources validate on-chain safety; enrichment sources supply market history
          without ever auto-listing a mint or being written to persistent storage.
        </p>

        <div class="doc-table-wrap">
          <table class="doc-table">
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
      </section>

      <section class="doc-section" id="launchpads">
        <div class="doc-section-kicker">05 / Launchpads &amp; Single-Venue Rules</div>
        <h2 class="doc-h2">Solana launchpad safety and admission thresholds</h2>
        <p class="doc-p">
          Tokens launched on bonding curves carry the highest risk of rug pulls, bundled insider
          supply, and sell-blocking traps. At the same time, strong community tokens often trade
          heavily on a single venue such as PumpSwap or Raydium LaunchLab before broader registries
          pick them up.
        </p>
        <p class="doc-p">
          We restrict automated launchpad verification to <strong>${TRUSTED_SOLANA_LAUNCHPADS.length} audited Solana launchpad protocols</strong>
          and require every candidate to graduate out of its bonding curve into a real DEX pool first.
        </p>

        <div class="doc-lp-grid" aria-label="Allowlisted Solana launchpads">
          ${launchpadRowsHtml}
        </div>

        <h3 class="doc-h3">Exact automated admission thresholds</h3>
        <p class="doc-p">
          A graduated launchpad token qualifies either through the <strong>Standard Path</strong>
          (Jupiter organic telemetry + Solana RPC + RugCheck cross-check) or through the stricter
          <strong>Single-Venue / RugCheck Fast-Track</strong> when Jupiter has not yet assigned a
          high organic score.
        </p>

        <div class="doc-table-wrap">
          <table class="doc-table">
            <thead>
              <tr>
                <th>Check</th>
                <th>Standard Path (Jupiter + RPC)</th>
                <th>Single-Venue / RugCheck Fast-Track</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><div class="doc-cell-title">Pool &amp; survival age</div></td>
                <td>Graduated DEX pool, &ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.minAgeHours}h old</td>
                <td>Graduated DEX pool, &ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.minAgeHours}h old</td>
              </tr>
              <tr>
                <td><div class="doc-cell-title">On-chain RPC audit</div></td>
                <td>Initialized SPL / Token-2022, revoked authorities, zero critical extensions</td>
                <td>Mandatory live Solana RPC pass (SPL &amp; Token-2022)</td>
              </tr>
              <tr>
                <td><div class="doc-cell-title">RugCheck &amp; LP lock</div></td>
                <td>Zero <code>danger</code> flags, risk &le; ${RUGCHECK_MAX_SAFE_RISK_SCORE}/100, no sniper correlation</td>
                <td>Zero <code>danger</code> flags, risk &le; ${LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMaxRiskScore}/100, LP locked/burned &ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinLpLockedPct}%</td>
              </tr>
              <tr>
                <td><div class="doc-cell-title">Liquidity &amp; volume</div></td>
                <td>&ge; $${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.minLiquidityUsd)} liquidity, &ge; $${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicVolume24hUsd)} organic 24h volume</td>
                <td>&ge; $${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinLiquidityUsd)} liquidity, &ge; $${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinVolume24hUsd)}-$${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinVolume24hUsd)} 24h volume, vol/liq &le; ${LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMaxVolToLiqRatio}&times;</td>
              </tr>
              <tr>
                <td><div class="doc-cell-title">Organic score &amp; holders</div></td>
                <td>Organic score &ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.minOrganicScore}, &ge; ${formatInteger(LAUNCHPAD_SAFETY_THRESHOLDS.minHolders)} holders</td>
                <td>Organic score &ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.rugcheckCorroboratedMinOrganicScore} (when present), or independent DEX flow + RPC + RugCheck</td>
              </tr>
              <tr>
                <td><div class="doc-cell-title">Two-sided sellability</div></td>
                <td>&ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.minSells24h} sells/24h, sell volume &gt; $0, &ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.minTraders24h} traders</td>
                <td>&ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinSells24h} sells &amp; &ge; ${LAUNCHPAD_SAFETY_THRESHOLDS.singleVenueMinBuys24h} buys/24h, balanced buy/sell ratio (0.15x to 6.0x)</td>
              </tr>
              <tr>
                <td><div class="doc-cell-title">Holder concentration</div></td>
                <td>Top-10 &le; ${LAUNCHPAD_SAFETY_THRESHOLDS.maxTopHoldersPct}%, dev &le; ${LAUNCHPAD_SAFETY_THRESHOLDS.maxDevBalancePct}%, serial ruggers rejected</td>
                <td>Top-10 &le; ${LAUNCHPAD_SAFETY_THRESHOLDS.maxTopHoldersPct}%, dev &le; ${LAUNCHPAD_SAFETY_THRESHOLDS.maxDevBalancePct}%, sniper correlation blocked</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="doc-callout">${escapeHtml(lpRejectionNote)}</div>
      </section>

      <section class="doc-section" id="cadence">
        <div class="doc-section-kicker">06 / Operations</div>
        <h2 class="doc-h2">Refresh cadence and continuous auto-revocation</h2>
        <p class="doc-p">
          Token health changes quickly on Solana. Rather than relying on a static list updated once
          a week, Pennysia runs layered refresh intervals tuned to each data layer's volatility.
        </p>

        <div class="doc-table-wrap">
          <table class="doc-table">
            <thead>
              <tr>
                <th>Interval</th>
                <th>Subsystem</th>
                <th>What runs</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="tnum"><strong>Every 15 seconds</strong></td>
                <td><span class="doc-tag">Live Price Ticks</span></td>
                <td>Updates visible spot prices and 24h changes on <code>/</code> and <code>/token/:mint</code> via same-origin HMAC-gated <code>/_live/ticks</code> backed by a shared 15s Jupiter Price v3 batch cache (pauses in background tabs; constant upstream call budget independent of viewer count). On <code>/token/:mint</code>, live ticks atomically sync the hero spot price, delta, chart trailing point, right-axis price pill, and pulsing live dot.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Every 3 minutes</strong></td>
                <td><span class="doc-tag">Edge SWR Cache</span></td>
                <td>Refreshes unified registries and rankings in memory using multi-tier caching (6h CoinGecko <code>/coins/list</code>, 15m <code>tokens.xyz</code> list cache, 10m Jupiter mint-enrichment cache with negative caching, and 5m CoinGecko markets) with zero per-token fan-out.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Every 10 minutes</strong></td>
                <td><span class="doc-tag">Cloudflare Cron + D1</span></td>
                <td>Paginates PumpSwap, Raydium LaunchLab, Meteora DLMM/DAMM v2, Orca, DexScreener, and 40-DEX GeckoTerminal pools; enriches Backpack, Sunrise, Orca, Raydium, and Sanctum mints; scans CoinGecko Solana reference mint addresses in memory only (zero CoinGecko data saved); caches up to 60 missing Jupiter Datapi sparklines in D1 (24h TTL); runs exact RPC small-holder checks for permissioned RWAs; runs round-trip sellability probes, promotes passing mints, auto-revokes stale or rugged tokens, and universally audits up to 30 published tokens per tick.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Every 15 minutes</strong></td>
                <td><span class="doc-tag">On-Chain Charts</span></td>
                <td>Updates real 7-day hourly DEX price series from Jupiter Datapi for active tokens without off-chain sparklines.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Every 30 minutes</strong></td>
                <td><span class="doc-tag">Solana RPC Cache</span></td>
                <td>Re-inspects SPL and Token-2022 mint accounts on Solana Mainnet RPC for authority changes or newly enabled extensions.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>On-demand</strong></td>
                <td><span class="doc-tag">Token Detail Page</span></td>
                <td>Loads live pool liquidity breakdown, official project links and descriptions (sourced strictly from curated canonical records and live CoinGecko profiles — never unverified deployer or aggregator metadata), full interactive 24H/1W/1M/1Y LED dot-matrix price charts with real directional volume bar sub-charts (Jupiter Datapi candle volumes with in-memory CoinGecko fallback, never synthesized), and live Jupiter telemetry plus Solana Mainnet RPC mint authority fallbacks whenever a stat or security signal is missing from the directory cache.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Daily (06:00 UTC)</strong></td>
                <td><span class="doc-tag">GitHub Actions CI</span></td>
                <td>Audits all ${escapeHtml(formatInteger(pipe.sourceCounts.pennysia ?? 0))} curated core mints against Solana Mainnet RPC and verifies HTTP-200 reachability of every logo asset.</td>
              </tr>
              <tr>
                <td class="tnum"><strong>Instant (&lt; 5 sec)</strong></td>
                <td><span class="doc-tag">KV Kill-Switch</span></td>
                <td>Allows operators to block a compromised or exploited mint immediately through the authenticated override API without redeploying.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="doc-section" id="developers">
        <div class="doc-section-kicker">07 / Integration &amp; Guidance</div>
        <h2 class="doc-h2">For users and developers</h2>
        <p class="doc-p">
          Pennysia Tokens is the single source of truth for asset verification inside Pennysia Prime
          Broker. Keep these practical rules in mind when using or integrating the registry.
        </p>

        <div class="doc-audience-grid">
          <div class="doc-audience-card">
            <h3 class="doc-audience-title">For traders and users</h3>
            <ul class="doc-bullet-list">
              <li><strong>Verify by mint address, not ticker.</strong> Anyone can deploy a copycat symbol on Solana; the 32-byte mint address is the only canonical identifier.</li>
              <li><strong>Inspect security signals on every detail page.</strong> Check mint/freeze authority, top-10 concentration, RugCheck risk score, LP lock %, and unified venues before sizing a trade.</li>
              <li><strong>Verification is technical, not financial advice.</strong> A verified listing means the asset passed our contract, liquidity, and anti-spoof rules, not that its price will go up.</li>
            </ul>
          </div>

          <div class="doc-audience-card">
            <h3 class="doc-audience-title">For developers and integrators</h3>
            <ul class="doc-bullet-list">
              <li><strong>Key everything by <code>mint</code>.</strong> Symbols can legally collide across bridge wrappers; never deduplicate or route by ticker string alone.</li>
              <li><strong>Treat <code>null</code> as missing, never zero.</strong> Every market and risk metric fails closed to <code>null</code> when unobserved so downstream UIs and routers never make unsafe assumptions.</li>
              <li><strong>Filter by <code>status === "verified"</code> and <code>advisory === "none"</code>.</strong> Advisory-flagged assets remain inspectable by mint so apps can display caution banners while blocking default routing.</li>
              <li><strong>Private programmatic access.</strong> The hosted private API (<code>/private/v1/tokens</code>) and Service Binding RPC on <code>tokens.pennysia.com</code> serve Pennysia's own web application exclusively. External teams should fork the repository and self-host their own instance below.</li>
            </ul>
          </div>
        </div>
      </section>

      <section class="doc-section" id="open-source">
        <div class="doc-section-kicker">08 / Open Source &amp; Self-Hosting</div>
        <h2 class="doc-h2">Built for Pennysia, open sourced for Solana</h2>
        <p class="doc-p">
          The full verification engine, curated seed (<code>data/curated.json</code>), exploit
          blocklist (<code>data/blocked.json</code>), and public directory UI are MIT-licensed at
          <a class="doc-link" href="https://github.com/Pennysia/unified-token-list" target="_blank" rel="noopener noreferrer">github.com/Pennysia/unified-token-list</a>
          as a contribution to the Solana community.
        </p>

        <div class="doc-audience-grid">
          <div class="doc-audience-card">
            <h3 class="doc-audience-title">Contribute via Pull Request</h3>
            <ul class="doc-bullet-list">
              <li><strong>Add or update a Solana mint.</strong> Run <code>pnpm curate add ...</code> and <code>pnpm audit:registry --rpc</code> to verify exact on-chain decimals and token program before opening a PR.</li>
              <li><strong>Flag malicious or insolvent mints.</strong> Submit exploit evidence for <code>data/blocked.json</code> so compromised assets are blocked before downstream rules run.</li>
              <li><strong>Improve gates and connectors.</strong> Propose tighter Token-2022 checks, additional Solana venue connectors, or UI fixes at <a class="doc-link" href="https://github.com/Pennysia/unified-token-list" target="_blank" rel="noopener noreferrer">Pennysia/unified-token-list</a>.</li>
            </ul>
          </div>

          <div class="doc-audience-card">
            <h3 class="doc-audience-title">Fork and self-host your own instance</h3>
            <ul class="doc-bullet-list">
              <li><strong>Dedicated resources per team.</strong> Pennysia keeps <code>/private/v1/tokens</code> private to <code>pennysia.com</code> so external API traffic never drains Pennysia's Cloudflare Workers or D1 quota.</li>
              <li><strong>Deploy on your own Cloudflare account.</strong> Fork the repo, run <code>npx wrangler d1 create</code>, replace both <code>database_name</code> and <code>database_id</code> in <code>wrangler.jsonc</code>, optionally attach <code>OVERRIDES_KV</code>, apply migrations, set <code>PENNYSIA_TOKENS_API_KEY</code> and <code>ADMIN_TOKEN</code>, and deploy.</li>
              <li><strong>Use your own keys.</strong> Configure your own <code>PENNYSIA_TOKENS_API_KEY</code>, <code>ADMIN_TOKEN</code>, and optional upstream keys via <code>wrangler secret put</code>.</li>
            </ul>
          </div>
        </div>

        <pre class="doc-code"><code>pnpm install --frozen-lockfile
npx wrangler d1 create my-solana-tokens
# Replace both database_name and database_id in wrangler.jsonc
# Optionally create and bind OVERRIDES_KV for instant kill-switch overrides
npx wrangler d1 migrations apply my-solana-tokens --remote
npx wrangler secret put PENNYSIA_TOKENS_API_KEY
npx wrangler secret put ADMIN_TOKEN
pnpm run deploy</code></pre>
      </section>
    </main>
  </div>

  ${renderSiteFooterHtml(tradeBaseUrl)}
  ${renderCommandPaletteHtml()}

  <script id="palette-data" type="application/json" nonce="${safeNonce}">${paletteJson}</script>
  <script nonce="${safeNonce}">
    (function () {
      ${THEME_TOGGLE_CLIENT_JS}
      initThemeToggle();
      const rawPalette = document.getElementById("palette-data");
      const parsedPalette = rawPalette ? JSON.parse(rawPalette.textContent || "{}") : {};
      const paletteTokens = Array.isArray(parsedPalette)
        ? parsedPalette
        : (Array.isArray(parsedPalette.tokens) ? parsedPalette.tokens : []);
      ${COMMAND_PALETTE_CLIENT_JS}
      const paletteHandle = initCommandPalette(paletteTokens);
      if (parsedPalette && parsedPalette.deferred && parsedPalette.tickToken && typeof fetch === "function") {
        let paletteHydrated = false;
        const hydratePalette = () => {
          if (paletteHydrated) return;
          paletteHydrated = true;
          fetch("/_live/catalog", {
            credentials: "same-origin",
            headers: { "x-pennysia-tick-token": parsedPalette.tickToken },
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

      // Bind monogram fallback handlers for SSR brand / issuer / source logos
      for (const box of document.querySelectorAll("[data-filter-avatar]")) {
        const img = box.querySelector(".brand-ico-img, .filter-logo");
        const mono = box.querySelector(".brand-mono, .filter-mono");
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

      // Mobile "On this page" sticky drawer toggle + active section scroll-spy
      const mobileBar = document.getElementById("doc-mobile-bar");
      const mobileTrigger = document.getElementById("doc-mobile-trigger");
      const mobileDrawer = document.getElementById("doc-mobile-drawer");
      const mobileCurrent = document.getElementById("doc-mobile-current");
      const tocLinks = Array.from(document.querySelectorAll("[data-toc-link]"));
      const sections = Array.from(document.querySelectorAll(".doc-section[id]"));

      const closeMobileDrawer = () => {
        if (!mobileTrigger || !mobileDrawer) return;
        mobileTrigger.setAttribute("aria-expanded", "false");
        mobileDrawer.hidden = true;
      };

      if (mobileTrigger && mobileDrawer) {
        mobileTrigger.addEventListener("click", () => {
          const isOpen = mobileTrigger.getAttribute("aria-expanded") === "true";
          mobileTrigger.setAttribute("aria-expanded", isOpen ? "false" : "true");
          mobileDrawer.hidden = isOpen;
        });

        document.addEventListener("click", (event) => {
          if (mobileDrawer.hidden) return;
          const target = event.target instanceof Node ? event.target : null;
          if (mobileBar && target && !mobileBar.contains(target)) {
            closeMobileDrawer();
          }
        });

        document.addEventListener("keydown", (event) => {
          if (event.key === "Escape" && !mobileDrawer.hidden) {
            closeMobileDrawer();
          }
        });
      }

      const labelById = new Map();
      for (const link of tocLinks) {
        const id = link.getAttribute("data-toc-link");
        const label = link.getAttribute("data-toc-label") || link.textContent || "";
        if (id && label && !labelById.has(id)) {
          labelById.set(id, label.trim());
        }
        link.addEventListener("click", () => {
          if (id) setActive(id);
          closeMobileDrawer();
        });
      }

      function setActive(id) {
        for (const link of tocLinks) {
          const match = link.getAttribute("data-toc-link") === id;
          link.classList.toggle("is-active", match);
        }
        if (mobileCurrent && labelById.has(id)) {
          mobileCurrent.textContent = labelById.get(id);
        }
      }

      if (tocLinks.length > 0 && sections.length > 0 && typeof IntersectionObserver !== "undefined") {
        const observer = new IntersectionObserver(
          (entries) => {
            const visible = entries
              .filter((e) => e.isIntersecting)
              .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
            if (visible[0] && visible[0].target && visible[0].target.id) {
              setActive(visible[0].target.id);
            }
          },
          { rootMargin: "-118px 0px -58% 0px", threshold: 0 },
        );
        for (const sec of sections) observer.observe(sec);
      }
    })();
  </script>
</body>
</html>`;
}
