// pn run optimize — grid-search the strategy's `pn.param(...)`
// declarations on Sentimentor's optimizer service. Elite+ feature.
//
// The CLI ships the source + grid spec to the server; results come
// back ranked by Sharpe ratio (default — overridable later). The
// server runs the grid because (a) it can parallelize across
// machines, (b) it can use Sentimentor's curated bars without
// shipping them through the user's connection, and (c) optimizer
// runs are the costliest CLI operation — we want them charged.

import { runOptimizer } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { resolveStrategySource } from '../util/strategyIo.js';
import { formatPercent } from '../util/reportFormat.js';
import { ui } from '../util/ui.js';
import type { Market } from '../util/market.js';
import * as fs from 'node:fs';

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

  ui.info(`Submitting optimizer job for ${opts.ticker} (${opts.days}d / ${opts.timeframe}) …`);
  let res: Awaited<ReturnType<typeof runOptimizer>>;
  try {
    res = await runOptimizer(creds.token, {
      code,
      ticker: opts.ticker,
      timeframe: opts.timeframe,
      days: opts.days,
      capital: opts.capital,
      paramGrid,
      market: opts.market,
    });
  } catch (e: any) {
    ui.error(`Optimizer failed: ${e?.message ?? e}`);
    return 1;
  }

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
