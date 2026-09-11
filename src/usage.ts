// Single source of truth for the CLI's help text. Printed by the
// entry point when the user runs `pn help`, `pn --help`, or any
// unknown subcommand.
//
// Command surface (1.3.1):
//   Auth (top-level):    pn login | logout | whoami
//   Functional verbs:    pn <verb> [options]        ← primary form
//                        pn run <verb> [options]    ← 1.0.x backcompat, still works
// Where <verb> ∈ { backtest | fetch | optimize | push | pull | deploy }.
// Strategy files always ride on `[--strategy <file>]` — no positional
// paths on the verb slot.
//
// Market flags: fetch / backtest / optimize accept
// mutually-exclusive `--crypto` / `--forex` / `--indices` / `--futures` — absence
// defaults to stocks (which also covers ETFs).

export const VERSION = '1.3.1';

export function printUsage(out: NodeJS.WriteStream = process.stdout): void {
  out.write(`pn ${VERSION} — Sentimentor PineNode CLI

Usage:
  pn <command> [options]

  Every functional verb is invoked directly at the top level. The 1.0.x form
  \`pn run <verb>\` is still accepted for backwards compatibility.

Auth (top-level)
  login [--token <pat>]                Connect this CLI to your Sentimentor account
  logout                               Revoke the current token + delete credentials
  whoami [--refresh]                   Show the cached user / plan / capabilities

Backtest
  backtest [--strategy <file>] --bars <file>              Local backtest against an OHLCV file (FREE)
                          [--capital 10000]
                          [--json | --rich | --chart-*]
  backtest [--strategy <file>] --ticker NVDA              Fetched bars + optional Sentimentor inputs (Pro+)
                          [--days 365] [--timeframe 1d]
                          [--crypto | --forex | --indices | --futures]
                          [--sentimentor]
                          [--capital 10000] [--json | --rich | --chart-*]
                          [--params params.json]

Validation and diagnostics
  validate [--strategy <file|cloud>] --ticker SPY        Run discovery → rolling validation → final lockbox (Pro+)
                          [--days 3650] [--timeframe 1d] [--embargo 5]
                          [--params params.json] [--risk risk.json]
                          [--project <uuid>] [--json]
  analyze [--strategy <file|cloud>] [--json]              Static safety/repaint/lookahead analysis (FREE; cloud Elite+)
  debug [--strategy <file|cloud>] (--bars <file>|--ticker SPY)
                          [--break-bars 10,20] [--break-if "bar.close > 100"]
                          [--watch "bar.close,barIndex"] [--params params.json] [--json]

    --strategy resolves in this order:
      1. If omitted           → ./strategy.pinenode in the cwd.
      2. If the value is a file that exists → read locally.
      3. Otherwise            → treat as a cloud-library id or name (Elite+)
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
  fetch --ticker NVDA                                     Fetch historical bars (Pro+)
        [--days 365] [--timeframe 1d]
        [--crypto | --forex | --indices | --futures]
        [--out bars.json | --chart-* ]

    --out is optional. Without it, bars go to stdout: JSON by default,
    a braille chart when any --chart-* flag is set.
      --chart-line     Close-price connected line.
      --chart-bar      Per-bar volume as vertical bars.
      --chart-scatter  Close-price scatter (each bar = one dot).
      --chart-table    First/last/min/max/mean/stdev summary.
    Flags are additive — combine any set for a composed view.

    Market selection:
      (no flag)        Stocks & ETFs   e.g. --ticker AAPL, SPY, QQQ
      --crypto         Cryptocurrency  e.g. --ticker BTCUSD, ETHUSD, SOLUSD
      --forex          Forex pairs     e.g. --ticker EURUSD, USDJPY
      --indices        Market indices  e.g. --ticker SPX, NDX, DJI, VIX
      --futures        Futures          e.g. --ticker ESZ6, NQZ6, CLX6
    Symbols are always in the bare form — the CLI adds Polygon's
    X: / C: / I: prefix behind the scenes based on the market flag.
    Only one market flag may be set at a time.

Optimization
  optimize [--strategy <file>] (--ticker NVDA|--bars bars.json)
                                                          Evaluate pn.param() grid locally (Elite+)
                            [--days 365] [--timeframe 1d]
                            [--crypto | --forex | --indices | --futures]
                            [--capital 10000]
                            [--grid grid.json] [--json]

Cloud library
  push [--strategy <file>] [--name "My Strat"]            Save strategy to your cloud library (Elite+)
  pull [<id>] [--out file.pinenode]                       Download a saved strategy, or list when no id (Elite+)
  strategies list|get|rename|describe|archive|delete      Full cloud strategy management (Elite+)

Indicators, conversion, and templates
  convert <input.pine> [--out strategy.pinenode]          Deterministic Pine strategy conversion
  convert <input.pine> --indicator [--out indicator.pinenode]
  indicator init [--out indicator.pinenode]               Create an editable PineNode indicator
  indicator run <file> (--bars <file>|--ticker SPY)       Execute a custom indicator and emit plot series
  library list | library get <id> [--out file]            Browse/export built-in strategies

Augur and proof
  augur --prompt "…" [--strategy <file|cloud>] [--out file]  Research or refine with Augur (Pro+)
  verify publish [--strategy <file|cloud>]                Create a public /verify link (Elite+)
  ledger [--ticker SPY] [--passed-only] [--json]          Read Strategy Track Record

Forward runners
  forward --strategy <cloud-id> --ticker SPY              Activate a simulated forward runner (Elite+)
  runners list|status|history                              Inspect runner state and immutable run history
  runners create --strategy <id> --ticker SPY [--simulated|--paper]
  runners pause|resume|remove <runner-id> --strategy <id>

Alpaca Paper deployment
  deploy --strategy <cloud-name-or-id> --ticker NVDA --paper
                                                          Activate a validated paper runner (Elite+)
                          [--timeframe 1d]
                          [--max-order-notional 1000]
                          [--max-orders-per-day 10]
                          [--daily-loss-limit 250]
  deploy stop <runner-id>                                 Pause future runner scans

    The strategy must be saved in Sentimentor and have a current final-
    lockbox pass for the exact code, ticker, timeframe, parameters, and
    execution settings. Live brokerage support is planned for December 2026;
    --live currently exits without deploying.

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
