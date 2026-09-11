import { createHash, randomUUID } from 'node:crypto';
import { updateStrategy, validateStrategy } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { resolveStrategySource } from '../util/strategyIo.js';
import { ui } from '../util/ui.js';

export interface ValidateOptions { strategyPath: string; ticker: string; timeframe: string; days: number; capital: number; embargo: number; project?: string; parameters?: Record<string, number | boolean>; risk?: Record<string, any>; jsonOutput: boolean; }
function stableProjectId(scope: string): string {
  const hex = createHash('sha256').update(scope).digest('hex').slice(0, 32).split('');
  hex[12] = '4';
  hex[16] = ['8', '9', 'a', 'b'][parseInt(hex[16], 16) % 4];
  const value = hex.join('');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}
export async function validateCommand(opts: ValidateOptions, cliVersion: string): Promise<number> {
  const creds = await requireCapability('fetchHistoricalData', cliVersion);
  const resolved = await resolveStrategySource(opts.strategyPath, cliVersion);
  ui.info(`Starting discovery → rolling validation → final lockbox for ${opts.ticker} …`);
  const projectId = opts.project || stableProjectId(`${resolved.cloudId || resolved.label}|${opts.ticker.toUpperCase()}|${opts.timeframe}`);
  const result = await validateStrategy(creds.token, { requestId: randomUUID(), researchProjectId: projectId, code: resolved.code, ticker: opts.ticker.toUpperCase(), timeframe: opts.timeframe, lookbackDays: Math.max(730, opts.days), initialCapital: opts.capital, risk: opts.risk || {}, parameters: opts.parameters || {}, embargoBars: opts.embargo, generatedByModel: null, generationContext: null });
  // A cloud strategy must retain the exact server-issued protocol so runner
  // activation can verify the frozen code/configuration against the lockbox.
  if (resolved.cloudId && result.protocol) {
    await updateStrategy(creds.token, resolved.cloudId, { researchProtocol: result.protocol });
  }
  if (opts.jsonOutput) { process.stdout.write(JSON.stringify(result, null, 2) + '\n'); return result?.protocol?.status === 'passed' ? 0 : 3; }
  const stages = result.stages || {};
  for (const [key, label] of [['discovery','Discovery'], ['validation','Rolling validation'], ['lockbox','Final lockbox']] as const) {
    const stage: any = stages[key];
    if (!stage) { ui.dim(`  — ${label}: sealed/not evaluated`); continue; }
    const passed = stage.verdict?.passed === true;
    ui.plain(`  ${passed ? '✓' : '✕'} ${label}: ${passed ? 'passed' : 'failed'} · score ${stage.verdict?.score ?? '—'}`);
    for (const failure of stage.verdict?.failures || []) ui.dim(`    Why it failed: ${failure.message || failure}`);
  }
  const protocol = result.protocol;
  ui.dim(`Project ${protocol?.researchProjectId || projectId} · ${protocol?.trialsAttempted ?? '—'} trials · ${protocol?.embargoBars ?? opts.embargo}-bar embargo`);
  if (protocol?.deflatedSharpeProbability != null) ui.dim(`Trial-adjusted Sharpe confidence ${(Number(protocol.deflatedSharpeProbability) * 100).toFixed(1)}%`);
  if (protocol?.monteCarloP5Return != null) ui.dim(`Monte Carlo p5 return ${Number(protocol.monteCarloP5Return).toFixed(1)}%`);
  if (protocol?.status === 'passed') { ui.success('Discovery, rolling validation, and the one-time final lockbox passed.'); return 0; }
  ui.warn('The protocol did not pass. Any later stage shown as sealed was not inspected.');
  return 3;
}
