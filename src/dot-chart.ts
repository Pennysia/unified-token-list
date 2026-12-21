/**
 * Pennysia's signature LED dot-matrix chart geometry — ported cleanly from
 * the main web app (`DotSpark` + `pixel-dots.ts`) using pure SVG attributes
 * (zero inline styles, strict CSP compatible).
 */

export const DOT_COLS = 54;
export const DOT_ROWS = 20;
export const DOT_LEVELS = 8;
export const DOT_SCALE = 0.7;
export const LIST_DOT_COLS = 60;
export const LIST_DOT_ROWS = 16;
export const LIST_DOT_SCALE = 0.52;
export const DOT_PITCH_X = 5.55;
export const DOT_PITCH_Y = 4.4;
export const DOT_HALO_WIDTH = 13 * DOT_SCALE;
export const DOT_CORE_WIDTH = 6.5 * DOT_SCALE;

export interface DotGridSpec {
  readonly cols: number;
  readonly rows: number;
  readonly scale: number;
}

export interface DotFieldResult {
  readonly levels: readonly string[];
  readonly end: { readonly x: number; readonly y: number };
}

/** Dot diameter at a depth level: 4.4 px on the line, tapering to 1.4 px at the base. */
export function dotSize(level: number): number {
  return 4.4 - (3 * level) / (DOT_LEVELS - 1);
}

/** Dot opacity at a depth level: 1.0 on the line, then 0.34 tapering to 0.05 at the base. */
export function dotOpacity(level: number): number {
  const raw =
    level === 0 ? 1 : 0.34 - (0.29 * (level - 1)) / (DOT_LEVELS - 2);
  return Math.round(raw * 100) / 100;
}

/** Scaled physical stroke width (CSS px) for a depth level. */
export function scaledDotWidth(level: number, scale: number = DOT_SCALE): number {
  return Math.round(dotSize(Math.max(0, level)) * scale * 100) / 100;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Computes 8-level LED dot-matrix SVG paths (`M x y h0`) inside a rectangular
 * box (`x`, `y`, `width`, `height`) from real observed values.
 * Uses Pennysia's light 3-point moving average to smooth single-tick spikes
 * while preserving the real trend shape.
 */
export function buildDotMatrixField(
  values: readonly number[],
  box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  grid: { readonly cols: number; readonly rows: number },
  options: {
    readonly headroomRatio?: number;
    readonly floorRatio?: number;
    readonly range?: readonly [number, number];
  } = {},
): DotFieldResult {
  const cols = Math.max(2, Math.trunc(grid.cols));
  const rows = Math.max(2, Math.trunc(grid.rows));

  const smooth = values.map((_, i) => {
    const start = Math.max(0, i - 1);
    const stop = Math.min(values.length, i + 2);
    let sum = 0;
    for (let j = start; j < stop; j += 1) {
      sum += values[j] ?? 0;
    }
    return sum / (stop - start);
  });

  let lo = options.range ? options.range[0] : smooth[0]!;
  let hi = options.range ? options.range[1] : smooth[0]!;
  if (!options.range) {
    for (const v of smooth) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  const span = hi - lo || 1;
  const headroom = options.headroomRatio ?? 0.1;
  const floor = options.floorRatio ?? 0.28;
  const activeRatio = Math.max(0.1, 1 - headroom - floor);

  const yOf = (v: number): number =>
    box.y + (headroom + (1 - (v - lo) / span) * activeRatio) * box.height;

  const at = (fraction: number): number => {
    const pos = fraction * (smooth.length - 1);
    const idx = Math.floor(pos);
    const a = smooth[idx] ?? 0;
    const b = smooth[Math.min(idx + 1, smooth.length - 1)] ?? a;
    return a + (b - a) * (pos - idx);
  };

  const pitchX = box.width / cols;
  const pitchY = box.height / rows;
  const levels: string[] = Array.from({ length: DOT_LEVELS }, () => "");
  let end = { x: box.x, y: box.y + box.height / 2 };

  for (let c = 0; c < cols; c += 1) {
    const x = round1(box.x + (c + 0.5) * pitchX);
    const lineY = yOf(at(c / (cols - 1)));
    const first = Math.max(
      0,
      Math.min(rows - 1, Math.ceil((lineY - box.y - pitchY / 2) / pitchY - 0.5)),
    );

    for (let r = first; r < rows; r += 1) {
      const y = round1(box.y + (r + 0.5) * pitchY);
      const depth = (r - first - 1) / Math.max(1, rows - 2 - first);
      const level =
        r === first
          ? 0
          : 1 +
            Math.min(DOT_LEVELS - 2, Math.floor(depth * (DOT_LEVELS - 1)));
      levels[level] = `${levels[level] ?? ""}M${x} ${y}h0`;
    }

    if (c === cols - 1) {
      end = { x, y: round1(box.y + (first + 0.5) * pitchY) };
    }
  }

  return { levels, end };
}

/**
 * Resolves Pennysia main-app semantic chart tone color (`DotSpark.tsx`):
 * negative -> `--chart-down` (#ea3943), zero/positive -> `--chart-up` (#019e64 light / #16c784 dark).
 */
export function resolveChartToneColor(tone: "pos" | "neg" | "flat"): string {
  return tone === "neg" ? "var(--chart-down)" : "var(--chart-up)";
}

/**
 * Renders the 8-level LED dot-matrix `<path>` layers + glowing terminal dot
 * as pure SVG markup (no wrapper `<svg>`).
 */
export function renderDotMatrixPathsMarkup(
  field: DotFieldResult,
  color: string,
  scale: number = DOT_SCALE,
  idPrefix?: string,
  options?: { readonly omitEndDot?: boolean },
): string {
  const parts: string[] = [];
  for (let i = 0; i < DOT_LEVELS; i += 1) {
    const d = field.levels[i] ?? "";
    const idAttr = idPrefix ? ` id="${idPrefix}-lvl-${i}"` : "";
    const w = scaledDotWidth(i, scale);
    const op = dotOpacity(i);
    if (d || idPrefix) {
      parts.push(
        `<path${idAttr} d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-opacity="${op}" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`,
      );
    }
  }
  if (!options?.omitEndDot) {
    const haloW = Math.round(13 * scale * 100) / 100;
    const coreW = Math.round(6.5 * scale * 100) / 100;
    const haloId = idPrefix ? ` id="${idPrefix}-end-halo"` : "";
    const coreId = idPrefix ? ` id="${idPrefix}-end-core"` : "";
    parts.push(
      `<path${haloId} d="M${field.end.x} ${field.end.y}h0" fill="none" stroke="${color}" stroke-width="${haloW}" stroke-opacity="0.22" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`,
    );
    parts.push(
      `<path${coreId} d="M${field.end.x} ${field.end.y}h0" fill="none" stroke="${color}" stroke-width="${coreW}" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`,
    );
  }
  return parts.join("");
}
