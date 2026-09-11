// Market-class resolution for any command that fetches historical bars.
//
// Data lives at four asset-class-specific upstreams on the data service:
//   Stocks/ETFs → /api/stock/historical/:symbol          (default)
//   Crypto     → /api/crypto/aggregates/X:{symbol}
//   Forex      → /api/forex/aggregates/C:{symbol}
//   Indices    → /api/indices/aggregates/I:{symbol}
//
// The CLI surfaces the choice as bare boolean flags — `--crypto`,
// `--forex`, `--indices` — so a run like `pn fetch --ticker BTCUSD
// --crypto` reads naturally. Absence of any market flag defaults to
// stocks (also the correct class for ETF symbols like SPY / QQQ / GLD,
// since Polygon exposes them through the stocks endpoint).
//
// This module is intentionally the ONLY place we parse or list the
// market set — any future addition (e.g. `--futures`) lands here and
// automatically propagates to fetch / backtest / optimize dispatch.

import { flagBool } from '../args.js';

export type Market = 'stocks' | 'crypto' | 'forex' | 'indices' | 'futures';

export const MARKETS: readonly Market[] = ['stocks', 'crypto', 'forex', 'indices', 'futures'];

/** All market flags EXCEPT stocks — stocks is the implicit default and
 *  has no explicit flag (adding one would just be noise). */
const MARKET_FLAGS: readonly Exclude<Market, 'stocks'>[] = ['crypto', 'forex', 'indices', 'futures'];

export interface MarketResolution {
  /** Successfully parsed market. */
  market: Market;
  /** When the user selected multiple mutually-exclusive flags, this
   *  holds the human-readable error. Callers should surface it and
   *  exit non-zero. `market` is still populated (first flag wins) so
   *  callers can log it consistently if they choose to. */
  error?: string;
}

/**
 * Resolve which market the user asked for.
 *
 * - No flag           → { market: 'stocks' }
 * - Exactly one flag  → { market: <that flag> }
 * - Multiple flags    → { market: <first>, error: "..." } — caller
 *                       should print the error and bail before making
 *                       any network call.
 */
export function resolveMarket(flags: Record<string, string>): MarketResolution {
  const set = MARKET_FLAGS.filter((m) => flagBool(flags, m));
  if (set.length === 0) return { market: 'stocks' };
  if (set.length === 1) return { market: set[0] };
  return {
    market: set[0],
    error:
      `Only one market flag may be set at a time. Got: ${set.map((m) => `--${m}`).join(', ')}.\n` +
      `  Pick one of --crypto / --forex / --indices / --futures, or omit all to target stocks (default).`,
  };
}

/**
 * Symbol formats each market expects the USER to type. Displayed in
 * help + used in the "no bars" hint so the suggestion actually reads
 * like something they can run.
 */
export const MARKET_SYMBOL_HINT: Record<Market, string> = {
  stocks: 'e.g. AAPL, NVDA, SPY (ETFs too)',
  crypto: 'e.g. BTCUSD, ETHUSD, SOLUSD (no X: prefix)',
  forex: 'e.g. EURUSD, USDJPY, GBPUSD (no C: prefix)',
  indices: 'e.g. SPX, NDX, DJI, VIX (no I: prefix)',
  futures: 'e.g. ESZ6, NQZ6, CLX6 (no F: prefix)',
};
