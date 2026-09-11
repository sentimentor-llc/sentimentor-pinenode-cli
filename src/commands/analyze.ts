import * as fs from 'node:fs';
import * as path from 'node:path';
import { lintPine, lintPineNode } from '@engine/safety';
import { loadStrategyCode, resolveStrategySource } from '../util/strategyIo.js';
import { ui } from '../util/ui.js';

export async function analyzeCommand(strategyPath: string, jsonOutput: boolean, cliVersion: string): Promise<number> {
  let code: string;
  const isLocal = fs.existsSync(strategyPath);
  try {
    if (isLocal) code = fs.readFileSync(strategyPath, 'utf8');
    else code = (await resolveStrategySource(strategyPath, cliVersion)).code;
  } catch (error: any) {
    ui.error(`Could not resolve strategy: ${error?.message ?? error}`);
    return 1;
  }
  const report = isLocal && path.extname(strategyPath).toLowerCase() === '.pine'
    ? lintPine(code)
    : lintPineNode(isLocal ? loadStrategyCode(strategyPath) : code);
  if (jsonOutput) { process.stdout.write(JSON.stringify(report, null, 2) + '\n'); return report.counts.unsafe ? 2 : 0; }
  ui.plain(`Safety analysis · ${report.language} · ${report.counts.unsafe} unsafe · ${report.counts.risky} risky · ${report.counts.note} notes`);
  if (!report.findings.length) ui.success('No static safety findings.');
  for (const finding of report.findings) {
    const marker = finding.severity === 'unsafe' ? '✕' : finding.severity === 'risky' ? '⚠' : '·';
    ui.plain(`  ${marker} line ${finding.line} [${finding.family}] ${finding.title}`);
    ui.dim(`    ${finding.explanation}`);
    if (finding.fix) ui.dim(`    Fix: ${finding.fix}`);
  }
  return report.counts.unsafe ? 2 : 0;
}
