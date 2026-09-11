import * as fs from 'node:fs';
import { DEFAULT_CUSTOM_INDICATOR_CODE, runCustomIndicator } from '@engine/indicator/runtime';
import { transpilePineIndicator } from '@engine/transpiler/PineIndicatorTranspiler';
import { fetchHistoricalBars } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { loadBars } from '../util/barsIo.js';
import type { Market } from '../util/market.js';
import { ui } from '../util/ui.js';

export function initIndicatorCommand(output = 'indicator.pinenode'): number {
  if (fs.existsSync(output)) { ui.error(`${output} already exists.`); return 1; }
  fs.writeFileSync(output, DEFAULT_CUSTOM_INDICATOR_CODE, 'utf8');
  ui.success(`Created ${output}. Run it with: pn indicator run ${output} --bars bars.json`);
  return 0;
}

export async function convertIndicatorCommand(input: string, output: string | undefined, jsonOutput: boolean): Promise<number> {
  try {
    const result = transpilePineIndicator(fs.readFileSync(input, 'utf8'));
    if (output) fs.writeFileSync(output, result.code, 'utf8');
    if (jsonOutput) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    else if (!output) process.stdout.write(result.code);
    else ui.success(`Converted ${input} → ${output} (${result.warnings.length} warnings, ${result.unsupported.length} unsupported groups)`);
    return result.unsupported.length ? 2 : 0;
  } catch (error: any) { ui.error(`Indicator conversion failed: ${error?.message ?? error}`); return 1; }
}

export interface IndicatorRunOptions { input: string; barsPath?: string; ticker?: string; days: number; timeframe: string; market: Market; parameters?: Record<string, number | boolean>; output?: string; jsonOutput: boolean; }
export async function runIndicatorCommand(opts: IndicatorRunOptions, cliVersion: string): Promise<number> {
  let bars: any[];
  try {
    if (opts.barsPath) bars = loadBars(opts.barsPath);
    else if (opts.ticker) {
      const creds = await requireCapability('fetchHistoricalData', cliVersion);
      bars = (await fetchHistoricalBars(creds.token, { ticker: opts.ticker, days: opts.days, timeframe: opts.timeframe, market: opts.market })).bars;
    } else { ui.error('Indicator run requires --bars <file> or --ticker <symbol>.'); return 1; }
    const result = runCustomIndicator(fs.readFileSync(opts.input, 'utf8'), bars, opts.ticker || bars[0]?.symbol || 'LOCAL', opts.timeframe, opts.parameters);
    if (result.error) { ui.error(result.error); return 2; }
    const payload = { plots: result.plots, declaredParams: result.declaredParams, declaredBoolParams: result.declaredBoolParams, programInfo: result.programInfo };
    if (opts.output) fs.writeFileSync(opts.output, JSON.stringify(payload, null, 2), 'utf8');
    if (opts.jsonOutput || !opts.output) process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    else ui.success(`Wrote ${result.plots.length} plot series to ${opts.output}.`);
    return 0;
  } catch (error: any) { ui.error(`Indicator run failed: ${error?.message ?? error}`); return 1; }
}
