// pn — Sentimentor PineNode CLI entry point.
//
// All this file does is parse argv, dispatch to a command module,
// and translate the command's exit code / thrown errors into a
// clean termination. Every command module owns its own user-facing
// output via `util/ui.ts`.
//
// Command surface (1.3.1):
//   • Auth is top-level:      pn login | logout | whoami
//   • Functional verbs accept BOTH `pn <verb>` and `pn run <verb>`:
//       pn fetch    --ticker <symbol> --out <file>      (or `pn run fetch …`)
//       pn backtest [--strategy <file>] --bars <file>   (or `pn run backtest …`)
//       pn optimize [--strategy <file>] --ticker <symbol>
//       pn push     [--strategy <file>] [--name "…"]
//       pn pull     [<id>] [--out <file>]
//       pn deploy   --strategy <cloud-name-or-id> --ticker <symbol> --paper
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
import { analyzeCommand } from './commands/analyze.js';
import { debugCommand } from './commands/debug.js';
import { convertIndicatorCommand, initIndicatorCommand, runIndicatorCommand } from './commands/indicator.js';
import { convertStrategyCommand } from './commands/convert.js';
import { libraryCommand } from './commands/library.js';
import { strategiesCommand } from './commands/strategies.js';
import { runnersCommand } from './commands/runners.js';
import { validateCommand } from './commands/validate.js';
import { ledgerCommand, verifyPublishCommand } from './commands/proof.js';
import { augurCommand } from './commands/augur.js';
import * as fs from 'node:fs';

function jsonObjectFlag(flags: Record<string, string>, name: string): Record<string, any> | undefined {
  const raw = flagStr(flags, name);
  if (!raw) return undefined;
  const source = fs.existsSync(raw) ? fs.readFileSync(raw, 'utf8') : raw;
  const value = JSON.parse(source);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`--${name} must be a JSON object or a path to one.`);
  return value;
}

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
  const FUNCTIONAL_VERBS = new Set(['backtest', 'fetch', 'validate', 'optimize', 'push', 'pull', 'strategies', 'runners', 'forward', 'deploy', 'analyze', 'debug', 'convert', 'indicator', 'library', 'verify', 'ledger', 'augur']);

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
        ui.error('Usage: pn run <backtest|fetch|validate|optimize|push|pull|strategies|runners|forward|deploy|analyze|debug|convert|indicator|library|verify|ledger|augur> [options]');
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
        // Risk guardrails (opt-in; 0 = off). Enables A/B of the engine's
        // rule-based risk management.
        trendFilter: flagInt(flags, 'trend-filter', 0),
        trailingStop: flagInt(flags, 'trailing-stop', 0),
        stopLoss: flagInt(flags, 'stop-loss', 0),
        positionSize: flagInt(flags, 'position-size', 100),
        equityOut: flagStr(flags, 'equity-out'),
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
        parameters: jsonObjectFlag(flags, 'params'),
      }, VERSION);
    }

    // ── Fetch bars to disk (or stdout / chart) ────────────────────
    case 'fetch': {
      const ticker = flagStr(flags, 'ticker');
      if (!ticker) {
        ui.error('Usage: pn fetch --ticker <symbol> [--crypto | --forex | --indices | --futures] [--out <file> | --chart-*]');
        ui.plain('  Without --out or any --chart-*, bars are dumped as JSON to stdout.');
        ui.plain('  Default market is stocks (also handles ETFs). Pick a market with --crypto, --forex, --indices, or --futures.');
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
      const barsPath = flagStr(flags, 'bars');
      if (!strategyPath || (!ticker && !barsPath)) {
        ui.error('Usage: pn optimize [--strategy <file>] (--ticker <symbol> | --bars <file>) [--grid grid.json]');
        if (!strategyPath) ui.plain(`  --strategy defaults to ./${DEFAULT_STRATEGY_PATH} when omitted; none found in the current directory.`);
        return 1;
      }
      const marketRes = resolveMarket(flags);
      if (marketRes.error) { ui.error(marketRes.error); return 1; }
      return optimizeCommand({
        strategyPath,
        ticker: ticker || 'LOCAL',
        timeframe: flagStr(flags, 'timeframe', '1d')!,
        days: flagInt(flags, 'days', 365),
        capital: flagInt(flags, 'capital', 10_000),
        gridPath: flagStr(flags, 'grid'),
        jsonOutput: flagBool(flags, 'json'),
        market: marketRes.market,
        barsPath,
      }, VERSION);
    }

    case 'validate': {
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      const ticker = flagStr(flags, 'ticker');
      if (!strategyPath || !ticker) { ui.error('Usage: pn validate [--strategy <file-or-cloud>] --ticker <symbol> [--days 3650] [--timeframe 1d]'); return 1; }
      return validateCommand({ strategyPath, ticker, timeframe: flagStr(flags, 'timeframe', '1d')!, days: flagInt(flags, 'days', 3650), capital: flagInt(flags, 'capital', 10_000), embargo: flagInt(flags, 'embargo', 5), project: flagStr(flags, 'project'), parameters: jsonObjectFlag(flags, 'params'), risk: jsonObjectFlag(flags, 'risk'), jsonOutput: flagBool(flags, 'json') }, VERSION);
    }

    case 'analyze': {
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      if (!strategyPath) { ui.error('Usage: pn analyze [--strategy <file-or-cloud>] [--json]'); return 1; }
      return analyzeCommand(strategyPath, flagBool(flags, 'json'), VERSION);
    }

    case 'debug': {
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      if (!strategyPath) { ui.error('Usage: pn debug [--strategy <file>] (--bars <file> | --ticker <symbol>)'); return 1; }
      const marketRes = resolveMarket(flags); if (marketRes.error) { ui.error(marketRes.error); return 1; }
      const list = (name: string) => (flagStr(flags, name) || '').split(',').map(v => v.trim()).filter(Boolean);
      return debugCommand({ strategyPath, barsPath: flagStr(flags, 'bars'), ticker: flagStr(flags, 'ticker'), days: flagInt(flags, 'days', 365), timeframe: flagStr(flags, 'timeframe', '1d')!, market: marketRes.market, capital: flagInt(flags, 'capital', 10_000), barBreakpoints: list('break-bars').map(Number).filter(Number.isInteger), conditionBreakpoints: list('break-if'), watches: list('watch'), parameters: jsonObjectFlag(flags, 'params'), jsonOutput: flagBool(flags, 'json') }, VERSION);
    }

    case 'convert': {
      const input = rest[0] || flagStr(flags, 'input');
      if (!input) { ui.error('Usage: pn convert <strategy.pine> [--out strategy.pinenode] [--indicator]'); return 1; }
      return flagBool(flags, 'indicator')
        ? convertIndicatorCommand(input, flagStr(flags, 'out'), flagBool(flags, 'json'))
        : convertStrategyCommand(input, flagStr(flags, 'out'), flagBool(flags, 'json'));
    }

    case 'indicator': {
      const action = rest[0];
      if (action === 'init') return initIndicatorCommand(flagStr(flags, 'out'));
      if (action === 'convert') {
        const input = rest[1] || flagStr(flags, 'input');
        if (!input) { ui.error('Usage: pn indicator convert <input.pine> [--out output.pinenode]'); return 1; }
        return convertIndicatorCommand(input, flagStr(flags, 'out'), flagBool(flags, 'json'));
      }
      if (action !== 'run') { ui.error('Usage: pn indicator <init|run|convert> …'); return 1; }
      const input = rest[1] || flagStr(flags, 'strategy');
      if (!input) { ui.error('Usage: pn indicator run <indicator.pinenode> (--bars <file> | --ticker <symbol>)'); return 1; }
      const marketRes = resolveMarket(flags); if (marketRes.error) { ui.error(marketRes.error); return 1; }
      return runIndicatorCommand({ input, barsPath: flagStr(flags, 'bars'), ticker: flagStr(flags, 'ticker'), days: flagInt(flags, 'days', 365), timeframe: flagStr(flags, 'timeframe', '1d')!, market: marketRes.market, parameters: jsonObjectFlag(flags, 'params'), output: flagStr(flags, 'out'), jsonOutput: flagBool(flags, 'json') }, VERSION);
    }

    case 'library':
      return libraryCommand(rest[0], rest[1], flagStr(flags, 'out'), flagBool(flags, 'json'));

    case 'strategies':
      return strategiesCommand(rest[0], rest[1], flags, VERSION);

    case 'runners':
      return runnersCommand(rest[0], rest.slice(1), flags, VERSION);

    case 'forward':
      return runnersCommand('create', [], { ...flags, simulated: 'true' }, VERSION);

    case 'ledger':
      return ledgerCommand(flags, VERSION);

    case 'verify': {
      if (rest[0] !== 'publish') { ui.error('Usage: pn verify publish [--strategy <file-or-cloud>] [--ticker SPY]'); return 1; }
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      if (!strategyPath) { ui.error('No strategy file or cloud strategy was provided.'); return 1; }
      return verifyPublishCommand(strategyPath, flags, VERSION);
    }

    case 'augur':
      return augurCommand(flags, VERSION);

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

    // ── Alpaca Paper deployment ────────────────────────────────────
    case 'deploy': {
      // `pn run deploy stop <id>` — surface it before the strategy check.
      if (rest[0] === 'stop') {
        const id = rest[1];
        if (!id) { ui.error('Usage: pn deploy stop <deployment-id>'); return 1; }
        return deployStopCommand(id, VERSION);
      }
      const strategyPath = resolveStrategyPath(flagStr(flags, 'strategy'));
      const ticker = flagStr(flags, 'ticker');
      const isPaper = flagBool(flags, 'paper');
      const isLive = flagBool(flags, 'live');
      if (!strategyPath || !ticker || isPaper === isLive) {
        ui.error('Usage: pn deploy --strategy <cloud-name-or-id> --ticker <symbol> --paper');
        if (!strategyPath) ui.plain(`  --strategy defaults to ./${DEFAULT_STRATEGY_PATH} when omitted; none found in the current directory.`);
        if (isPaper && isLive) ui.plain('  Choose exactly one execution mode; live trading is not available yet.');
        if (!isPaper && !isLive) ui.plain('  Pass --paper. Live trading is planned for December 2026.');
        return 1;
      }
      return deployCommand({
        strategyPath,
        ticker,
        timeframe: flagStr(flags, 'timeframe', '1d')!,
        mode: isLive ? 'live' : 'paper',
        capital: flags.capital !== undefined ? Number(flags.capital) : undefined,
        stopLossPercent: flags['stop-loss-pct'] ? Number(flags['stop-loss-pct']) : undefined,
        takeProfitPercent: flags['take-profit-pct'] ? Number(flags['take-profit-pct']) : undefined,
        positionSizePercent: flags['position-size-pct'] ? Number(flags['position-size-pct']) : undefined,
        maxOrderNotional: flags['max-order-notional'] !== undefined ? Number(flags['max-order-notional']) : undefined,
        maxOrdersPerDay: flags['max-orders-per-day'] !== undefined ? Number(flags['max-orders-per-day']) : undefined,
        dailyLossLimit: flags['daily-loss-limit'] !== undefined ? Number(flags['daily-loss-limit']) : undefined,
      }, VERSION);
    }

    default:
      ui.error(`Unknown verb: ${verb}`);
      ui.plain('Try: pn <backtest|fetch|validate|analyze|debug|optimize|convert|indicator|library|strategies|runners|forward|verify|ledger|deploy> …');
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
