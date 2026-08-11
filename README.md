# @sentimentor/pinenode-cli

The PineNode command-line interface. Run PineNode strategies, fetch market data, optimize parameters, and deploy to paper / live trading — all from your terminal.

## Install

```bash
npm install -g @sentimentor/pinenode-cli
```

This installs a `pn` binary.

```bash
pn help
```

Everything runs under `pn <verb>`. The longer `pn run <verb>` form is also accepted for backwards compatibility with the 1.0 docs.

## Authentication

The CLI is free to install. Most features need a Sentimentor account:

```bash
pn login
```

That opens https://app.sentimentor.com/account/cli-tokens. Click **Generate token**, copy the value, paste it back at the CLI prompt. The token is stored in `~/.config/sentimentor/credentials.json` (mode 600). To check what's saved:

```bash
pn whoami
```

Sign out (revokes the token server-side too):

```bash
pn logout
```

## Commands

### Backtest (`pn backtest`)

Local backtest against your own data — **free**:

```bash
pn backtest --strategy strategy.pinenode --bars bars.json
pn backtest --strategy strategy.pine     --bars bars.csv --capital 25000 --json
```

`--strategy` defaults to `./strategy.pinenode` when omitted.

Fetched bars + optional Sentimentor inputs — **Pro**:

```bash
pn backtest --strategy strategy.pinenode --ticker NVDA --days 365 --timeframe 1d
pn backtest --strategy strategy.pinenode --ticker NVDA --sentimentor
```

### Data (`pn fetch`)

Pull historical OHLCV bars to disk — **Pro**:

```bash
pn fetch --ticker AAPL --days 730 --timeframe 1d --out aapl.json
```

Without `--out`, the bars stream as JSON to stdout so you can pipe them into other tools.

#### Market selection (new in 1.2.0)

`fetch`, `backtest --ticker`, and `optimize` all target the **stocks** market by default (which also covers ETFs like SPY / QQQ / GLD). Pick a different asset class with one of these mutually-exclusive flags:

| Flag         | Class            | Example                                       |
| ------------ | ---------------- | --------------------------------------------- |
| _(none)_     | Stocks & ETFs    | `pn fetch --ticker AAPL`                      |
| `--crypto`   | Cryptocurrency   | `pn fetch --ticker BTCUSD --crypto`           |
| `--forex`    | Forex pairs      | `pn fetch --ticker EURUSD --forex`            |
| `--indices`  | Market indices   | `pn fetch --ticker SPX --indices`             |

Symbols are always in the bare form — the CLI adds Polygon's `X:` / `C:` / `I:` prefix behind the scenes based on the market flag. Only one market flag may be set at a time; passing more than one is a validation error.

When a `fetch` on the stocks market returns zero bars, the CLI prints a hint suggesting the crypto/forex/indices flag — a common mistake is running `pn fetch --ticker BTCUSD` and getting nothing back because BTCUSD is not a stock.

### Optimize (`pn optimize`)

Grid-search every `pn.param(...)` declaration in the strategy on Sentimentor's optimizer service — **Elite**:

```bash
pn optimize --ticker NVDA --days 365
pn optimize --ticker BTCUSD --days 365 --crypto
pn optimize --strategy strategy.pinenode --ticker NVDA --grid grid.json --json
```

`grid.json` shape:

```json
{
  "Fast Period": { "min": 5, "max": 50, "step": 5 },
  "Slow Period": { "min": 20, "max": 200, "step": 10 }
}
```

When `--grid` is omitted, the optimizer uses the bounds declared in each `pn.param(...)` call.

### Cloud library (`pn push` / `pn pull`)

Round-trip strategies through your Sentimentor cloud library — **Elite**:

```bash
pn push --name "NVDA EMA Cross"
pn pull                              # list saved strategies
pn pull <id> --out strat.pinenode
```

### Deploy (`pn deploy`) — CLI v2.0 (October)

Paper trading — **Trader**:

```bash
pn deploy --strategy strategy.pinenode --ticker NVDA --paper --capital 10000
```

Live trading — **Trader** (prompts for confirmation unless `--yes`):

```bash
pn deploy --strategy strategy.pinenode --ticker NVDA --live --capital 5000 \
  --stop-loss-pct 2 --take-profit-pct 6 --position-size-pct 25 --yes
```

Stop a running deployment:

```bash
pn deploy stop <deployment-id>
```

## File formats

### Strategies

| Extension | Treated as |
|---|---|
| `.pinenode`, `.js`, `.ts` | PineNode JS — executed as-is |
| `.pine` | Pine v5 — auto-transpiled before execution; warnings are surfaced |

### Bars

**JSON**:
```json
[
  { "time": 1735689600000, "open": 100.5, "high": 101.2, "low": 100.1, "close": 100.8, "volume": 1234567 }
]
```

**CSV** (header required, columns order-independent):
```
time,open,high,low,close,volume
2024-01-02T09:30:00Z,100.5,101.2,100.1,100.8,1234567
```

`time` accepts Unix milliseconds, an integer string, or any ISO-8601 datetime.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Command completed successfully |
| 1 | Usage error / bad input |
| 2 | Strategy failed to load (transpile / sandbox error) |
| 3 | Backtest threw at runtime |
| 4 | Upgrade required — your plan doesn't include this command |
| 5 | Not logged in — run `pn login` |
| 6 | API error from `api.sentimentor.com` |
| 99 | Unexpected CLI bug — please file an issue |

## Environment overrides

| Variable | Default | Use case |
|---|---|---|
| `SENTIMENTOR_API_BASE` | `https://api.sentimentor.com` | Point at staging / dev environments |
| `SENTIMENTOR_WEB_BASE` | `https://app.sentimentor.com` | Same, for the login URL |
| `NO_COLOR` | `0` | Disable ANSI colors |
| `XDG_CONFIG_HOME` | `~/.config` | Move credentials file location |

## Capabilities matrix

Aligned with `cliAuthService.ts` in the auth service.

| Command | Pro | Elite | Trader |
|---|---|---|---|
| `login` / `logout` / `whoami` / `help` | ✓ | ✓ | ✓ |
| `backtest --bars <file>` (local, offline) | ✓ | ✓ | ✓ |
| `backtest --ticker` / `fetch` (cloud bar data) | | ✓ | ✓ |
| `backtest --sentimentor` (dark pool / options flow / sentiment inputs) | | ✓ | ✓ |
| `optimize` | | ✓ | ✓ |
| `push` / `pull` (cloud strategy library) | | ✓ | ✓ |
| `deploy --paper` | | | ✓ (2.0 — October) |
| `deploy --live` | | | ✓ (2.0 — October) |

## License

Apache-2.0
