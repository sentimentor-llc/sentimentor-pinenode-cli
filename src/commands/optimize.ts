// Deterministic local grid search using the same bundled engine as backtest.
import { executeCode, executeCodeWithParams } from '@engine/sandbox';
import { BacktestEngine } from '@engine/backtest/BacktestEngine';
import type { Bar } from '@engine/core/BarSeries';
import { fetchHistoricalBars } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { resolveStrategySource } from '../util/strategyIo.js';
import { formatPercent } from '../util/reportFormat.js';
import { ui } from '../util/ui.js';
import type { Market } from '../util/market.js';
import * as fs from 'node:fs';
import { loadBars, normalizeBar } from '../util/barsIo.js';
import { expandGrid } from '../util/optimizerGrid.js';

export interface OptimizeOptions {
  strategyPath: string;
  ticker: string;
  timeframe: string;
  days: number;
  capital: number;
  jsonOutput: boolean;
  /** Optional path to a JSON file specifying the grid spec — keys
   *  are param names (matching `pn.param(name, ...)` in the
   *  strategy source) and values are `{ min, max, step }`. When
   *  omitted, the server falls back to the bounds declared in the
   *  param() calls themselves. */
  gridPath?: string;
  barsPath?: string;
  /** Asset class — the optimizer service fetches bars server-side
   *  from the same market-routed endpoints the CLI does. */
  market?: Market;
}

export async function optimizeCommand(opts: OptimizeOptions, cliVersion: string): Promise<number> {
  const creds = await requireCapability('optimizer', cliVersion);

  let code: string;
  try {
    const resolved = await resolveStrategySource(opts.strategyPath, cliVersion);
    code = resolved.code;
    if (resolved.label.startsWith('cloud:')) {
      ui.info(`Loaded ${resolved.label} from your cloud library.`);
    }
  } catch (e: any) {
    ui.error(`Could not read strategy: ${e?.message ?? e}`);
    return 1;
  }

  let paramGrid: Record<string, { min: number; max: number; step: number }> | undefined;
  if (opts.gridPath) {
    try {
      paramGrid = JSON.parse(fs.readFileSync(opts.gridPath, 'utf8'));
    } catch (e: any) {
      ui.error(`Could not read grid spec ${opts.gridPath}: ${e?.message ?? e}`);
      return 1;
    }
  }

  const discovered = executeCode(code);
  if (discovered.error) { ui.error(discovered.error); return 2; }
  const declared = discovered.declaredParams ?? [];
  const parameterKeys = new Map<string, string>();
  for (const param of declared as any[]) {
    parameterKeys.set(String(param.key).toLowerCase(), String(param.key));
    parameterKeys.set(String(param.name).toLowerCase(), String(param.key));
  }
  if (paramGrid) {
    paramGrid = Object.fromEntries(Object.entries(paramGrid).map(([name, spec]) => [parameterKeys.get(name.toLowerCase()) || name, spec]));
  }
  if (!paramGrid) {
    paramGrid = Object.fromEntries(declared.map((p: any) => [p.key || p.name, { min: p.min, max: p.max, step: p.step || 1 }]));
  }
  const effectiveGrid = paramGrid ?? {};
  if (!Object.keys(effectiveGrid).length) {
    ui.error('No numeric pn.param() declarations or --grid entries were found.');
    return 1;
  }

  let bars: Bar[];
  try {
    if (opts.barsPath) bars = loadBars(opts.barsPath);
    else {
      const data = await fetchHistoricalBars(creds.token, {
      ticker: opts.ticker,
      timeframe: opts.timeframe,
      days: opts.days,
      market: opts.market,
      });
      bars = data.bars.map(b => normalizeBar({ ...b, symbol: data.symbol, timeframe: data.timeframe }));
    }
  } catch (e: any) {
    ui.error(`Could not load optimizer bars: ${e?.message ?? e}`);
    return 1;
  }

  const combinations = expandGrid(effectiveGrid, 2_000);
  ui.info(`Evaluating ${combinations.length} combinations for ${opts.ticker} (${bars.length} bars) …`);
  const results: any[] = [];
  for (const params of combinations) {
    const built = executeCodeWithParams(code, params);
    if (!built.strategy || built.error) continue;
    try {
      const report: any = new BacktestEngine(built.strategy, opts.capital).runOnBars(bars).report;
      results.push({ params, metrics: {
        totalReturnPercent: Number(report.totalReturnPercent || 0),
        sharpe: Number(report.sharpeRatio || 0),
        maxDrawdownPercent: Number(report.maxDrawdownPercent || 0),
        totalTrades: Number(report.totalTrades || 0),
        winRate: Number(report.winRate || 0),
      }});
    } catch { /* invalid parameter combination */ }
  }
  results.sort((a, b) => b.metrics.sharpe - a.metrics.sharpe || b.metrics.totalReturnPercent - a.metrics.totalReturnPercent);
  const res = { jobId: `local-${Date.now()}`, results };

  if (opts.jsonOutput) {
    process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    return 0;
  }

  ui.success(`Job ${res.jobId} — ${res.results.length} param combinations evaluated`);
  ui.plain('');
  ui.plain('  Rank  Return    Sharpe   Drawdown   Trades   Win%    Params');
  ui.plain('  ────  ────────  ──────  ─────────  ──────   ─────   ──────');
  const top = res.results.slice(0, 20);
  for (let i = 0; i < top.length; i++) {
    const r = top[i];
    const params = Object.entries(r.params).map(([k, v]) => `${k}=${v}`).join(' ');
    ui.plain(
      `  ${String(i + 1).padStart(4)}  ${formatPercent(r.metrics.totalReturnPercent).padStart(8)}` +
      `  ${r.metrics.sharpe.toFixed(2).padStart(6)}` +
      `  ${r.metrics.maxDrawdownPercent.toFixed(2).padStart(7)}%` +
      `  ${String(r.metrics.totalTrades).padStart(6)}` +
      `  ${r.metrics.winRate.toFixed(1).padStart(5)}%  ${params}`
    );
  }
  if (res.results.length > 20) {
    ui.dim(`  … ${res.results.length - 20} more rows. Re-run with --json for the full set.`);
  }
  ui.plain('');
  return 0;
}
