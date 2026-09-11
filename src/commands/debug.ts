import { executeCodeWithParams } from '@engine/sandbox';
import { Debugger } from '@engine/debugger/Debugger';
import type { Bar } from '@engine/core/BarSeries';
import { fetchHistoricalBars } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { loadBars, normalizeBar } from '../util/barsIo.js';
import { resolveStrategySource } from '../util/strategyIo.js';
import type { Market } from '../util/market.js';
import { ui } from '../util/ui.js';

export interface DebugOptions { strategyPath: string; barsPath?: string; ticker?: string; days: number; timeframe: string; market: Market; capital: number; barBreakpoints: number[]; conditionBreakpoints: string[]; watches: string[]; parameters?: Record<string, number | boolean>; jsonOutput: boolean; }

export async function debugCommand(opts: DebugOptions, cliVersion: string): Promise<number> {
  const resolved = await resolveStrategySource(opts.strategyPath, cliVersion);
  let bars: Bar[];
  if (opts.barsPath) bars = loadBars(opts.barsPath);
  else if (opts.ticker) {
    const creds = await requireCapability('fetchHistoricalData', cliVersion);
    const data = await fetchHistoricalBars(creds.token, { ticker: opts.ticker, days: opts.days, timeframe: opts.timeframe, market: opts.market });
    bars = data.bars.map(b => normalizeBar({ ...b, symbol: data.symbol, timeframe: data.timeframe }));
  } else { ui.error('Debug requires --bars <file> or --ticker <symbol>.'); return 1; }

  const debuggerSession = new Debugger();
  opts.barBreakpoints.forEach(index => debuggerSession.addBarBreakpoint(index));
  opts.conditionBreakpoints.forEach(expr => debuggerSession.addConditionBreakpoint(expr));
  opts.watches.forEach(expr => debuggerSession.addWatch(expr));
  const built = executeCodeWithParams(resolved.code, opts.parameters ?? {}, debuggerSession.getHooks());
  if (!built.strategy || built.error) { ui.error(built.error || 'Strategy did not compile.'); return 2; }
  debuggerSession.setInstrumentedLines(built.instrumentedLines ?? []);
  debuggerSession.load(built.strategy, bars, { initialCapital: opts.capital });
  debuggerSession.continueRun();
  const result = {
    state: debuggerSession.getState(),
    barIndex: debuggerSession.getCurrentBarIndex(),
    totalBars: debuggerSession.getTotalBars(),
    snapshot: debuggerSession.getLatestSnapshot(),
    watches: debuggerSession.getWatches(),
    breakpoints: debuggerSession.getBreakpoints(),
    console: debuggerSession.getConsoleLog(),
    report: debuggerSession.getReport(),
  };
  if (opts.jsonOutput) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  else {
    ui.success(`${result.state} at bar ${result.barIndex}/${Math.max(0, result.totalBars - 1)}`);
    if (result.snapshot) ui.plain(`  equity ${result.snapshot.equity.toFixed(2)} · signals ${result.snapshot.signalsThisBar.length}`);
    for (const watch of result.watches) ui.plain(`  watch ${watch.expr} = ${watch.lastError ? `error: ${watch.lastError}` : JSON.stringify(watch.lastValue)}`);
    for (const entry of result.console) ui.plain(`  [bar ${entry.barIndex}] ${entry.type}: ${entry.message}`);
  }
  return 0;
}
