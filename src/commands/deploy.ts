// pn deploy — activate a validated cloud strategy on Alpaca Paper.
//
//   • --paper → Elite / Trader. The strategy must already be saved in
//     Sentimentor and have a current server-owned final-lockbox pass.
//   • --live  → intentionally unavailable until December 2026.
//
// The server is the source of truth for the deployment lifecycle:
// the CLI just submits + prints the deployment id, then exits.
// `pn deploy stop <id>` pauses future scans later.

import { deployStrategy, stopDeployment } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { resolveStrategySource } from '../util/strategyIo.js';
import { validatePaperRiskOptions } from '../util/paperRisk.js';
import { ui } from '../util/ui.js';

export interface DeployOptions {
  strategyPath: string;
  ticker: string;
  timeframe: string;
  mode: 'paper' | 'live';
  capital?: number;
  stopLossPercent?: number;
  takeProfitPercent?: number;
  positionSizePercent?: number;
  maxOrderNotional?: number;
  maxOrdersPerDay?: number;
  dailyLossLimit?: number;
}

export async function deployCommand(opts: DeployOptions, cliVersion: string): Promise<number> {
  if (opts.mode === 'live') {
    ui.error('Live broker trading is not available yet. It is planned for December 2026.');
    ui.plain('  Use --paper to activate an eligible Alpaca Paper runner.');
    return 1;
  }

  const frozenOverrides = [
    ['--capital', opts.capital],
    ['--stop-loss-pct', opts.stopLossPercent],
    ['--take-profit-pct', opts.takeProfitPercent],
    ['--position-size-pct', opts.positionSizePercent],
  ].filter(([, value]) => value !== undefined);
  if (frozenOverrides.length) {
    ui.error(`${frozenOverrides.map(([flag]) => flag).join(', ')} cannot be changed during paper activation.`);
    ui.plain('  Capital, stops, position sizing, code, parameters, ticker, and timeframe are frozen by the final-lockbox pass.');
    ui.plain('  Change them in PineNode, revalidate, save the strategy, then deploy the new validated version.');
    return 1;
  }

  const riskError = validatePaperRiskOptions(opts);
  if (riskError) {
    ui.error(riskError);
    return 1;
  }

  const creds = await requireCapability('paperDeploy', cliVersion);

  let strategyId: string;
  try {
    const resolved = await resolveStrategySource(opts.strategyPath, cliVersion);
    if (!resolved.cloudId) {
      ui.error('Alpaca Paper can only activate a saved, server-validated cloud strategy.');
      ui.plain('  Save and validate this strategy in PineNode, then retry with:');
      ui.plain('  pn deploy --strategy "<cloud strategy name or id>" --ticker <TICKER> --paper');
      return 1;
    }
    strategyId = resolved.cloudId;
    ui.info(`Loaded ${resolved.label} from your cloud library.`);
  } catch (e: any) {
    ui.error(`Could not read strategy: ${e?.message ?? e}`);
    return 1;
  }

  ui.info(`Activating Alpaca Paper runner for ${opts.ticker}…`);
  let res: Awaited<ReturnType<typeof deployStrategy>>;
  try {
    res = await deployStrategy(creds.token, {
      strategyId,
      ticker: opts.ticker,
      timeframe: opts.timeframe,
      mode: 'paper',
      maxOrderNotional: opts.maxOrderNotional,
      maxOrdersPerDay: opts.maxOrdersPerDay,
      dailyLossLimit: opts.dailyLossLimit,
    });
  } catch (e: any) {
    ui.error(`Deploy failed: ${e?.message ?? e}`);
    return 1;
  }

  ui.success(`Alpaca Paper runner ${res.runnerId} ${res.status}`);
  if (res.brokerAccountLabel) ui.dim(`Broker account: ${res.brokerAccountLabel}`);
  ui.dim(`Pause future scans with: pn deploy stop ${res.deploymentId}`);
  return 0;
}

/** Tear down a running deployment. Invoked as
 *  `pn run deploy stop <id>`. Authentication is refreshed, but the
 *  paper-deploy entitlement is not required so a later plan change
 *  cannot strand the user with no way to pause future scans. */
export async function deployStopCommand(deploymentId: string, cliVersion: string): Promise<number> {
  // Stopping remains available after a downgrade so a plan change
  // cannot strand an active paper runner.
  const creds = await requireCapability('runLocalBacktest', cliVersion);
  try {
    await stopDeployment(creds.token, deploymentId);
    ui.success(`Paused Alpaca Paper runner ${deploymentId}`);
    return 0;
  } catch (e: any) {
    ui.error(`Stop failed: ${e?.message ?? e}`);
    return 1;
  }
}
