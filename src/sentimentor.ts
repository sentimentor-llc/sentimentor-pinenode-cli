// sentimentor — CLI entry point.
//
// All this file does is parse argv, dispatch to a command module,
// and translate the command's exit code / thrown errors into a
// clean termination. Every command module owns its own user-facing
// output via `util/ui.ts`.

import { parseArgs, flagInt, flagBool, flagStr } from './args.js';
import { printUsage, VERSION } from './usage.js';
import { ui } from './util/ui.js';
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
    // ── Auth ────────────────────────────────────────────────────
    case 'login':
      return loginCommand(VERSION, flagStr(flags, 'token'));
    case 'logout':
      return logoutCommand();
    case 'whoami':
      return whoamiCommand(VERSION, { refresh: flagBool(flags, 'refresh') });

    // ── Backtest ────────────────────────────────────────────────
    case 'run': {
      const strategyPath = positionals[0];
      if (!strategyPath) {
        ui.error('Usage: sentimentor pine run <strategy> --bars <file> | --ticker <symbol>');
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
        withSentimentor: flagBool(flags, 'sentimentor'),
      }, VERSION);
    }

    // ── Data ────────────────────────────────────────────────────
    case 'fetch': {
      const ticker = flagStr(flags, 'ticker');
      const out = flagStr(flags, 'out');
      if (!ticker || !out) {
        ui.error('Usage: sentimentor pine fetch --ticker <symbol> --out <file> [--days N] [--timeframe TF]');
        return 1;
      }
      return fetchCommand({
        ticker,
        out,
        days: flagInt(flags, 'days', 365),
        timeframe: flagStr(flags, 'timeframe', '1d')!,
      }, VERSION);
    }

    // ── Optimization ────────────────────────────────────────────
    case 'optimize': {
      const strategyPath = positionals[0];
      const ticker = flagStr(flags, 'ticker');
      if (!strategyPath || !ticker) {
        ui.error('Usage: sentimentor pine optimize <strategy> --ticker <symbol> [--days N] [--timeframe TF] [--grid grid.json]');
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

    // ── Cloud library ───────────────────────────────────────────
    case 'push': {
      const strategyPath = positionals[0];
      if (!strategyPath) {
        ui.error('Usage: sentimentor pine push <strategy> [--name "Display name"]');
        return 1;
      }
      return pushCommand({ strategyPath, name: flagStr(flags, 'name') }, VERSION);
    }
    case 'pull': {
      return pullCommand({ id: positionals[0], out: flagStr(flags, 'out') }, VERSION);
    }

    // ── Deploy ──────────────────────────────────────────────────
    case 'deploy': {
      // `deploy stop <id>` is a subcommand of deploy — handle it
      // before treating positionals[0] as a strategy file.
      if (positionals[0] === 'stop') {
        const id = positionals[1];
        if (!id) { ui.error('Usage: sentimentor pine deploy stop <deployment-id>'); return 1; }
        return deployStopCommand(id, VERSION);
      }
      const strategyPath = positionals[0];
      const ticker = flagStr(flags, 'ticker');
      const isLive = flagBool(flags, 'live');
      const isPaper = flagBool(flags, 'paper') || !isLive;
      if (!strategyPath || !ticker) {
        ui.error('Usage: sentimentor pine deploy <strategy> --ticker <symbol> --paper|--live');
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
      ui.error(`Unknown command: ${args.subcommand}`);
      printUsage(process.stderr);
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
