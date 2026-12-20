import { CURATED_LIST_SPECS } from "./types.js";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Safely serializes JSON for embedding inside a <script type="application/json"> tag
 * so HTML/script breakouts (</script>, <!--, etc.) are structurally impossible.
 */
export function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

export function buildStrictCsp(nonce: string): string {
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

export function shortenMint(mint: string): string {
  if (mint.length <= 12) return mint;
  return `${mint.slice(0, 6)}...${mint.slice(-4)}`;
}

export function formatUpdatedDate(updatedAt: number): string {
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return "—";
  return new Date(updatedAt).toISOString().slice(0, 10);
}

export function formatSourceLabel(source: string): string {
  switch (source) {
    case "pennysia":
      return "Pennysia";
    case "tokens.xyz":
      return "tokens.xyz";
    case "jupiter":
      return "Jupiter";
    case "coingecko":
      return "CoinGecko";
    case "kv-override":
      return "Override";
    default:
      return source;
  }
}

export function formatListLabel(listId: string): string {
  const spec = CURATED_LIST_SPECS.find((s) => s.id === listId);
  return spec ? spec.label : listId;
}

export function formatPriceUsd(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return "—";
  if (price === 0) return "$0.00";
  const abs = Math.abs(price);
  if (abs >= 1000) {
    return `$${price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (abs >= 1) {
    return `$${price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    })}`;
  }
  if (abs >= 0.01) {
    return `$${price.toFixed(4)}`;
  }
  if (abs >= 0.0001) {
    return `$${price.toFixed(6)}`;
  }
  return `$${price.toPrecision(3)}`;
}

export function formatChangePct(pct: number | null): {
  text: string;
  tone: "pos" | "neg" | "flat";
} {
  if (pct === null || !Number.isFinite(pct)) {
    return { text: "—", tone: "flat" };
  }
  const rounded = Math.abs(pct) >= 100 ? pct.toFixed(1) : pct.toFixed(2);
  if (pct > 0) {
    return { text: `+${rounded}%`, tone: "pos" };
  }
  if (pct < 0) {
    return { text: `${rounded}%`, tone: "neg" };
  }
  return { text: "0.00%", tone: "flat" };
}

export function formatCompactUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(abs < 10 ? 2 : 0)}`;
}

export function formatCompactNumber(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function formatInteger(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return Math.trunc(value).toLocaleString("en-US");
}

export const SHARED_THEME_CSS = `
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
      --warn-bg: rgba(245, 158, 11, 0.12);
      --warn-border: rgba(245, 158, 11, 0.32);
      --warn-text: #fbbf24;
      --danger-bg: rgba(239, 68, 68, 0.12);
      --danger-border: rgba(239, 68, 68, 0.32);
      --danger-text: #f87171;
      --pos: #34d399;
      --neg: #f87171;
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
        --warn-bg: rgba(217, 119, 6, 0.1);
        --warn-border: rgba(217, 119, 6, 0.28);
        --warn-text: #b45309;
        --danger-bg: rgba(220, 38, 38, 0.08);
        --danger-border: rgba(220, 38, 38, 0.25);
        --danger-text: #b91c1c;
        --pos: #047857;
        --neg: #b91c1c;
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
      --warn-bg: rgba(217, 119, 6, 0.1);
      --warn-border: rgba(217, 119, 6, 0.28);
      --warn-text: #b45309;
      --danger-bg: rgba(220, 38, 38, 0.08);
      --danger-border: rgba(220, 38, 38, 0.25);
      --danger-text: #b91c1c;
      --pos: #047857;
      --neg: #b91c1c;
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
      max-width: 1320px;
      margin: 0 auto;
      padding: 24px 20px 64px;
    }

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 20px;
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

    .btn-primary {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 36px;
      padding: 0 14px;
      border-radius: 8px;
      border: 1px solid var(--accent);
      background: var(--accent);
      color: var(--accent-ink);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      transition: opacity 120ms ease;
    }

    .btn-primary:hover { opacity: 0.9; }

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
      white-space: nowrap;
    }

    .badge-verified {
      background: var(--verified-bg);
      border-color: var(--verified-border);
      color: var(--verified-text);
    }

    .badge-listed {
      background: var(--pill-bg);
      border-color: var(--pill-border);
      color: var(--text-secondary);
    }

    .badge-warn {
      background: var(--warn-bg);
      border-color: var(--warn-border);
      color: var(--warn-text);
    }

    .badge-danger {
      background: var(--danger-bg);
      border-color: var(--danger-border);
      color: var(--danger-text);
    }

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
      font-size: 11px;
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
      gap: 7px;
      padding: 4px 8px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      color: var(--text);
      font-family: var(--font-mono);
      font-size: 11.5px;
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
      font-size: 10.5px;
      color: var(--text-muted);
    }

    .mint-copy.is-copied .copy-label { color: var(--verified-text); }

    .tone-pos { color: var(--pos); }
    .tone-neg { color: var(--neg); }
    .tone-flat { color: var(--text-muted); }

    .footer {
      margin-top: 28px;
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
`;
