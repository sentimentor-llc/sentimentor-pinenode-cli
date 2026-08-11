// pn run backtest — local-or-remote backtest. Free-tier for the
// bars-file form; --ticker / --sentimentor need Elite+.
//
// Variants:
//   • `pn run backtest --strategy s.pinenode --bars file.json`
//         — fully local, no API calls, works on every plan.
//   • `pn run backtest --strategy s.pinenode --bars file.json --sentimentor`
//         — Elite+: injects fetched Sentimentor inputs (dark pool /
//           options flow / sentiment) into the strategy before running.
//   • `pn run backtest --strategy s.pinenode --ticker NVDA --days 365`
//         — Elite+: fetches bars from Sentimentor's data feed
//           instead of reading from disk.
//
// The bare form (file-on-disk, no --sentimentor) runs entirely
// offline so users can iterate against their own data without
// hitting an API.

import { executeCode } from '@engine/sandbox';
import { BacktestEngine } from '@engine/backtest/BacktestEngine';
import { rewriteError, formatErrorForCli } from '@engine/errorRewriter';
import type { Bar } from '@engine/core/BarSeries';
import { EMPTY_INPUTS } from '@engine/data/SentimentorData';
import {
  fetchHistoricalBars,
  fetchSentimentor,
} from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { loadBars, normalizeBar } from '../util/barsIo.js';
import { resolveStrategySource } from '../util/strategyIo.js';
import { printHumanReport } from '../util/reportFormat.js';
import { anyChartRequested, ChartFlags, printRichReport } from '../util/richReport.js';
import { ui } from '../util/ui.js';
import type { Market } from '../util/market.js';

export interface RunOptions {
  strategyPath: string;
  barsPath?: string;
  ticker?: string;
  days?: number;
  timeframe?: string;
  capital: number;
  jsonOutput: boolean;
  /** --rich shortcut: turns on every chart (line + bar + scatter + table).
   *  Per-chart flags below override this — passing --rich AND --chart-bar
   *  is the same as --rich alone. */
  richOutput: boolean;
  /** Individual chart-type toggles. When any of these is true (and
   *  --json is not) the report renders through the braille chart
   *  path with only the requested sections. */
  chartFlags: ChartFlags;
  withSentimentor: boolean;
  /** Asset class for --ticker fetch. Ignored when --bars is set (a
   *  file on disk is asset-class-agnostic). */
  market?: Market;
}

export async function runCommand(opts: RunOptions, cliVersion: string): Promise<number> {
  // ── 1) Strategy source ──────────────────────────────────────────
  // resolveStrategySource tries the filesystem first, then falls back
  // to the user's cloud library by ID or name. See util/strategyIo.ts
  // for the exact resolution order.
  let code: string;
  let sourceLabel: string;
  try {
    const resolved = await resolveStrategySource(opts.strategyPath, cliVersion);
    code = resolved.code;
    sourceLabel = resolved.label;
  } catch (e: any) {
    ui.error(`Could not read strategy: ${e?.message ?? e}`);
    return 1;
  }
  if (sourceLabel.startsWith('cloud:')) {
    ui.info(`Loaded ${sourceLabel} from your cloud library.`);
  }

  // ── 2) Build the strategy instance ──────────────────────────────
  const { strategy, error } = executeCode(code);
  if (!strategy || error) {
    const r = rewriteError(error);
    process.stderr.write(`${formatErrorForCli(r)}\n`);
    return 2;
  }

  // ── 3) Resolve bars (local file vs Pro fetch) ───────────────────
  let bars: Bar[];
  if (opts.barsPath) {
    try {
      bars = loadBars(opts.barsPath);
    } catch (e: any) {
      ui.error(`Could not read bars: ${e?.message ?? e}`);
      return 1;
    }
  } else if (opts.ticker) {
    // Pro feature — fetching bars from Sentimentor's data layer.
    const creds = await requireCapability('fetchHistoricalData', cliVersion);
    const days = opts.days ?? 365;
    const timeframe = opts.timeframe ?? '1d';
    const market: Market = opts.market ?? 'stocks';
    const marketLabel = market === 'stocks' ? '' : ` (${market})`;
    ui.info(`Fetching ${days}d of ${timeframe} bars for ${opts.ticker}${marketLabel}…`);
    const data = await fetchHistoricalBars(creds.token, {
      ticker: opts.ticker,
      days,
      timeframe,
      market,
    });
    bars = data.bars.map(b => normalizeBar({ ...b, symbol: data.symbol, timeframe: data.timeframe }));
  } else {
    ui.error('Either --bars <path> or --ticker <symbol> is required.');
    return 1;
  }
  if (bars.length === 0) {
    ui.error('No bars to backtest against.');
    return 1;
  }

  // ── 4) Sentimentor inputs (Pro only) ─────────────────────────────
  if (opts.withSentimentor) {
    const creds = await requireCapability('sentimentorData', cliVersion);
    const symbol = String(bars[0].symbol ?? opts.ticker ?? '');
    if (!symbol) {
      ui.warn('--sentimentor needs a symbol on the bars (set --ticker or include `symbol` in your bars file).');
    } else {
      ui.info(`Fetching Sentimentor inputs for ${symbol}…`);
      try {
        const inputs = await fetchSentimentor(creds.token, { ticker: symbol });
        strategy.setSentimentorInputs({
          ...EMPTY_INPUTS,
          darkPool: inputs.darkPool,
          optionsFlow: inputs.optionsFlow,
          sentiment: inputs.sentiment,
          signals: inputs.signals,
        });
      } catch (e: any) {
        ui.warn(`Sentimentor fetch failed: ${e?.message ?? e} — running with EMPTY inputs.`);
      }
    }
  }

  // ── 5) Run backtest ─────────────────────────────────────────────
  let report: any;
  try {
    const engine = new BacktestEngine(strategy, opts.capital);
    const result = engine.runOnBars(bars);
    report = result.report;
  } catch (e: any) {
    const r = rewriteError(e?.message ?? String(e));
    ui.error(`Backtest failed:\n${formatErrorForCli(r)}`);
    return 3;
  }

  if (opts.jsonOutput) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else if (opts.richOutput || anyChartRequested(opts.chartFlags)) {
    // --rich turns every chart on. --chart-* flags render only the
    // sections the caller asked for; the summary header is printed
    // in both cases so the user never loses the top-level numbers.
    const flags: ChartFlags = opts.richOutput
      ? { line: true, bar: true, scatter: true, table: true }
      : opts.chartFlags;
    printRichReport(report, bars, flags);
  } else {
    printHumanReport(report);
  }
  return 0;
}
