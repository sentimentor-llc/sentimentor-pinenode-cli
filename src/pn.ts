// pn — Sentimentor PineNode CLI entry point.
//
// All this file does is parse argv, dispatch to a command module,
// and translate the command's exit code / thrown errors into a
// clean termination. Every command module owns its own user-facing
// output via `util/ui.ts`.
//
// Command surface (1.0):
//   • Auth is top-level:      pn login | logout | whoami
//   • Everything else runs under an explicit sub-verb:
//       pn run backtest [--strategy <file>] --bars <file> | --ticker …
//       pn run fetch    --ticker <symbol> --out <file>
//       pn run optimize [--strategy <file>] --ticker <symbol>
//       pn run push     [--strategy <file>] [--name "…"]
//       pn run pull     [<id>] [--out <file>]
//       pn run deploy   [--strategy <file>] --ticker <symbol> --paper|--live
//       pn run deploy stop <deployment-id>
//   • `--strategy` is optional — when omitted, the CLI reads
//     `./strategy.pinenode` from the cwd. `--strategy other.pinenode`
//     overrides the default. See util/strategyIo.ts::resolveStrategyPath.

import { parseArgs, flagInt, flagBool, flagStr } from './args.js';
import { printUsage, VERSION } from './usage.js';
import { ui } from './util/ui.js';
import { DEFAULT_STRATEGY_PATH, resolveStrategyPath } from './util/strategyIo.js';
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
  if (!args.subcommand || args.subcommand === 'help' || args.subcommand === '--help' || args.subcommand === '-h') {
    printUsage();
    return 0;
  }
  if (args.subcommand === 'version' || args.subcommand === '--version' || args.subcommand === '-v') {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  const { positionals, flags } = args;

  switch (args.subcommand) {
    // ── Auth (top-level) ────────────────────────────────────────────
    case 'login':
      return loginCommand(VERSION, flagStr(flags, 'token'));
    case 'logout':
      return logoutCommand();
    case 'whoami':
      return whoamiCommand(VERSION, { refresh: flagBool(flags, 'refresh') });

    // ── run <verb> — every functional command ───────────────────────
    // The `run` verb is a dispatcher over sub-verbs so each script
    // reads as "pn run <what-you-want-to-do>" rather than passing a
    // file path where a verb belongs.
    case 'run':
      return dispatchRun(positionals, flags);

    default:
      ui.error(`Unknown command: ${args.subcommand}`);
      printUsage(process.stderr);
      return 1;
  }
}

/** Dispatch the sub-verb that follows `pn run`. The first positional
 *  becomes the sub-verb (backtest / fetch / optimize / push / pull /
 *  deploy); everything past it is that sub-verb's own positional
 *  list. Strategy files ride on `--strategy` — not a positional —
 *  so the sub-verb slot always names a functionality. */
async function dispatchRun(
  positionals: string[],
  flags: Record<string, string>,
): Promise<number> {
  const verb = positionals[0];
  const rest = positionals.slice(1);

  if (!verb) {
    ui.error('Usage: pn run <backtest|fetch|optimize|push|pull|deploy> [options]');
    return 1;
  }

  switch (verb) {
    // ── Backtest ───────────────────────────────────────────────────
    case 'backtest': {
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      if (!strategyPath) {
        ui.error(`Usage: pn run backtest [--strategy <file>] --bars <file> | --ticker <symbol>`);
        ui.plain(`  --strategy defaults to ./${DEFAULT_STRATEGY_PATH} when omitted; none found in the current directory.`);
        return 1;
      }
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
      }, VERSION);
    }

    // ── Fetch bars to disk (or stdout / chart) ────────────────────
    case 'fetch': {
      const ticker = flagStr(flags, 'ticker');
      if (!ticker) {
        ui.error('Usage: pn run fetch --ticker <symbol> [--out <file> | --chart-line | --chart-bar | --chart-scatter | --chart-table]');
        ui.plain('  Without --out or any --chart-*, bars are dumped as JSON to stdout.');
        return 1;
      }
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
      }, VERSION);
    }

    // ── Grid-search optimize ───────────────────────────────────────
    case 'optimize': {
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      const ticker = flagStr(flags, 'ticker');
      if (!strategyPath || !ticker) {
        ui.error('Usage: pn run optimize [--strategy <file>] --ticker <symbol> [--days N] [--timeframe TF] [--grid grid.json]');
        if (!strategyPath) ui.plain(`  --strategy defaults to ./${DEFAULT_STRATEGY_PATH} when omitted; none found in the current directory.`);
        return 1;
      }
      return optimizeCommand({
        strategyPath,
        ticker,
        timeframe: flagStr(flags, 'timeframe', '1d')!,
        days: flagInt(flags, 'days', 365),
        capital: flagInt(flags, 'capital', 10_000),
        gridPath: flagStr(flags, 'grid'),
        jsonOutput: flagBool(flags, 'json'),
      }, VERSION);
    }

    // ── Cloud library ──────────────────────────────────────────────
    case 'push': {
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      if (!strategyPath) {
        ui.error('Usage: pn run push [--strategy <file>] [--name "Display name"]');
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
        if (!id) { ui.error('Usage: pn run deploy stop <deployment-id>'); return 1; }
        return deployStopCommand(id, VERSION);
      }
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      const ticker = flagStr(flags, 'ticker');
      const isLive = flagBool(flags, 'live');
      if (!strategyPath || !ticker) {
        ui.error('Usage: pn run deploy [--strategy <file>] --ticker <symbol> --paper|--live');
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
      ui.error(`Unknown "pn run" verb: ${verb}`);
      ui.plain('Try: pn run <backtest|fetch|optimize|push|pull|deploy>');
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
