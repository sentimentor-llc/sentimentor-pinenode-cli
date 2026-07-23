// Unicode braille terminal canvas — 2×4 subpixels per terminal cell.
//
// The braille block (U+2800..U+28FF) packs 8 dots into a single glyph,
// so each terminal cell exposes 2 columns × 4 rows of subpixels. That
// gives an 80-column terminal ~160 horizontal × height*4 vertical
// resolution — enough to draw legible line charts and scatter plots
// without ncurses / native deps.
//
// This module is intentionally self-contained: no external plotting
// library, no color library beyond raw ANSI escape codes. It exposes
// just enough surface (plotDot, plotLine, plotMarker, render) for
// richReport.ts to build price / equity / drawdown charts on top.

/** Bit within the 8-dot braille cell for each subpixel coordinate.
 *  Braille dot numbering per Unicode 4.0:
 *    dot 1 (0x01) = (0,0)    dot 4 (0x08) = (1,0)
 *    dot 2 (0x02) = (0,1)    dot 5 (0x10) = (1,1)
 *    dot 3 (0x04) = (0,2)    dot 6 (0x20) = (1,2)
 *    dot 7 (0x40) = (0,3)    dot 8 (0x80) = (1,3)
 *  Encoded here as [x][y] → bit value. */
const BRAILLE_BITS: number[][] = [
  [0x01, 0x02, 0x04, 0x40], // x=0, y=0..3
  [0x08, 0x10, 0x20, 0x80], // x=1, y=0..3
];

/** A cell-level overlay marker. `char` is drawn AT the cell position,
 *  replacing whatever braille dots were there. Used for entry/exit
 *  markers on the price chart. */
interface Marker {
  char: string;
  color?: string; // ANSI SGR sequence (e.g. '\x1b[32m'); empty for default
}

export class BrailleCanvas {
  /** Cell dimensions — terminal columns × rows. */
  readonly widthCells: number;
  readonly heightCells: number;
  /** Subpixel dimensions — widthCells*2 × heightCells*4. */
  readonly widthPx: number;
  readonly heightPx: number;

  /** Braille dot bitmap, one Uint8 per cell (0x2800 base + this value). */
  private cells: Uint8Array;
  /** Optional cell-level marker layer. Wins over braille dots at render. */
  private markers: (Marker | null)[];
  /** ANSI color for each braille cell — applied when no marker is set.
   *  Empty string = default terminal color. */
  private cellColors: string[];

  constructor(widthCells: number, heightCells: number) {
    this.widthCells = widthCells;
    this.heightCells = heightCells;
    this.widthPx = widthCells * 2;
    this.heightPx = heightCells * 4;
    this.cells = new Uint8Array(widthCells * heightCells);
    this.markers = new Array(widthCells * heightCells).fill(null);
    this.cellColors = new Array(widthCells * heightCells).fill('');
  }

  /** Set a single subpixel. Coordinates are (0,0) at top-left. */
  plotDot(x: number, y: number, color: string = ''): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || xi >= this.widthPx || yi < 0 || yi >= this.heightPx) return;
    const cellX = xi >> 1;
    const cellY = yi >> 2;
    const subX = xi & 1;
    const subY = yi & 3;
    const idx = cellY * this.widthCells + cellX;
    this.cells[idx] |= BRAILLE_BITS[subX][subY];
    if (color) this.cellColors[idx] = color;
  }

  /** Bresenham line at subpixel resolution. Sets dots along the path. */
  plotLine(x1: number, y1: number, x2: number, y2: number, color: string = ''): void {
    let x = Math.round(x1);
    let y = Math.round(y1);
    const ex = Math.round(x2);
    const ey = Math.round(y2);
    const dx = Math.abs(ex - x);
    const dy = -Math.abs(ey - y);
    const sx = x < ex ? 1 : -1;
    const sy = y < ey ? 1 : -1;
    let err = dx + dy;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      this.plotDot(x, y, color);
      if (x === ex && y === ey) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  }

  /** Fill a solid rectangle in subpixel coords — used for the drawdown
   *  chart to shade the area under the zero line. */
  plotRect(x1: number, y1: number, x2: number, y2: number, color: string = ''): void {
    const [lo, hi] = x1 <= x2 ? [x1, x2] : [x2, x1];
    const [yLo, yHi] = y1 <= y2 ? [y1, y2] : [y2, y1];
    for (let xi = Math.round(lo); xi <= Math.round(hi); xi++) {
      for (let yi = Math.round(yLo); yi <= Math.round(yHi); yi++) {
        this.plotDot(xi, yi, color);
      }
    }
  }

  /** Place a cell-level marker glyph (e.g. ▲, ●). Overrides any braille
   *  content at that cell — used for trade entry/exit overlays where a
   *  distinct symbol is more legible than a plotted dot. */
  plotMarker(cellX: number, cellY: number, char: string, color: string = ''): void {
    const xi = Math.round(cellX);
    const yi = Math.round(cellY);
    if (xi < 0 || xi >= this.widthCells || yi < 0 || yi >= this.heightCells) return;
    this.markers[yi * this.widthCells + xi] = { char, color };
  }

  /** Convert a subpixel Y-coord to its containing cell row. */
  cellYForPx(y: number): number {
    return Math.floor(y / 4);
  }

  /** Convert a subpixel X-coord to its containing cell column. */
  cellXForPx(x: number): number {
    return Math.floor(x / 2);
  }

  /** Render each row into a string. Applies ANSI color per-cell.
   *  Callers stitch these into a full frame (with borders, labels,
   *  etc.) using their own layout code. */
  toRows(): string[] {
    const rows: string[] = [];
    const RESET = '\x1b[0m';
    for (let cy = 0; cy < this.heightCells; cy++) {
      const parts: string[] = [];
      let lastColor = '';
      for (let cx = 0; cx < this.widthCells; cx++) {
        const idx = cy * this.widthCells + cx;
        const marker = this.markers[idx];
        if (marker) {
          if (lastColor) { parts.push(RESET); lastColor = ''; }
          if (marker.color) { parts.push(marker.color); parts.push(marker.char); parts.push(RESET); }
          else parts.push(marker.char);
        } else {
          const bits = this.cells[idx];
          const glyph = String.fromCharCode(0x2800 + bits);
          const color = bits === 0 ? '' : this.cellColors[idx];
          if (color !== lastColor) {
            if (lastColor) parts.push(RESET);
            if (color) parts.push(color);
            lastColor = color;
          }
          parts.push(glyph);
        }
      }
      if (lastColor) parts.push(RESET);
      rows.push(parts.join(''));
    }
    return rows;
  }
}

// ── ANSI SGR helpers ─────────────────────────────────────────────────
// Small enough to inline; keeps kleur out of the plotter so this
// module can be dropped into other CLIs unmodified.

export const ansi = {
  reset: '\x1b[0m',
  bold:  '\x1b[1m',
  dim:   '\x1b[2m',
  red:     '\x1b[38;5;196m',
  green:   '\x1b[38;5;46m',
  emerald: '\x1b[38;5;42m',
  rose:    '\x1b[38;5;203m',
  cyan:    '\x1b[38;5;51m',
  blue:    '\x1b[38;5;33m',
  yellow:  '\x1b[38;5;220m',
  gray:    '\x1b[38;5;244m',
  white:   '\x1b[38;5;255m',
};

/** Map a linear scalar 0..1 → subpixel X-column of a canvas. */
export function scaleX(t: number, canvas: BrailleCanvas): number {
  return Math.max(0, Math.min(canvas.widthPx - 1, t * (canvas.widthPx - 1)));
}

/** Map a data value in [min..max] → subpixel Y-row (inverted so
 *  higher values plot at the top of the canvas). */
export function scaleY(v: number, min: number, max: number, canvas: BrailleCanvas): number {
  if (max === min) return canvas.heightPx / 2;
  const t = (v - min) / (max - min);
  return Math.max(0, Math.min(canvas.heightPx - 1, (1 - t) * (canvas.heightPx - 1)));
}

/** Format a number for Y-axis label rendering. Two decimal places
 *  under 10k, k/m/b suffixes above. */
export function fmtAxis(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${Math.round(n).toLocaleString('en-US')}`;
  return n.toFixed(abs < 10 ? 2 : abs < 100 ? 2 : 0);
}
