import { fetchLedger, publishVerify } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { resolveStrategySource } from '../util/strategyIo.js';
import { ui } from '../util/ui.js';

export async function ledgerCommand(flags: Record<string, string>, cliVersion: string): Promise<number> {
  const creds = await requireCapability('runLocalBacktest', cliVersion);
  const query = new URLSearchParams();
  ['ticker','sort','limit'].forEach(key => { if (flags[key]) query.set(key, flags[key]); });
  if (flags['generated-only'] === 'true') query.set('generatedOnly', 'true');
  if (flags['passed-only'] === 'true') query.set('passedOnly', 'true');
  const result = await fetchLedger(creds.token, query.toString());
  if (flags.json === 'true') process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  else for (const row of result.results || []) ui.plain(`  ${row.ticker || '—'}  return ${row.total_return_percent ?? row.totalReturnPercent ?? '—'}%  alpha ${row.alpha_percent ?? row.alphaPercent ?? '—'} pts  ${row.validation_status || row.status || 'exploratory'}  ${row.strategy_name || row.strategyName || ''}`);
  return 0;
}

export async function verifyPublishCommand(strategyPath: string, flags: Record<string, string>, cliVersion: string): Promise<number> {
  const creds = await requireCapability('cloudSave', cliVersion);
  const resolved = await resolveStrategySource(strategyPath, cliVersion);
  const result = await publishVerify(creds.token, { code: resolved.code, name: flags.name, ticker: flags.ticker, timeframe: flags.timeframe, lookbackDays: flags.days ? Number(flags.days) : undefined, intent: flags.intent });
  if (flags.json === 'true') process.stdout.write(JSON.stringify(result, null, 2) + '\n'); else ui.success(`Public verification link: ${result.url}`);
  return 0;
}
