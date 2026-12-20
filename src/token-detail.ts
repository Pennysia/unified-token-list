import {
  CURATED_LIST_SPECS,
  isSafeHttpsUrl,
  type RegistryToken,
  resolveUpbAppUrl,
} from "./types.js";
import {
  buildStrictCsp,
  escapeHtml,
  formatChangePct,
  formatCompactNumber,
  formatCompactUsd,
  formatInteger,
  formatPriceUsd,
  formatUpdatedDate,
  SHARED_THEME_CSS,
} from "./ui-shared.js";

export interface TokenDetailRenderInput {
  token: RegistryToken;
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

function buildAuthorityBadge(
  revoked: boolean | null,
): { label: string; className: string } {
  if (revoked === true) {
    return { label: "Revoked", className: "badge badge-verified" };
  }
  if (revoked === false) {
    return { label: "Active", className: "badge badge-warn" };
  }
  return { label: "Unknown", className: "badge badge-listed" };
}

function buildAdvisoryBadge(
  advisory: RegistryToken["advisory"],
): { label: string; className: string } {
  if (advisory === "flagged") {
    return { label: "Flagged", className: "badge badge-danger" };
  }
  return { label: "None", className: "badge badge-verified" };
}

function formatOrganicScore(score: number | null): string {
  if (score === null || !Number.isFinite(score)) return "—";
  return `${score.toFixed(1)} / 100`;
}

export function renderTokenDetailHtml(input: TokenDetailRenderInput): string {
  const { token, updatedAt, nonce } = input;
  const tradeBaseUrl = resolveUpbAppUrl(input.upbAppUrl);
  const safeTradeBaseUrl = escapeHtml(tradeBaseUrl);
  const safeNonce = escapeHtml(nonce);

  const safeSymbol = escapeHtml(token.symbol);
  const safeName = escapeHtml(token.name);
  const safeMint = escapeHtml(token.mint);
  const monogram = escapeHtml(token.symbol.slice(0, 2).toUpperCase());
  const tradeHref = escapeHtml(
    `${tradeBaseUrl}/t/${encodeURIComponent(token.symbol)}`,
  );
  const solscanHref = escapeHtml(
    `https://solscan.io/token/${encodeURIComponent(token.mint)}`,
  );
  const websiteHref =
    token.website && isSafeHttpsUrl(token.website)
      ? escapeHtml(token.website)
      : null;

  const avatarMarkup =
    token.logoUrl && isSafeHttpsUrl(token.logoUrl)
      ? `<span class="hero-avatar" data-avatar><img class="hero-logo" src="${escapeHtml(token.logoUrl)}" alt="${safeSymbol} icon" width="52" height="52" decoding="async" referrerpolicy="no-referrer" /><span class="hero-monogram" hidden>${monogram}</span></span>`
      : `<span class="hero-avatar"><span class="hero-monogram">${monogram}</span></span>`;

  const statusPill =
    token.status === "verified"
      ? `<span class="badge badge-verified">Verified</span>`
      : `<span class="badge badge-listed">Listed</span>`;

  const programPill =
    token.program === "token-2022"
      ? `<span class="pill pill-program">Token-2022</span>`
      : `<span class="pill pill-program pill-spl">SPL Token</span>`;

  const decimalsText =
    token.decimals !== null ? `${token.decimals} decimals` : "— decimals";

  const change1h = formatChangePct(token.market.change1hPct);
  const change24h = formatChangePct(token.market.change24hPct);
  const change7d = formatChangePct(token.market.change7dPct);

  const rankText =
    token.market.marketCapRank !== null
      ? `#${token.market.marketCapRank.toLocaleString("en-US")}`
      : "—";

  const mintAuth = buildAuthorityBadge(token.risk.mintAuthorityRevoked);
  const freezeAuth = buildAuthorityBadge(token.risk.freezeAuthorityRevoked);
  const advisoryBadge = buildAdvisoryBadge(token.advisory);

  const attestations = [
    {
      id: "pennysia",
      label: "Pennysia Curated",
      detail: "Canonical Pennysia Prime Broker curated registry",
      attested: token.sources.includes("pennysia"),
    },
    {
      id: "tokens.xyz",
      label: "Solana Foundation (tokens.xyz)",
      detail: "Solana Foundation curated asset lists",
      attested: token.sources.includes("tokens.xyz"),
    },
    {
      id: "jupiter",
      label: "Jupiter Verified",
      detail: "Jupiter Tokens API v2 verified tag & on-chain audit",
      attested: token.sources.includes("jupiter"),
    },
    {
      id: "coingecko",
      label: "CoinGecko",
      detail: "CoinGecko Solana ecosystem market coverage",
      attested: token.sources.includes("coingecko"),
    },
  ];

  const attestationRowsHtml = attestations
    .map(
      (a) => `<div class="attest-row">
        <div>
          <div class="attest-name">${escapeHtml(a.label)}</div>
          <div class="attest-detail">${escapeHtml(a.detail)}</div>
        </div>
        <span class="${a.attested ? "badge badge-verified" : "badge badge-listed"}">${a.attested ? "Attested" : "Not Listed"}</span>
      </div>`,
    )
    .join("\n");

  const categoryCardsHtml =
    token.lists.length > 0
      ? token.lists
          .map((listId) => {
            const spec = CURATED_LIST_SPECS.find((s) => s.id === listId);
            const label = spec ? spec.label : listId;
            const desc = spec ? spec.description : "Curated Solana category";
            return `<div class="cat-chip">
              <span class="cat-label">${escapeHtml(label)}</span>
              <span class="cat-desc">${escapeHtml(desc)}</span>
            </div>`;
          })
          .join("\n")
      : `<div class="muted-note">No curated category tags assigned.</div>`;

  const notesMarkup = token.notes
    ? `<p class="notes-body">${escapeHtml(token.notes)}</p>`
    : `<p class="muted-note">No special curation notes recorded for this mint.</p>`;

  const overrideNote = token.sources.includes("kv-override")
    ? `<div class="override-banner">Operator override active for this mint.</div>`
    : "";

  const updatedDate = escapeHtml(formatUpdatedDate(updatedAt));

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeSymbol} (${safeName}) — Pennysia Token Directory</title>
  <meta name="description" content="${safeName} (${safeSymbol}) Solana mint details, market metrics, risk signals, and source attestations on Pennysia." />
  <meta name="color-scheme" content="dark light" />
  <style nonce="${safeNonce}">
${SHARED_THEME_CSS}
    .shell { max-width: 1120px; }

    .breadcrumb {
      padding: 20px 0 12px;
    }

    .back-link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--text-secondary);
      text-decoration: none;
      font-size: 13px;
      font-weight: 500;
    }

    .back-link:hover { color: var(--text); }

    .identity-card {
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 22px 24px;
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 20px;
    }

    .identity-main {
      display: flex;
      align-items: flex-start;
      gap: 16px;
      min-width: 0;
    }

    .hero-avatar {
      width: 52px;
      height: 52px;
      border-radius: 999px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      overflow: hidden;
      flex: 0 0 52px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .hero-logo {
      width: 52px;
      height: 52px;
      object-fit: cover;
      display: block;
    }

    .hero-monogram {
      font-size: 17px;
      font-weight: 700;
      color: var(--text-secondary);
    }

    .identity-heading {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .identity-heading h1 {
      margin: 0;
      font-size: 26px;
      font-weight: 650;
      letter-spacing: -0.03em;
      line-height: 1.15;
    }

    .identity-name {
      color: var(--text-secondary);
      font-size: 14px;
      margin-top: 3px;
    }

    .identity-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-top: 12px;
    }

    .mint-full {
      word-break: break-all;
    }

    .identity-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }

    .section {
      margin-top: 20px;
    }

    .section-title {
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      color: var(--text-muted);
      margin: 0 0 10px;
    }

    .metric-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
    }

    .metric-card {
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: 11px;
      padding: 13px 15px;
    }

    .metric-label {
      font-size: 11.5px;
      color: var(--text-muted);
    }

    .metric-value {
      font-size: 18px;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.02em;
      margin-top: 3px;
    }

    .metric-sub {
      font-size: 11.5px;
      color: var(--text-muted);
      margin-top: 2px;
      font-variant-numeric: tabular-nums;
    }

    .two-col {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
      margin-top: 20px;
    }

    .panel {
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 18px 20px;
    }

    .risk-list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }

    .risk-item {
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: 9px;
      padding: 11px 13px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      align-items: flex-start;
    }

    .risk-label {
      font-size: 11.5px;
      color: var(--text-muted);
    }

    .risk-score {
      font-size: 15px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }

    .attest-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .attest-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 9px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
    }

    .attest-name {
      font-weight: 600;
      font-size: 13px;
    }

    .attest-detail {
      font-size: 11.5px;
      color: var(--text-muted);
    }

    .override-banner {
      margin-top: 10px;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid var(--program-border);
      background: var(--program-bg);
      color: var(--program-text);
      font-size: 12px;
      font-weight: 500;
    }

    .cat-list {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .cat-chip {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 9px 12px;
      border-radius: 9px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
    }

    .cat-label {
      font-weight: 600;
      font-size: 12.5px;
    }

    .cat-desc {
      font-size: 11.5px;
      color: var(--text-muted);
    }

    .notes-body {
      margin: 0;
      color: var(--text-secondary);
      font-size: 13.5px;
      line-height: 1.6;
    }

    .muted-note {
      margin: 0;
      color: var(--text-muted);
      font-size: 13px;
    }

    @media (max-width: 860px) {
      .metric-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .two-col { grid-template-columns: 1fr; }
    }

    @media (max-width: 520px) {
      .risk-list { grid-template-columns: 1fr; }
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

    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a class="back-link" href="/">&larr; Back to Directory</a>
    </nav>

    <section class="identity-card" aria-label="Token identity">
      <div class="identity-main">
        ${avatarMarkup}
        <div>
          <div class="identity-heading">
            <h1>${safeSymbol}</h1>
            ${statusPill}
            ${programPill}
            <span class="pill">${escapeHtml(decimalsText)}</span>
          </div>
          <div class="identity-name">${safeName}</div>
          <div class="identity-meta">
            <button type="button" class="mint-copy" data-copy-mint="${safeMint}" title="Copy full Solana mint address" aria-label="Copy ${safeSymbol} mint address">
              <code class="mint-full">${safeMint}</code>
              <span class="copy-label">Copy</span>
            </button>
            <a class="btn-ghost" href="${solscanHref}" target="_blank" rel="noopener noreferrer">Solscan &nearr;</a>
            ${websiteHref ? `<a class="btn-ghost" href="${websiteHref}" target="_blank" rel="noopener noreferrer">Website &nearr;</a>` : ""}
          </div>
        </div>
      </div>
      <div class="identity-actions">
        <a class="btn-primary" href="${tradeHref}" target="_blank" rel="noopener noreferrer">Trade on Pennysia &rarr;</a>
      </div>
    </section>

    <section class="section" aria-label="Market and supply metrics">
      <h2 class="section-title">Market &amp; Supply</h2>
      <div class="metric-grid">
        <div class="metric-card">
          <div class="metric-label">Live Price</div>
          <div class="metric-value">${escapeHtml(formatPriceUsd(token.market.priceUsd))}</div>
          <div class="metric-sub">USD spot</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">1h Change</div>
          <div class="metric-value tone-${change1h.tone}">${escapeHtml(change1h.text)}</div>
          <div class="metric-sub">Rolling 1 hour</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">24h Change</div>
          <div class="metric-value tone-${change24h.tone}">${escapeHtml(change24h.text)}</div>
          <div class="metric-sub">Rolling 24 hours</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">7d Change</div>
          <div class="metric-value tone-${change7d.tone}">${escapeHtml(change7d.text)}</div>
          <div class="metric-sub">Rolling 7 days</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Market Cap</div>
          <div class="metric-value">${escapeHtml(formatCompactUsd(token.market.marketCapUsd))}</div>
          <div class="metric-sub">Rank ${escapeHtml(rankText)}</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">FDV</div>
          <div class="metric-value">${escapeHtml(formatCompactUsd(token.market.fdvUsd))}</div>
          <div class="metric-sub">Fully diluted valuation</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">24h Volume</div>
          <div class="metric-value">${escapeHtml(formatCompactUsd(token.market.volume24hUsd))}</div>
          <div class="metric-sub">Reported 24h turnover</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Liquidity</div>
          <div class="metric-value">${escapeHtml(formatCompactUsd(token.market.liquidityUsd))}</div>
          <div class="metric-sub">On-chain DEX depth</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Holders</div>
          <div class="metric-value">${escapeHtml(formatInteger(token.market.holders))}</div>
          <div class="metric-sub">Token accounts</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Circulating Supply</div>
          <div class="metric-value">${escapeHtml(formatCompactNumber(token.market.circulatingSupply))}</div>
          <div class="metric-sub">${safeSymbol}</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Total Supply</div>
          <div class="metric-value">${escapeHtml(formatCompactNumber(token.market.totalSupply))}</div>
          <div class="metric-sub">${safeSymbol}</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Max Supply</div>
          <div class="metric-value">${escapeHtml(formatCompactNumber(token.market.maxSupply))}</div>
          <div class="metric-sub">${safeSymbol}</div>
        </div>
      </div>
    </section>

    <div class="two-col">
      <section class="panel" aria-label="Risk signals">
        <h2 class="section-title">Risk &amp; Safety Signals</h2>
        <div class="risk-list">
          <div class="risk-item">
            <span class="risk-label">Mint Authority</span>
            <span class="${mintAuth.className}">${mintAuth.label}</span>
          </div>
          <div class="risk-item">
            <span class="risk-label">Freeze Authority</span>
            <span class="${freezeAuth.className}">${freezeAuth.label}</span>
          </div>
          <div class="risk-item">
            <span class="risk-label">Operator Advisory</span>
            <span class="${advisoryBadge.className}">${advisoryBadge.label}</span>
          </div>
          <div class="risk-item">
            <span class="risk-label">Organic Score</span>
            <span class="risk-score">${escapeHtml(formatOrganicScore(token.risk.organicScore))}</span>
          </div>
        </div>
        ${overrideNote}
      </section>

      <section class="panel" aria-label="Source attestation matrix">
        <h2 class="section-title">Source Attestation Matrix</h2>
        <div class="attest-list">
          ${attestationRowsHtml}
        </div>
      </section>
    </div>

    <div class="two-col">
      <section class="panel" aria-label="Curated categories">
        <h2 class="section-title">Curated Categories</h2>
        <div class="cat-list">
          ${categoryCardsHtml}
        </div>
      </section>

      <section class="panel" aria-label="Curation notes">
        <h2 class="section-title">Curation Notes</h2>
        ${notesMarkup}
      </section>
    </div>

    <footer class="footer">
      <div>Registry updated ${updatedDate}. Always verify the mint address before signing transactions.</div>
      <div>Market data and token artwork provided by CoinGecko where available. <a href="${safeTradeBaseUrl}" target="_blank" rel="noopener noreferrer">upb.pennysia.com</a></div>
    </footer>
  </div>

  <script nonce="${safeNonce}">
    (() => {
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

      const themeToggle = document.getElementById("theme-toggle");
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

export function renderTokenNotFoundHtml(
  input: TokenNotFoundRenderInput,
): string {
  const safeNonce = escapeHtml(input.nonce);
  const tradeBaseUrl = resolveUpbAppUrl(input.upbAppUrl);
  const safeTradeBaseUrl = escapeHtml(tradeBaseUrl);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Token Not Found — Pennysia Token Directory</title>
  <meta name="color-scheme" content="dark light" />
  <style nonce="${safeNonce}">
${SHARED_THEME_CSS}
    .shell { max-width: 960px; }
    .not-found {
      margin: 64px auto;
      max-width: 520px;
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 32px 28px;
      text-align: center;
    }
    .not-found-code {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-muted);
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .not-found h1 {
      margin: 8px 0 10px;
      font-size: 24px;
      letter-spacing: -0.02em;
    }
    .not-found p {
      margin: 0 0 22px;
      color: var(--text-secondary);
      font-size: 14px;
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
        <a class="btn-ghost" href="${safeTradeBaseUrl}" target="_blank" rel="noopener noreferrer">Open Prime Broker &rarr;</a>
      </div>
    </header>

    <main class="not-found">
      <div class="not-found-code">404 &middot; Not Found</div>
      <h1>Token Not Found</h1>
      <p>This Solana mint is not listed in the Pennysia Token Directory or is unavailable.</p>
      <a class="btn-primary" href="/">&larr; Back to Directory</a>
    </main>
  </div>
</body>
</html>`;
}
