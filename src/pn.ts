// pn — Sentimentor PineNode CLI entry point.
//
// All this file does is parse argv, dispatch to a command module,
// and translate the command's exit code / thrown errors into a
// clean termination. Every command module owns its own user-facing
// output via `util/ui.ts`.
//
// Command surface (1.0):
//   • Auth is top-level:      pn login | logout | whoami
//   • Functional verbs accept BOTH `pn <verb>` and `pn run <verb>`:
//       pn fetch    --ticker <symbol> --out <file>      (or `pn run fetch …`)
//       pn backtest [--strategy <file>] --bars <file>   (or `pn run backtest …`)
//       pn optimize [--strategy <file>] --ticker <symbol>
//       pn push     [--strategy <file>] [--name "…"]
//       pn pull     [<id>] [--out <file>]
//       pn deploy   [--strategy <file>] --ticker <symbol> --paper|--live
//       pn deploy stop <deployment-id>
//   • The top-level shorthand was added 2026-07-29 to match how the
//     landing page markets the CLI (`pn fetch --ticker AAPL --days 30`
//     etc.). The `pn run <verb>` form is kept for backcompat — any
//     scripts written against the 1.0 surface keep working.
//   • `--strategy` is optional — when omitted, the CLI reads
//     `./strategy.pinenode` from the cwd. `--strategy other.pinenode`
//     overrides the default. See util/strategyIo.ts::resolveStrategyPath.

import { parseArgs, flagInt, flagBool, flagStr } from './args.js';
import { printUsage, VERSION } from './usage.js';
import { ui } from './util/ui.js';
import { DEFAULT_STRATEGY_PATH, resolveStrategyPath } from './util/strategyIo.js';
import { resolveMarket } from './util/market.js';
import { ApiError, NeedsLoginError, UpgradeRequiredError } from './auth/apiClient.js';

import { loginCommand } from './commands/login.js';
import { logoutCommand } from './commands/logout.js';
import { whoamiCommand } from './commands/whoami.js';
import { runCommand } from './commands/run.js';
import { fetchCommand } from './commands/fetch.js';
import { optimizeCommand } from './commands/optimize.js';
import { pushCommand } from './commands/push.js';
import { pullCommand } from './commands/pull.js';
import { deployCommand, deployStopCommand } from './commands/deploy.js';

async function main(): Promise<number> {
  const args = parseArgs(process.argv);
  // parseArgs normalizes front-of-argv --help/-h/--version/-v to the
  // bare 'help'/'version' subcommand — see args.ts. That's why the
  // dashed variants aren't listed here anymore.
  if (!args.subcommand || args.subcommand === 'help') {
    printUsage();
    return 0;
  }
  if (args.subcommand === 'version') {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  const { positionals, flags } = args;

  // Functional verbs that are accepted BOTH at the top level
  // (`pn fetch`, `pn optimize`, …) and after `pn run` (`pn run fetch`,
  // …). Everything past the verb is that verb's own positional list.
  const FUNCTIONAL_VERBS = new Set(['backtest', 'fetch', 'optimize', 'push', 'pull', 'deploy']);

  switch (args.subcommand) {
    // ── Auth (top-level) ────────────────────────────────────────────
    case 'login':
      return loginCommand(VERSION, flagStr(flags, 'token'));
    case 'logout':
      return logoutCommand();
    case 'whoami':
      return whoamiCommand(VERSION, { refresh: flagBool(flags, 'refresh') });

    // ── `pn run <verb>` — explicit sub-verb form ────────────────────
    // Kept for backcompat with 1.0 documentation. The first positional
    // becomes the sub-verb; everything past it is that verb's positional
    // list. See dispatchVerb() below for the actual per-verb logic.
    case 'run': {
      const verb = positionals[0];
      const rest = positionals.slice(1);
      if (!verb) {
        ui.error('Usage: pn run <backtest|fetch|optimize|push|pull|deploy> [options]');
        return 1;
      }
      return dispatchVerb(verb, rest, flags);
    }

    default:
      // ── `pn <verb>` — top-level shorthand ─────────────────────────
      // Added 2026-07-29 so the CLI matches how the landing page
      // markets it. Anything in FUNCTIONAL_VERBS resolves through the
      // same dispatcher as `pn run <verb>` — no code duplication.
      if (FUNCTIONAL_VERBS.has(args.subcommand)) {
        return dispatchVerb(args.subcommand, positionals, flags);
      }
      ui.error(`Unknown command: ${args.subcommand}`);
      printUsage(process.stderr);
      return 1;
  }
}

/** Dispatch a functional verb (backtest / fetch / optimize / push /
 *  pull / deploy). Reached from BOTH `pn <verb>` and `pn run <verb>` —
 *  both forms route here so there's a single source of truth for the
 *  per-verb options + validation. Strategy files ride on `--strategy`
 *  (not a positional) so the verb slot always names functionality. */
async function dispatchVerb(
  verb: string,
  rest: string[],
  flags: Record<string, string>,
): Promise<number> {
  switch (verb) {
    // ── Backtest ───────────────────────────────────────────────────
    case 'backtest': {
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      if (!strategyPath) {
        ui.error(`Usage: pn backtest [--strategy <file>] --bars <file> | --ticker <symbol>`);
        ui.plain(`  --strategy defaults to ./${DEFAULT_STRATEGY_PATH} when omitted; none found in the current directory.`);
        return 1;
      }
      const marketRes = resolveMarket(flags);
      if (marketRes.error) { ui.error(marketRes.error); return 1; }
      return runCommand({
        strategyPath,
        barsPath: flagStr(flags, 'bars'),
        ticker: flagStr(flags, 'ticker'),
        days: flagInt(flags, 'days', 365),
        timeframe: flagStr(flags, 'timeframe', '1d')!,
        capital: flagInt(flags, 'capital', 10_000),
        jsonOutput: flagBool(flags, 'json'),
        richOutput: flagBool(flags, 'rich'),
        // Individual chart-type toggles. Combining them is additive:
        // `--chart-line --chart-bar` renders equity + drawdown +
        // histogram. `--rich` is a shortcut for all four.
        chartFlags: {
          line:    flagBool(flags, 'chart-line'),
          bar:     flagBool(flags, 'chart-bar'),
          scatter: flagBool(flags, 'chart-scatter'),
          table:   flagBool(flags, 'chart-table'),
        },
        withSentimentor: flagBool(flags, 'sentimentor'),
        market: marketRes.market,
      }, VERSION);
    }

    // ── Fetch bars to disk (or stdout / chart) ────────────────────
    case 'fetch': {
      const ticker = flagStr(flags, 'ticker');
      if (!ticker) {
        ui.error('Usage: pn fetch --ticker <symbol> [--crypto | --forex | --indices] [--out <file> | --chart-line | --chart-bar | --chart-scatter | --chart-table]');
        ui.plain('  Without --out or any --chart-*, bars are dumped as JSON to stdout.');
        ui.plain('  Default market is stocks (also handles ETFs). Pick a market with --crypto, --forex, or --indices.');
        return 1;
      }
      const marketRes = resolveMarket(flags);
      if (marketRes.error) { ui.error(marketRes.error); return 1; }
      return fetchCommand({
        ticker,
        out: flagStr(flags, 'out'),
        days: flagInt(flags, 'days', 365),
        timeframe: flagStr(flags, 'timeframe', '1d')!,
        // Same chart-* set as backtest, but the render targets raw
        // bars (close-price line/scatter + volume bars + summary
        // stats) rather than a backtest report.
        chartFlags: {
          line:    flagBool(flags, 'chart-line'),
          bar:     flagBool(flags, 'chart-bar'),
          scatter: flagBool(flags, 'chart-scatter'),
          table:   flagBool(flags, 'chart-table'),
        },
        market: marketRes.market,
      }, VERSION);
    }

    // ── Grid-search optimize ───────────────────────────────────────
    case 'optimize': {
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      const ticker = flagStr(flags, 'ticker');
      if (!strategyPath || !ticker) {
        ui.error('Usage: pn optimize [--strategy <file>] --ticker <symbol> [--crypto | --forex | --indices] [--days N] [--timeframe TF] [--grid grid.json]');
        if (!strategyPath) ui.plain(`  --strategy defaults to ./${DEFAULT_STRATEGY_PATH} when omitted; none found in the current directory.`);
        return 1;
      }
      const marketRes = resolveMarket(flags);
      if (marketRes.error) { ui.error(marketRes.error); return 1; }
      return optimizeCommand({
        strategyPath,
        ticker,
        timeframe: flagStr(flags, 'timeframe', '1d')!,
        days: flagInt(flags, 'days', 365),
        capital: flagInt(flags, 'capital', 10_000),
        gridPath: flagStr(flags, 'grid'),
        jsonOutput: flagBool(flags, 'json'),
        market: marketRes.market,
      }, VERSION);
    }

    // ── Cloud library ──────────────────────────────────────────────
    case 'push': {
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      if (!strategyPath) {
        ui.error('Usage: pn push [--strategy <file>] [--name "Display name"]');
        ui.plain(`  --strategy defaults to ./${DEFAULT_STRATEGY_PATH} when omitted; none found in the current directory.`);
        return 1;
      }
      return pushCommand({ strategyPath, name: flagStr(flags, 'name') }, VERSION);
    }
    case 'pull': {
      // `id` remains a bare positional after the sub-verb; that's the
      // only spot where a positional makes sense (it's an opaque
      // cloud id, not a filesystem path).
      return pullCommand({ id: rest[0], out: flagStr(flags, 'out') }, VERSION);
    }

    // ── Deploy (2.0 — October preview) ─────────────────────────────
    case 'deploy': {
      // `pn run deploy stop <id>` — surface it before the strategy check.
      if (rest[0] === 'stop') {
        const id = rest[1];
        if (!id) { ui.error('Usage: pn deploy stop <deployment-id>'); return 1; }
        return deployStopCommand(id, VERSION);
      }
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      const ticker = flagStr(flags, 'ticker');
      const isLive = flagBool(flags, 'live');
      if (!strategyPath || !ticker) {
        ui.error('Usage: pn deploy [--strategy <file>] --ticker <symbol> --paper|--live');
        if (!strategyPath) ui.plain(`  --strategy defaults to ./${DEFAULT_STRATEGY_PATH} when omitted; none found in the current directory.`);
        return 1;
      }
      return deployCommand({
        strategyPath,
        ticker,
        timeframe: flagStr(flags, 'timeframe', '1d')!,
        mode: isLive ? 'live' : 'paper',
        capital: flagInt(flags, 'capital', 10_000),
        stopLossPercent: flags['stop-loss-pct'] ? Number(flags['stop-loss-pct']) : undefined,
        takeProfitPercent: flags['take-profit-pct'] ? Number(flags['take-profit-pct']) : undefined,
        positionSizePercent: flags['position-size-pct'] ? Number(flags['position-size-pct']) : undefined,
        yes: flagBool(flags, 'yes'),
      }, VERSION);
    }

    default:
      ui.error(`Unknown verb: ${verb}`);
      ui.plain('Try: pn <backtest|fetch|optimize|push|pull|deploy> …');
      ui.plain('Or:  pn run <backtest|fetch|optimize|push|pull|deploy> …');
      return 1;
  }
}

// ── Top-level error translation ─────────────────────────────────────
// Commands throw structured ApiErrors; main() catches them once at
// the top so each command file stays focused on its happy path.
main()
  .then((code) => process.exit(code))
  .catch((err) => {
    if (err instanceof UpgradeRequiredError) {
      ui.error(err.message);
      ui.plain(`  Your plan:      ${err.currentTier}`);
      ui.plain(`  Required tier:  ${err.requiredTier}`);
      ui.plain(`  Upgrade at:     ${err.upgradeUrl}`);
      process.exit(4);
    }
    if (err instanceof NeedsLoginError) {
      ui.error(err.message);
      process.exit(5);
    }
    if (err instanceof ApiError) {
      ui.error(err.message);
      process.exit(6);
    }
    // Anything else is a bug — print the stack so we can debug.
    ui.error(`Unexpected error: ${err?.message ?? err}`);
    if (err?.stack) process.stderr.write(`${err.stack}\n`);
    process.exit(99);
  });
