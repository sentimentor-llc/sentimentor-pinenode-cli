// pn run deploy — ship a strategy to paper / live trading.
//
//   • --paper → Elite+. Strategy is started by the Sentimentor
//     deploy service against a paper-trading broker account
//     (Alpaca paper by default).
//   • --live  → Trader only. Same flow but against real-money
//     execution. The CLI prompts for an explicit confirmation
//     before sending the request — `--yes` skips the prompt for
//     CI / automation.
//
// The server is the source of truth for the deployment lifecycle:
// the CLI just submits + prints the deployment id, then exits.
// `pn run deploy stop <id>` tears it down later.

import { deployStrategy, stopDeployment } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { resolveStrategySource } from '../util/strategyIo.js';
import { ui } from '../util/ui.js';

export interface DeployOptions {
  strategyPath: string;
  ticker: string;
  timeframe: string;
  mode: 'paper' | 'live';
  capital: number;
  stopLossPercent?: number;
  takeProfitPercent?: number;
  positionSizePercent?: number;
  yes: boolean;
}

export async function deployCommand(opts: DeployOptions, cliVersion: string): Promise<number> {
  const capability = opts.mode === 'live' ? 'liveDeploy' : 'paperDeploy';
  const creds = await requireCapability(capability, cliVersion);

  let code: string;
  try {
    const resolved = await resolveStrategySource(opts.strategyPath, cliVersion);
    code = resolved.code;
    if (resolved.label.startsWith('cloud:')) {
      ui.info(`Loaded ${resolved.label} from your cloud library.`);
    }
  } catch (e: any) {
    ui.error(`Could not read strategy: ${e?.message ?? e}`);
    return 1;
  }

  if (opts.mode === 'live' && !opts.yes) {
    ui.warn(`You are about to deploy "${opts.strategyPath}" to LIVE TRADING on ${opts.ticker}.`);
    ui.warn(`Capital: $${opts.capital.toFixed(2)}. Stops will be enforced server-side.`);
    const ok = await ui.confirm('Continue?', { initial: false });
    if (!ok) {
      ui.error('Aborted.');
      return 1;
    }
  }

  ui.info(`Submitting ${opts.mode} deployment for ${opts.ticker}…`);
  let res: Awaited<ReturnType<typeof deployStrategy>>;
  try {
    res = await deployStrategy(creds.token, {
      code,
      ticker: opts.ticker,
      timeframe: opts.timeframe,
      mode: opts.mode,
      capital: opts.capital,
      riskParams: {
        stopLossPercent:    opts.stopLossPercent,
        takeProfitPercent:  opts.takeProfitPercent,
        positionSizePercent: opts.positionSizePercent,
      },
    });
  } catch (e: any) {
    ui.error(`Deploy failed: ${e?.message ?? e}`);
    return 1;
  }

  ui.success(`Deployment ${res.deploymentId} ${res.status}`);
  ui.dim(`Broker account: ${res.brokerAccountId}`);
  ui.dim(`Stop with: pn run deploy stop ${res.deploymentId}`);
  return 0;
}

/** Tear down a running deployment. Invoked as
 *  `pn run deploy stop <id>`. Gated under the same
 *  capability the deployment was started with (paper or live),
 *  fetched fresh from the server so the user's plan changes since
 *  the deploy don't strand them with no way to stop. */
export async function deployStopCommand(deploymentId: string, cliVersion: string): Promise<number> {
  // We don't know whether the deployment is paper or live without
  // asking the server; gate on paperDeploy as the more permissive
  // option and let the server enforce the right capability.
  const creds = await requireCapability('paperDeploy', cliVersion);
  try {
    await stopDeployment(creds.token, deploymentId);
    ui.success(`Stopped deployment ${deploymentId}`);
    return 0;
  } catch (e: any) {
    ui.error(`Stop failed: ${e?.message ?? e}`);
    return 1;
  }
}
