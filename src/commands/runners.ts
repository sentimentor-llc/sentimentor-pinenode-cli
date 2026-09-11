import { createRunner, deleteRunner, listRunners, listStrategies, updateRunner } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { ui } from '../util/ui.js';

export async function runnersCommand(action: string | undefined, args: string[], flags: Record<string, string>, cliVersion: string): Promise<number> {
  const creds = await requireCapability('cloudSave', cliVersion);
  if (!action || action === 'list' || action === 'history' || action === 'status') {
    const response = await listRunners(creds.token);
    let rows = response.runners;
    if (args[0]) rows = rows.filter(row => row.id === args[0]);
    if (flags.json === 'true') process.stdout.write(JSON.stringify({ runners: rows, quota: response.quota }, null, 2) + '\n');
    else for (const row of rows) {
      ui.plain(`  ${row.id}  ${row.status}  ${row.execution_mode}  ${row.ticker}/${row.timeframe}  ${row.strategyName}`);
      if (action === 'history') (row.recent_runs || []).forEach((run: any) => ui.dim(`    ${run.evaluated_at} ${run.status} ${run.action || ''} ${run.error || ''}`));
    }
    return 0;
  }
  let strategyId = flags.strategy;
  const runnerId = args[0];
  if ((action === 'pause' || action === 'resume' || action === 'remove') && (!strategyId || !runnerId)) { ui.error(`Usage: pn runners ${action} <runner-id> --strategy <cloud-strategy-id>`); return 1; }
  if (strategyId) {
    const matches = (await listStrategies(creds.token)).strategies.filter(row => row.id === strategyId || row.name.toLowerCase() === strategyId!.toLowerCase());
    if (matches.length !== 1) { ui.error(matches.length ? 'Strategy name is ambiguous; use its ID.' : `Strategy not found: ${strategyId}`); return 1; }
    strategyId = matches[0].id;
  }
  if (action === 'pause' || action === 'resume') await updateRunner(creds.token, strategyId!, runnerId, action === 'resume' ? 'active' : 'paused');
  else if (action === 'remove') await deleteRunner(creds.token, strategyId!, runnerId);
  else if (action === 'create') {
    if (!strategyId || !flags.ticker) { ui.error('Usage: pn runners create --strategy <id> --ticker <symbol> [--paper|--simulated]'); return 1; }
    if (flags.paper === 'true') await requireCapability('paperDeploy', cliVersion);
    const response = await createRunner(creds.token, { strategyId, ticker: flags.ticker, timeframe: flags.timeframe || '1d', executionMode: flags.paper === 'true' ? 'alpaca_paper' : 'simulated', maxOrderNotional: Number(flags['max-order-notional']) || undefined, maxOrdersPerDay: Number(flags['max-orders-per-day']) || undefined, dailyLossLimit: Number(flags['daily-loss-limit']) || undefined });
    if (flags.json === 'true') process.stdout.write(JSON.stringify(response, null, 2) + '\n'); else response.runners.forEach(row => ui.success(`Runner ${row.id} active (${row.execution_mode}).`));
    return 0;
  } else { ui.error('Usage: pn runners <list|status|history|create|pause|resume|remove> …'); return 1; }
  ui.success(`Runner ${runnerId} ${action === 'remove' ? 'removed' : action + 'd'}.`);
  return 0;
}
