// Chart renderers for raw OHLCV bar series (the shape returned by
// `pn run fetch` before any strategy is applied). Reuses the same
// BrailleCanvas primitive used by the backtest rich report so the
// visual language stays consistent — same axis labels, same colors,
// same braille glyph density — but the domain data is different
// (bars vs a full backtest report), so the section builders live in
// their own module rather than being folded into richReport.ts.
//
// Exposed sections mirror the --chart-* flags on `pn run fetch`:
//   line    → close price connected line
//   scatter → close price dots (each bar is a subpixel)
//   bar     → volume vertical bars (one column per fetched bar)
//   table   → summary stats (first / last / min / max / mean / stdev / % change)

import { ansi, BrailleCanvas, fmtAxis, scaleX, scaleY } from './plotting/canvas.js';

interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  symbol?: string;
  timeframe?: string;
}

export interface BarsChartFlags {
  line?: boolean;
  bar?: boolean;
  scatter?: boolean;
  table?: boolean;
}

export function anyBarsChartRequested(flags: BarsChartFlags): boolean {
  return !!(flags.line || flags.bar || flags.scatter || flags.table);
}

// ── Terminal width + layout constants ─────────────────────────────────

function termWidth(): number {
  const w = process.stdout.columns;
  return Number.isFinite(w) && (w as number) > 40 ? (w as number) : 100;
}

const LEFT = '  ';
const AXIS_WIDTH = 8;

// ── SECTION: summary table ────────────────────────────────────────────

function renderSummary(bars: Bar[]): string[] {
  const lines: string[] = [];
  lines.push(`${LEFT}${ansi.bold}SUMMARY${ansi.reset}`);
  if (bars.length === 0) {
    lines.push(`${LEFT}  ${ansi.dim}no bars${ansi.reset}`);
    lines.push('');
    return lines;
  }
  const closes = bars.map(b => b.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const first = closes[0];
  const last = closes[closes.length - 1];
  const mean = closes.reduce((a, b) => a + b, 0) / closes.length;
  const variance = closes.reduce((a, b) => a + (b - mean) ** 2, 0) / closes.length;
  const stdev = Math.sqrt(variance);
  const pct = first > 0 ? ((last - first) / first) * 100 : 0;
  const pctColor = pct >= 0 ? ansi.emerald : ansi.rose;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  const row = (k: string, v: string) => `${LEFT}  ${k.padEnd(18)}${v}`;
  lines.push(row('Bars',        `${bars.length}`));
  lines.push(row('Symbol',      `${bars[0].symbol || '—'}`));
  lines.push(row('Timeframe',   `${bars[0].timeframe || '—'}`));
  lines.push(row('From → to',   `${iso(bars[0].time)} → ${iso(bars[bars.length - 1].time)}`));
  lines.push(row('First close', `${first.toFixed(2)}`));
  lines.push(row('Last close',  `${last.toFixed(2)}   ${pctColor}(${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)${ansi.reset}`));
  lines.push(row('Min / max',   `${min.toFixed(2)} / ${max.toFixed(2)}`));
  lines.push(row('Mean',        `${mean.toFixed(2)}`));
  lines.push(row('Stdev',       `${stdev.toFixed(2)}`));
  lines.push('');
  return lines;
}

// ── Chart framing (shared by line / scatter / volume) ────────────────

function frameChart(canvas: BrailleCanvas, yMin: number, yMax: number, times: number[], ySuffix: string = ''): string[] {
  const rows = canvas.toRows();
  const out: string[] = [];
  const maxLabel = `${fmtAxis(yMax)}${ySuffix}`;
  const minLabel = `${fmtAxis(yMin)}${ySuffix}`;
  const pad = (s: string) => s.padStart(AXIS_WIDTH);
  rows.forEach((row, i) => {
    const label = i === 0 ? maxLabel : i === rows.length - 1 ? minLabel : '';
    out.push(`${LEFT}${ansi.dim}${pad(label)}${ansi.reset} ${row}`);
  });
  if (times.length >= 2) {
    const startD = new Date(times[0]).toISOString().slice(0, 10);
    const midD = new Date(times[Math.floor(times.length / 2)]).toISOString().slice(0, 10);
    const endD = new Date(times[times.length - 1]).toISOString().slice(0, 10);
    const chartW = canvas.widthCells;
    let line = ' '.repeat(chartW);
    line = replaceAt(line, 0, startD);
    line = replaceAt(line, Math.floor(chartW / 2 - midD.length / 2), midD);
    line = replaceAt(line, chartW - endD.length, endD);
    out.push(`${LEFT}${' '.repeat(AXIS_WIDTH)} ${ansi.dim}${line}${ansi.reset}`);
  }
  return out;
}

function replaceAt(base: string, at: number, sub: string): string {
  const start = Math.max(0, at);
  const end = Math.min(base.length, start + sub.length);
  return base.slice(0, start) + sub.slice(0, end - start) + base.slice(end);
}

// ── SECTION: price scatter (close dots) ──────────────────────────────

function renderScatter(bars: Bar[]): string[] {
  const lines: string[] = [];
  if (bars.length === 0) return lines;
  const chartCols = Math.max(40, termWidth() - AXIS_WIDTH - LEFT.length - 2);
  const canvas = new BrailleCanvas(chartCols, 12);
  const closes = bars.map(b => b.close);
  const yMin = Math.min(...closes);
  const yMax = Math.max(...closes);
  const xN = bars.length - 1;
  for (let i = 0; i < bars.length; i++) {
    const x = scaleX(xN === 0 ? 0.5 : i / xN, canvas);
    const y = scaleY(bars[i].close, yMin, yMax, canvas);
    canvas.plotDot(x, y, ansi.cyan);
  }
  lines.push(`${LEFT}${ansi.bold}PRICE${ansi.reset}  ${ansi.dim}(close · scatter)${ansi.reset}`);
  lines.push(...frameChart(canvas, yMin, yMax, bars.map(b => b.time)));
  lines.push('');
  return lines;
}

// ── SECTION: price line (connected close) ────────────────────────────

function renderLine(bars: Bar[]): string[] {
  const lines: string[] = [];
  if (bars.length < 2) return lines;
  const chartCols = Math.max(40, termWidth() - AXIS_WIDTH - LEFT.length - 2);
  const canvas = new BrailleCanvas(chartCols, 12);
  const closes = bars.map(b => b.close);
  const yMin = Math.min(...closes);
  const yMax = Math.max(...closes);
  const xN = bars.length - 1;
  for (let i = 1; i < bars.length; i++) {
    const x1 = scaleX((i - 1) / xN, canvas);
    const y1 = scaleY(bars[i - 1].close, yMin, yMax, canvas);
    const x2 = scaleX(i / xN, canvas);
    const y2 = scaleY(bars[i].close, yMin, yMax, canvas);
    const color = bars[i].close >= bars[i - 1].close ? ansi.emerald : ansi.rose;
    canvas.plotLine(x1, y1, x2, y2, color);
  }
  lines.push(`${LEFT}${ansi.bold}PRICE${ansi.reset}  ${ansi.dim}(close · connected)${ansi.reset}`);
  lines.push(...frameChart(canvas, yMin, yMax, bars.map(b => b.time)));
  lines.push('');
  return lines;
}

// ── SECTION: volume vertical bars ────────────────────────────────────

function renderVolume(bars: Bar[]): string[] {
  const lines: string[] = [];
  if (bars.length === 0) return lines;
  const chartCols = Math.max(40, termWidth() - AXIS_WIDTH - LEFT.length - 2);
  const canvas = new BrailleCanvas(chartCols, 6);
  const vols = bars.map(b => b.volume);
  const yMin = 0;
  const yMax = Math.max(...vols) || 1;
  const xN = bars.length - 1;
  const zeroY = scaleY(0, yMin, yMax, canvas);
  for (let i = 0; i < bars.length; i++) {
    const x = scaleX(xN === 0 ? 0.5 : i / xN, canvas);
    const y = scaleY(bars[i].volume, yMin, yMax, canvas);
    // Volume tint follows close-direction so the eye can pair a big
    // volume bar with an up or down move at the same x.
    const color = i > 0 && bars[i].close < bars[i - 1].close ? ansi.rose : ansi.emerald;
    canvas.plotLine(x, zeroY, x, y, color);
  }
  lines.push(`${LEFT}${ansi.bold}VOLUME${ansi.reset}  ${ansi.dim}(bar height = per-bar volume)${ansi.reset}`);
  lines.push(...frameChart(canvas, yMin, yMax, bars.map(b => b.time)));
  lines.push('');
  return lines;
}

// ── Public entry point ───────────────────────────────────────────────

export function printBarsReport(
  bars: Bar[],
  charts: BarsChartFlags = { line: true, bar: true, scatter: false, table: true },
  out: NodeJS.WriteStream = process.stdout,
): void {
  const t0 = Date.now();
  const sections: string[] = [''];
  if (charts.table)   sections.push(...renderSummary(bars));
  if (charts.bar)     sections.push(...renderVolume(bars));
  if (charts.scatter) sections.push(...renderScatter(bars));
  if (charts.line)    sections.push(...renderLine(bars));
  sections.push(`${LEFT}${ansi.dim}${bars.length} bars · rendered in ${Date.now() - t0}ms${ansi.reset}`);
  sections.push('');
  out.write(sections.join('\n') + '\n');
}
