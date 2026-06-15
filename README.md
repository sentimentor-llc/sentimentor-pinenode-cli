# @sentimentor/pine-cli

The PineNode command-line interface. Run PineNode strategies, fetch market data, optimize parameters, and deploy to paper / live trading — all from your terminal.

## Install

```bash
npm install -g @sentimentor/pine-cli
```

This installs a `sentimentor` binary. The `pine` keyword is the CLI's namespace:

```bash
sentimentor pine help
```

(Plain `sentimentor run ...` also works — the `pine` prefix is optional.)

## Authentication

The CLI is free to install. Most features need a Sentimentor account:

```bash
sentimentor pine login
```

That opens https://app.sentimentor.com/account/cli-tokens. Click **Generate token**, copy the value, paste it back at the CLI prompt. The token is stored in `~/.config/sentimentor/credentials.json` (mode 600). To check what's saved:

```bash
sentimentor pine whoami
```

Sign out (revokes the token server-side too):

```bash
sentimentor pine logout
```

## Commands

### Backtest (`pine run`)

Local backtest against your own data — **free**:

```bash
sentimentor pine run strategy.pinenode --bars bars.json
sentimentor pine run strategy.pine     --bars bars.csv --capital 25000 --json
```

Fetched bars + optional Sentimentor inputs — **Pro**:

```bash
sentimentor pine run strategy.pinenode --ticker NVDA --days 365 --timeframe 1d
sentimentor pine run strategy.pinenode --ticker NVDA --sentimentor
```

### Data (`pine fetch`)

Pull historical OHLCV bars to disk — **Pro**:

```bash
sentimentor pine fetch --ticker AAPL --days 730 --timeframe 1d --out aapl.json
```

### Optimize (`pine optimize`)

Grid-search every `pn.param(...)` declaration in the strategy on Sentimentor's optimizer service — **Pro**:

```bash
sentimentor pine optimize strategy.pinenode --ticker NVDA --days 365
sentimentor pine optimize strategy.pinenode --ticker NVDA --grid grid.json --json
```

`grid.json` shape:

```json
{
  "Fast Period": { "min": 5, "max": 50, "step": 5 },
  "Slow Period": { "min": 20, "max": 200, "step": 10 }
}
```

When `--grid` is omitted, the optimizer uses the bounds declared in each `pn.param(...)` call.

### Cloud library (`pine push` / `pull`)

Round-trip strategies through your Sentimentor cloud library — **Pro**:

```bash
sentimentor pine push strategy.pinenode --name "NVDA EMA Cross"
sentimentor pine pull                         # list saved strategies
sentimentor pine pull <id> --out strat.pinenode
```

### Deploy (`pine deploy`)

Paper trading — **Pro**:

```bash
sentimentor pine deploy strategy.pinenode --ticker NVDA --paper --capital 10000
```

Live trading — **Enterprise** (prompts for confirmation unless `--yes`):

```bash
sentimentor pine deploy strategy.pinenode --ticker NVDA --live --capital 5000 \
  --stop-loss-pct 2 --take-profit-pct 6 --position-size-pct 25 --yes
```

Stop a running deployment:

```bash
sentimentor pine deploy stop <deployment-id>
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
| 5 | Not logged in — run `sentimentor pine login` |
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

| Command | Free | Pro | Enterprise |
|---|---|---|---|
| `login` / `logout` / `whoami` / `help` | ✓ | ✓ | ✓ |
| `run --bars <file>` | ✓ | ✓ | ✓ |
| `run --ticker` / `fetch` | | ✓ | ✓ |
| `run --sentimentor` | | ✓ | ✓ |
| `optimize` | | ✓ | ✓ |
| `push` / `pull` | | ✓ | ✓ |
| `deploy --paper` | | ✓ | ✓ |
| `deploy --live` | | | ✓ |

## License

Apache-2.0
