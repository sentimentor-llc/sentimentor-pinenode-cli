// Single source of truth for the CLI's help text. Printed by the
// entry point when the user runs `pn help`, `pn --help`, or any
// unknown subcommand.
//
// Command surface (1.2.0):
//   Auth (top-level):    pn login | logout | whoami
//   Functional verbs:    pn <verb> [options]        ← primary form
//                        pn run <verb> [options]    ← 1.0.x backcompat, still works
// Where <verb> ∈ { backtest | fetch | optimize | push | pull | deploy }.
// Strategy files always ride on `[--strategy <file>]` — no positional
// paths on the verb slot.
//
// Market flags (new in 1.2.0): fetch / backtest / optimize accept
// mutually-exclusive `--crypto` / `--forex` / `--indices` — absence
// defaults to stocks (which also covers ETFs).

export const VERSION = '1.2.0';

export function printUsage(out: NodeJS.WriteStream = process.stdout): void {
  out.write(`pn ${VERSION} — Sentimentor PineNode CLI

Usage:
  pn <command> [options]

  Every functional verb (backtest / fetch / optimize / push / pull /
  deploy) is invoked directly at the top level. The 1.0.x form
  \`pn run <verb>\` is still accepted for backwards compatibility.

Auth (top-level)
  login [--token <pat>]                Connect this CLI to your Sentimentor account
  logout                               Revoke the current token + delete credentials
  whoami [--refresh]                   Show the cached user / plan / capabilities

Backtest
  backtest [--strategy <file>] --bars <file>              Local backtest against an OHLCV file (FREE)
                          [--capital 10000]
                          [--json | --rich | --chart-*]
  backtest [--strategy <file>] --ticker NVDA              Fetched bars + optional Sentimentor inputs (Elite+)
                          [--days 365] [--timeframe 1d]
                          [--crypto | --forex | --indices]
                          [--sentimentor]
                          [--capital 10000] [--json | --rich | --chart-*]

    --strategy resolves in this order:
      1. If omitted           → ./strategy.pinenode in the cwd.
      2. If the value is a file that exists → read locally.
      3. Otherwise            → treat as a cloud-library id or name
                                (case-insensitive exact match) and
                                pull the source before running.
    So --strategy "SMA Cross v3" backtests a strategy from your cloud
    library without pulling it to disk first.

    Output modes (default = plain text summary):
      --json           Machine-readable single JSON object.
      --rich           Braille charts + histogram + drawdown table
                       (equivalent to --chart-line --chart-bar
                        --chart-scatter --chart-table).
      --chart-line     Add the equity curve + drawdown curve.
      --chart-bar      Add the P/L distribution histogram.
      --chart-scatter  Add the price chart + entry/exit markers.
      --chart-table    Add the top-drawdowns table.

    Any --chart-* set is additive — combine as many as you need. All
    of them fall back cleanly on non-UTF-8 terminals.

Data
  fetch --ticker NVDA                                     Fetch historical bars (Elite+)
        [--days 365] [--timeframe 1d]
        [--crypto | --forex | --indices]
        [--out bars.json | --chart-* ]

    --out is optional. Without it, bars go to stdout: JSON by default,
    a braille chart when any --chart-* flag is set.
      --chart-line     Close-price connected line.
      --chart-bar      Per-bar volume as vertical bars.
      --chart-scatter  Close-price scatter (each bar = one dot).
      --chart-table    First/last/min/max/mean/stdev summary.
    Flags are additive — combine any set for a composed view.

    Market selection (new in 1.2.0):
      (no flag)        Stocks & ETFs   e.g. --ticker AAPL, SPY, QQQ
      --crypto         Cryptocurrency  e.g. --ticker BTCUSD, ETHUSD, SOLUSD
      --forex          Forex pairs     e.g. --ticker EURUSD, USDJPY
      --indices        Market indices  e.g. --ticker SPX, NDX, DJI, VIX
    Symbols are always in the bare form — the CLI adds Polygon's
    X: / C: / I: prefix behind the scenes based on the market flag.
    Only one market flag may be set at a time.

Optimization
  optimize [--strategy <file>] --ticker NVDA              Grid-search pn.param() declarations (Elite+)
                            [--days 365] [--timeframe 1d]
                            [--crypto | --forex | --indices]
                            [--capital 10000]
                            [--grid grid.json] [--json]

Cloud library
  push [--strategy <file>] [--name "My Strat"]            Save strategy to your cloud library (Elite+)
  pull [<id>] [--out file.pinenode]                       Download a saved strategy, or list when no id (Elite+)

Deploy (ships in CLI 2.0, October)
  deploy [--strategy <file>] --ticker NVDA --paper        Paper trade via Sentimentor's broker (Trader)
  deploy [--strategy <file>] --ticker NVDA --live         Live trade (Trader) — confirms before
                                                          shipping unless --yes is passed
                          [--capital 10000]
                          [--timeframe 1d]
                          [--stop-loss-pct N] [--take-profit-pct N] [--position-size-pct N]
  deploy stop <deployment-id>                             Stop a running deployment

Other
  help                                 This message
  version                              Print version

Environment overrides:
  SENTIMENTOR_API_BASE                 API base URL (default https://auth.sentimentor.ai)
  SENTIMENTOR_WEB_BASE                 Web base URL (default https://www.sentimentor.ai)
  NO_COLOR=1                           Disable ANSI colors

Files:
  ~/.config/sentimentor/credentials.json    Stored after \`pn login\` (mode 0600)
`);
}
