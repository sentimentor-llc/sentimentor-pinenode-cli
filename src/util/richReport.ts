// Rich terminal report for `pn run --rich`. Everything below is
// text + braille + ANSI SGR — no external plotting or color deps.
// The layout mirrors the reference screenshot in the docs:
//
//   TOP DRAWDOWNS   (table)
//   TRADE P/L DIST  (horizontal histogram, green/red)
//   PRICE           (braille scatter + entry/exit markers)
//   EQUITY          (braille line + initial-capital reference)
//   DRAWDOWN        (braille line — always ≤ 0)
//
// Every section uses `equityByBar` (bar-aligned equity) so the
// drawdown windows and per-bar overlays line up with the price
// series 1:1. Section builders here are pure functions returning
// arrays of pre-rendered lines — the print entry point at the
// bottom joins them and writes to stdout.

import { ansi, BrailleCanvas, fmtAxis, scaleX, scaleY } from './plotting/canvas.js';

// ── Types (kept loose so we don't pull the engine's type surface in) ─

interface Trade {
  side: 'long' | 'short';
  entryPrice: number;
  entryTime: number;
  exitPrice: number;
  exitTime: number;
  pnl: number;
  pnlPercent: number;
  holdingBars: number;
}

interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface Report {
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  totalReturnPercent: number;
  profitFactor: number;
  maxDrawdown: number;
  maxDrawdownPercent: number;
  sharpeRatio: number;
  averageWin: number;
  averageLoss: number;
  largestWin: number;
  largestLoss: number;
  averageHoldingBars: number;
  expectancy: number;
  trades: Trade[];
  equityByBar: number[];
  startDate: number;
  endDate: number;
  initialCapital: number;
  finalEquity: number;
  totalCommission: number;
  totalSlippage: number;
}

// ── Terminal width helpers ───────────────────────────────────────────

function termWidth(): number {
  const w = process.stdout.columns;
  return Number.isFinite(w) && (w as number) > 40 ? (w as number) : 100;
}

/** Left-margin gutter used by every section so the report has a
 *  consistent 2-space indent even in narrow terminals. */
const LEFT = '  ';

/** Y-axis labels use this many characters + a trailing space. Kept
 *  constant so the plot columns line up across sections. */
const AXIS_WIDTH = 8;

// ── Drawdown window computation ──────────────────────────────────────

interface DrawdownWindow {
  depthPercent: number;
  peakIdx: number;
  troughIdx: number;
  recoveryIdx: number | null;
  bars: number; // peak → trough → recovery inclusive; if not recovered, peak → last
}

/** Walk the equity curve to enumerate peak → trough → recovery windows
 *  and rank by depth. Only "completed" windows (recovered OR the
 *  currently-open one that hasn't recovered) are returned. */
function computeDrawdowns(equity: number[]): DrawdownWindow[] {
  const wins: DrawdownWindow[] = [];
  if (equity.length === 0) return wins;
  let peakIdx = 0;
  let peakVal = equity[0];
  let troughIdx = 0;
  let troughVal = equity[0];
  let inDrawdown = false;
  for (let i = 1; i < equity.length; i++) {
    const v = equity[i];
    if (v > peakVal) {
      // Recovery — commit the previous window if we were in one.
      if (inDrawdown) {
        wins.push({
          depthPercent: -((peakVal - troughVal) / peakVal) * 100,
          peakIdx,
          troughIdx,
          recoveryIdx: i,
          bars: i - peakIdx,
        });
        inDrawdown = false;
      }
      peakIdx = i;
      peakVal = v;
      troughIdx = i;
      troughVal = v;
    } else if (v < peakVal) {
      inDrawdown = true;
      if (v < troughVal) { troughVal = v; troughIdx = i; }
    }
  }
  // Tail — still in a drawdown at the end of the series.
  if (inDrawdown) {
    wins.push({
      depthPercent: -((peakVal - troughVal) / peakVal) * 100,
      peakIdx,
      troughIdx,
      recoveryIdx: null,
      bars: equity.length - 1 - peakIdx,
    });
  }
  return wins.sort((a, b) => a.depthPercent - b.depthPercent);
}

// ── SECTION: TOP DRAWDOWNS ───────────────────────────────────────────

function renderDrawdowns(report: Report, bars: Bar[]): string[] {
  const wins = computeDrawdowns(report.equityByBar).slice(0, 5);
  const iso = (idx: number | null): string =>
    idx == null ? '—' : new Date(bars[Math.min(idx, bars.length - 1)]?.time ?? 0).toISOString().slice(0, 10);
  const lines: string[] = [];
  lines.push(`${LEFT}${ansi.bold}TOP DRAWDOWNS${ansi.reset}`);
  lines.push(`${LEFT}  #    DEPTH%   PEAK          TROUGH        RECOVERY       BARS`);
  lines.push(`${LEFT}  ─────────────────────────────────────────────────────────────────`);
  if (wins.length === 0) {
    lines.push(`${LEFT}  ${ansi.dim}no drawdown windows${ansi.reset}`);
    lines.push('');
    return lines;
  }
  wins.forEach((w, i) => {
    const depth = `${w.depthPercent.toFixed(2)}%`.padStart(8);
    const peak = iso(w.peakIdx).padEnd(13);
    const trough = iso(w.troughIdx).padEnd(13);
    const recov = (w.recoveryIdx == null ? '—' : iso(w.recoveryIdx)).padEnd(14);
    const barsStr = (w.recoveryIdx == null ? `>${w.bars}` : `${w.bars}`).padStart(5);
    lines.push(`${LEFT}  ${i + 1}   ${ansi.rose}${depth}${ansi.reset}   ${peak} ${trough} ${recov} ${barsStr}`);
  });
  lines.push('');
  return lines;
}

// ── SECTION: TRADE P/L DISTRIBUTION ──────────────────────────────────

function renderPnlHistogram(report: Report): string[] {
  const lines: string[] = [];
  lines.push(`${LEFT}${ansi.bold}TRADE P/L DISTRIBUTION${ansi.reset}`);
  if (report.trades.length === 0) {
    lines.push(`${LEFT}  ${ansi.dim}no trades${ansi.reset}`);
    lines.push('');
    return lines;
  }
  const pnls = report.trades.map(t => t.pnl);
  const min = Math.min(...pnls);
  const max = Math.max(...pnls);
  // 9 bins spanning [min..max], edges evenly spaced.
  const BINS = 9;
  const step = (max - min) / BINS || 1;
  const bins = new Array<number>(BINS).fill(0);
  for (const p of pnls) {
    const idx = Math.min(BINS - 1, Math.floor((p - min) / step));
    bins[idx]++;
  }
  const barMax = Math.max(...bins) || 1;
  const width = termWidth() - 34;    // 34 chars reserved for the "lo → hi  count" prefix
  const bar = (n: number): string => {
    const len = Math.round((n / barMax) * width);
    return '█'.repeat(Math.max(0, len));
  };
  // Print top-down (highest bin first) — matches the screenshot's layout.
  for (let i = BINS - 1; i >= 0; i--) {
    const lo = min + i * step;
    const hi = i === BINS - 1 ? max : min + (i + 1) * step;
    // Green when the bucket's midpoint is a win, red for losses.
    const mid = (lo + hi) / 2;
    const color = mid >= 0 ? ansi.emerald : ansi.rose;
    const label = `${lo.toFixed(2).padStart(9)} → ${hi.toFixed(2).padStart(9)}`;
    const count = bins[i];
    const barStr = count > 0 ? `${color}${bar(count)}${ansi.reset} ${count}` : `${ansi.dim}0${ansi.reset}`;
    lines.push(`${LEFT}  ${label}  ${barStr}`);
  }
  lines.push('');
  return lines;
}

// ── SECTION: PRICE CHART with entry/exit markers ─────────────────────

function renderPriceChart(report: Report, bars: Bar[]): string[] {
  const lines: string[] = [];
  if (bars.length === 0) return lines;

  const chartCols = Math.max(40, termWidth() - AXIS_WIDTH - LEFT.length - 2);
  const chartRows = 12;
  const canvas = new BrailleCanvas(chartCols, chartRows);

  const closes = bars.map(b => b.close);
  const yMin = Math.min(...closes);
  const yMax = Math.max(...closes);
  const xN = bars.length - 1;

  // Scatter — plot each close as a subpixel dot.
  for (let i = 0; i < bars.length; i++) {
    const x = scaleX(xN === 0 ? 0.5 : i / xN, canvas);
    const y = scaleY(bars[i].close, yMin, yMax, canvas);
    canvas.plotDot(x, y, ansi.gray);
  }

  // Overlay entry/exit markers. We snap each trade's entry/exit time to
  // the nearest bar index by binary search on `bars[].time`.
  const timeIdx = (t: number): number => {
    let lo = 0, hi = bars.length - 1, best = 0, bestDelta = Infinity;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const delta = Math.abs(bars[mid].time - t);
      if (delta < bestDelta) { bestDelta = delta; best = mid; }
      if (bars[mid].time < t) lo = mid + 1; else hi = mid - 1;
    }
    return best;
  };
  for (const trade of report.trades) {
    const ei = timeIdx(trade.entryTime);
    const xi = timeIdx(trade.exitTime);
    const eCellX = canvas.cellXForPx(scaleX(xN === 0 ? 0.5 : ei / xN, canvas));
    const eCellY = canvas.cellYForPx(scaleY(trade.entryPrice, yMin, yMax, canvas));
    const xCellX = canvas.cellXForPx(scaleX(xN === 0 ? 0.5 : xi / xN, canvas));
    const xCellY = canvas.cellYForPx(scaleY(trade.exitPrice, yMin, yMax, canvas));
    canvas.plotMarker(eCellX, eCellY, trade.side === 'long' ? '▲' : '▼', ansi.blue);
    canvas.plotMarker(xCellX, xCellY, trade.pnl >= 0 ? '●' : '○', trade.pnl >= 0 ? ansi.emerald : ansi.rose);
  }

  lines.push(`${LEFT}${ansi.bold}PRICE${ansi.reset}  ${ansi.dim}(close · ▲ long / ▼ short entry · ● win / ○ loss exit)${ansi.reset}`);
  lines.push(...frameChart(canvas, yMin, yMax, bars.map(b => b.time)));
  lines.push('');
  return lines;
}

// ── SECTION: EQUITY curve with initial-capital reference line ───────

function renderEquityChart(report: Report, bars: Bar[]): string[] {
  const lines: string[] = [];
  const eq = report.equityByBar;
  if (eq.length < 2) return lines;

  const chartCols = Math.max(40, termWidth() - AXIS_WIDTH - LEFT.length - 2);
  const chartRows = 8;
  const canvas = new BrailleCanvas(chartCols, chartRows);

  const yMin = Math.min(...eq, report.initialCapital);
  const yMax = Math.max(...eq, report.initialCapital);
  const xN = eq.length - 1;

  // Dashed reference line at initial capital.
  const refY = scaleY(report.initialCapital, yMin, yMax, canvas);
  for (let px = 0; px < canvas.widthPx; px += 3) {
    canvas.plotDot(px, refY, ansi.gray);
  }

  // Equity curve — connect consecutive points with Bresenham segments.
  for (let i = 1; i < eq.length; i++) {
    const x1 = scaleX((i - 1) / xN, canvas);
    const y1 = scaleY(eq[i - 1], yMin, yMax, canvas);
    const x2 = scaleX(i / xN, canvas);
    const y2 = scaleY(eq[i], yMin, yMax, canvas);
    const color = eq[i] >= report.initialCapital ? ansi.emerald : ansi.rose;
    canvas.plotLine(x1, y1, x2, y2, color);
  }

  lines.push(`${LEFT}${ansi.bold}EQUITY${ansi.reset}  ${ansi.dim}(dashed = initial capital)${ansi.reset}`);
  lines.push(...frameChart(canvas, yMin, yMax, bars.slice(0, eq.length).map(b => b.time)));
  lines.push('');
  return lines;
}

// ── SECTION: DRAWDOWN curve ──────────────────────────────────────────

function renderDrawdownChart(report: Report, bars: Bar[]): string[] {
  const lines: string[] = [];
  const eq = report.equityByBar;
  if (eq.length < 2) return lines;

  // dd[i] = (eq[i] - running_peak) / running_peak, in percent. Always ≤ 0.
  const dd: number[] = new Array(eq.length);
  let peak = eq[0];
  for (let i = 0; i < eq.length; i++) {
    peak = Math.max(peak, eq[i]);
    dd[i] = peak > 0 ? ((eq[i] - peak) / peak) * 100 : 0;
  }
  const chartCols = Math.max(40, termWidth() - AXIS_WIDTH - LEFT.length - 2);
  const chartRows = 6;
  const canvas = new BrailleCanvas(chartCols, chartRows);

  const yMin = Math.min(...dd);
  const yMax = 0;
  const xN = dd.length - 1;

  // Fill under the curve — walk each column, drop dots from the zero
  // baseline down to the current drawdown level. Makes the negative
  // area read as a proper filled region rather than a bare line.
  const zeroY = scaleY(0, yMin, yMax, canvas);
  for (let i = 0; i < dd.length; i++) {
    const x = scaleX(i / xN, canvas);
    const y = scaleY(dd[i], yMin, yMax, canvas);
    canvas.plotLine(x, zeroY, x, y, ansi.rose);
  }

  lines.push(`${LEFT}${ansi.bold}DRAWDOWN${ansi.reset}  ${ansi.dim}(close-to-close)${ansi.reset}`);
  lines.push(...frameChart(canvas, yMin, yMax, bars.slice(0, dd.length).map(b => b.time), '%'));
  lines.push('');
  return lines;
}

// ── Chart frame — Y-axis labels + rendered rows + X-axis date labels ─

function frameChart(canvas: BrailleCanvas, yMin: number, yMax: number, times: number[], ySuffix: string = ''): string[] {
  const rows = canvas.toRows();
  const out: string[] = [];
  // First row gets the max label, last row gets the min label, others
  // are padded with blanks so the plot area lines up visually.
  const maxLabel = `${fmtAxis(yMax)}${ySuffix}`;
  const minLabel = `${fmtAxis(yMin)}${ySuffix}`;
  const pad = (s: string) => s.padStart(AXIS_WIDTH);
  rows.forEach((row, i) => {
    const label = i === 0 ? maxLabel : i === rows.length - 1 ? minLabel : '';
    out.push(`${LEFT}${ansi.dim}${pad(label)}${ansi.reset} ${row}`);
  });
  // Date row — three labels (start, middle, end) evenly spaced across
  // the chart width. Uses ISO YYYY-MM-DD for compactness.
  if (times.length >= 2) {
    const startD = new Date(times[0]).toISOString().slice(0, 10);
    const midD = new Date(times[Math.floor(times.length / 2)]).toISOString().slice(0, 10);
    const endD = new Date(times[times.length - 1]).toISOString().slice(0, 10);
    const chartW = canvas.widthCells;
    // Position: start at col 0, middle at chartW/2 - len/2, end at chartW - len.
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

// ── Public entry point ───────────────────────────────────────────────

/** Per-chart-type toggles. Any true field renders the matching
 *  section; false / unset skips it. Mapping to CLI flags:
 *
 *    line    → equity + drawdown line charts     (--chart-line)
 *    bar     → P/L distribution histogram        (--chart-bar)
 *    scatter → price scatter + entry/exit marks  (--chart-scatter)
 *    table   → top-drawdowns table               (--chart-table)
 *
 *  `--rich` from the CLI flips every field to true. Individual
 *  --chart-* flags OR together; combining `--chart-line --chart-bar`
 *  gives you the equity/drawdown lines plus the P/L histogram.  */
export interface ChartFlags {
  line?: boolean;
  bar?: boolean;
  scatter?: boolean;
  table?: boolean;
}

/** Convenience — true when the caller wants at least one chart. Used
 *  by dispatchers to decide whether to route to printRichReport at
 *  all vs. the plain-text renderer. */
export function anyChartRequested(flags: ChartFlags): boolean {
  return !!(flags.line || flags.bar || flags.scatter || flags.table);
}

export function printRichReport(
  report: Report,
  bars: Bar[],
  charts: ChartFlags = { line: true, bar: true, scatter: true, table: true },
  out: NodeJS.WriteStream = process.stdout,
): void {
  const t0 = Date.now();
  const startDate = report.startDate ? new Date(report.startDate).toISOString().slice(0, 10) : '—';
  const endDate = report.endDate ? new Date(report.endDate).toISOString().slice(0, 10) : '—';

  const sections: string[] = [];

  // Summary header — always printed so users don't lose the top-level
  // numbers when they only asked for a specific chart type.
  sections.push('');
  sections.push(`${LEFT}${ansi.bold}Backtest report${ansi.reset}`);
  sections.push(`${LEFT}${ansi.dim}───────────────${ansi.reset}`);
  sections.push(`${LEFT}Period           ${startDate}  →  ${endDate}`);
  sections.push(`${LEFT}Initial capital  $${report.initialCapital.toFixed(2)}`);
  const retColor = report.totalReturnPercent >= 0 ? ansi.emerald : ansi.rose;
  sections.push(`${LEFT}Final equity     $${report.finalEquity.toFixed(2)}   ${retColor}(${report.totalReturnPercent >= 0 ? '+' : ''}${report.totalReturnPercent.toFixed(2)}%)${ansi.reset}`);
  sections.push('');
  sections.push(`${LEFT}Trades ${report.totalTrades}  (${report.winningTrades}W / ${report.losingTrades}L) · Win rate ${report.winRate.toFixed(1)}% · Profit factor ${report.profitFactor === Infinity ? '∞' : report.profitFactor.toFixed(2)} · Sharpe ${report.sharpeRatio.toFixed(2)}`);
  sections.push(`${LEFT}Max DD ${report.maxDrawdownPercent.toFixed(2)}% · Expectancy $${report.expectancy.toFixed(2)} · Avg hold ${report.averageHoldingBars.toFixed(1)} bars`);
  sections.push('');

  // Chart sections — each gated on its own flag so `--chart-bar` alone
  // renders JUST the P/L histogram (plus the summary above). Ordering
  // is fixed (table → bar → scatter → line-equity → line-drawdown) so
  // repeated invocations produce a stable layout.
  if (charts.table)   sections.push(...renderDrawdowns(report, bars));
  if (charts.bar)     sections.push(...renderPnlHistogram(report));
  if (charts.scatter) sections.push(...renderPriceChart(report, bars));
  if (charts.line)    sections.push(...renderEquityChart(report, bars));
  if (charts.line)    sections.push(...renderDrawdownChart(report, bars));

  sections.push(`${LEFT}${ansi.dim}initial capital ${report.initialCapital.toFixed(2)} · ${report.trades.length} trades · rendered in ${Date.now() - t0}ms${ansi.reset}`);
  sections.push('');

  out.write(sections.join('\n') + '\n');
}
