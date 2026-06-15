// Single source of truth for the CLI's help text. Printed by the
// entry point when the user runs `sentimentor pine help`,
// `sentimentor pine --help`, or any unknown subcommand.

export const VERSION = '0.1.0';

export function printUsage(out: NodeJS.WriteStream = process.stdout): void {
  out.write(`sentimentor pine ${VERSION} — PineNode CLI

Usage:
  sentimentor pine <command> [options]

Auth
  login [--token <pat>]                Connect this CLI to your Sentimentor account
  logout                               Revoke the current token + delete credentials
  whoami [--refresh]                   Show the cached user / plan / capabilities

Backtest
  run <strategy> --bars <file>         Local backtest against an OHLCV file (FREE)
                  [--capital 10000]
                  [--json]
  run <strategy> --ticker NVDA         Fetched bars + optional Sentimentor inputs (PRO)
                  [--days 365] [--timeframe 1d]
                  [--sentimentor]
                  [--capital 10000] [--json]

Data
  fetch --ticker NVDA --out bars.json  Fetch historical bars (PRO)
        [--days 365] [--timeframe 1d]

Optimization
  optimize <strategy> --ticker NVDA    Grid-search pn.param() declarations (PRO)
                       [--days 365] [--timeframe 1d]
                       [--capital 10000]
                       [--grid grid.json] [--json]

Cloud library
  push <strategy> [--name "My Strat"]  Save strategy to your cloud library (PRO)
  pull [<id>] [--out file.pinenode]    Download a saved strategy, or list when no id (PRO)

Deploy
  deploy <strategy> --ticker NVDA --paper   Paper trade via Sentimentor's broker (PRO)
  deploy <strategy> --ticker NVDA --live    Live trade (ENTERPRISE) — confirms before
                                            shipping unless --yes is passed
                    [--capital 10000]
                    [--timeframe 1d]
                    [--stop-loss-pct N] [--take-profit-pct N] [--position-size-pct N]
  deploy stop <deployment-id>          Stop a running deployment

Other
  help                                 This message
  version                              Print version

Environment overrides:
  SENTIMENTOR_API_BASE                 API base URL (default https://api.sentimentor.com)
  SENTIMENTOR_WEB_BASE                 Web base URL (default https://app.sentimentor.com)
  NO_COLOR=1                           Disable ANSI colors

Files:
  ~/.config/sentimentor/credentials.json    Stored after \`pine login\` (mode 0600)
`);
}
