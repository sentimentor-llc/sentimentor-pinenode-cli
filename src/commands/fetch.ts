// pn run fetch — pull historical bars from Sentimentor's
// market-data layer.
//
// Three output modes, chosen by which flags are set:
//   • --out <file>              → write bars to disk (JSON or CSV by ext)
//   • --chart-line / bar / …    → render a braille chart to stdout
//   • (no --out, no --chart-*)  → dump bars as JSON to stdout
//
// The bar-file form is the cache-friendly path when you want to
// iterate against the same data across many runs. The chart form is
// the "what does this data look like" one-liner before writing a
// strategy. The bare JSON dump makes `pn run fetch … | jq` work.
//
// Elite+ feature — gated on `fetchHistoricalData` capability.

import { fetchHistoricalBars } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { normalizeBar, saveBars } from '../util/barsIo.js';
import { anyBarsChartRequested, BarsChartFlags, printBarsReport } from '../util/barsCharts.js';
import { ui } from '../util/ui.js';

export interface FetchOptions {
  ticker: string;
  days: number;
  timeframe: string;
  /** Destination file. When omitted, bars go to stdout — either as
   *  JSON (default) or rendered as a braille chart (when any
   *  chart-flag is set). */
  out?: string;
  /** Per-chart-type toggles. Used only when `out` is omitted. */
  chartFlags?: BarsChartFlags;
}

export async function fetchCommand(opts: FetchOptions, cliVersion: string): Promise<number> {
  const creds = await requireCapability('fetchHistoricalData', cliVersion);
  ui.info(`Fetching ${opts.days}d of ${opts.timeframe} bars for ${opts.ticker}…`);
  let res: Awaited<ReturnType<typeof fetchHistoricalBars>>;
  try {
    res = await fetchHistoricalBars(creds.token, {
      ticker: opts.ticker,
      days: opts.days,
      timeframe: opts.timeframe,
    });
  } catch (e: any) {
    ui.error(`Fetch failed: ${e?.message ?? e}`);
    return 1;
  }
  const bars = res.bars.map(b => normalizeBar({ ...b, symbol: res.symbol, timeframe: res.timeframe }));

  // ── Mode 1: --out <file>  →  write bars to disk ────────────────
  if (opts.out) {
    try {
      saveBars(opts.out, bars);
    } catch (e: any) {
      ui.error(`Could not write ${opts.out}: ${e?.message ?? e}`);
      return 1;
    }
    ui.success(`Wrote ${bars.length} bars to ${opts.out}`);
    ui.dim(`First bar: ${new Date(bars[0].time).toISOString()}`);
    ui.dim(`Last bar:  ${new Date(bars[bars.length - 1].time).toISOString()}`);
    return 0;
  }

  // ── Mode 2: --chart-*  →  braille chart to stdout ──────────────
  if (opts.chartFlags && anyBarsChartRequested(opts.chartFlags)) {
    printBarsReport(bars, opts.chartFlags);
    return 0;
  }

  // ── Mode 3: default  →  raw JSON dump to stdout ────────────────
  // Same shape saveBars() would write, so it's directly pipeable to
  // `pn run backtest --bars <(pn run fetch --ticker NVDA)` on shells
  // that support process substitution.
  process.stdout.write(JSON.stringify(bars, null, 2) + '\n');
  return 0;
}
