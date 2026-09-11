import * as fs from 'node:fs';
import { MARKET_AGENT_SYSTEM_PROMPT, MARKET_AGENT_TOOLS } from '../../../sentimentor/services/marketChatAgent';
import { getAugurRun, startAugur } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { resolveStrategySource } from '../util/strategyIo.js';
import { ui } from '../util/ui.js';

export async function augurCommand(flags: Record<string, string>, cliVersion: string): Promise<number> {
  const prompt = flags.prompt;
  if (!prompt) { ui.error('Usage: pn augur --prompt "research or refinement request" [--strategy <file-or-cloud>] [--out result.pinenode]'); return 1; }
  const creds = await requireCapability('sentimentorData', cliVersion);
  let content = prompt;
  if (flags.strategy) {
    const source = await resolveStrategySource(flags.strategy, cliVersion);
    content += `\n\nRefine this exact PineNode artifact. Return inspectable PineNode code and explain every change:\n\n${source.code}`;
  }
  const started = await startAugur(creds.token, { messages: [{ role: 'user', content }], tools: MARKET_AGENT_TOOLS, system: MARKET_AGENT_SYSTEM_PROMPT, model: flags.model === 'gpt' ? 'gpt' : 'claude', ticker: flags.ticker, planFirst: flags.plan === 'true', buildMode: false, buildAsWorkflow: false });
  ui.info(`Augur run ${started.runId} started …`);
  let result: any;
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 1500));
    result = await getAugurRun(creds.token, started.runId);
    if (result.status === 'complete' || result.status === 'failed') break;
  }
  if (!result || result.status !== 'complete') { ui.error(result?.error || 'Augur did not complete within five minutes.'); return 2; }
  if (flags.json === 'true') { process.stdout.write(JSON.stringify(result, null, 2) + '\n'); return 0; }
  const response = result.result || result.response || result;
  process.stdout.write(`${response.text || result.text || ''}\n`);
  if (flags.out) {
    const calls = response.toolCalls || result.toolCalls || [];
    const generated = [...calls].reverse().find((call: any) => /generate_pinenode_(strategy|indicator)/.test(call.name || call.toolName || ''));
    const code = generated?.result?.code || generated?.result?.strategy?.code || generated?.output?.code;
    if (!code) { ui.warn('Augur completed but did not return a PineNode artifact; --out was not written.'); return 3; }
    fs.writeFileSync(flags.out, code, 'utf8');
    ui.success(`Wrote Augur artifact to ${flags.out}. Review, analyze, and validate it before use.`);
  }
  return 0;
}
