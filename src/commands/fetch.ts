// sentimentor pine fetch — pull historical bars from Sentimentor's
// market-data layer and write them to a local JSON/CSV file. Useful
// when you want to iterate against the same bars across many runs
// (cache-friendly) or for a quick "what does this data look like"
// inspection before writing the strategy.
//
// Pro feature — gated on `fetchHistoricalData` capability.

import { fetchHistoricalBars } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { normalizeBar, saveBars } from '../util/barsIo.js';
import { ui } from '../util/ui.js';

export interface FetchOptions {
  ticker: string;
  days: number;
  timeframe: string;
  out: string;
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
