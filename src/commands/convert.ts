import * as fs from 'node:fs';
import { transpilePineScript } from '@engine/transpiler/PineScriptTranspiler';
import { ui } from '../util/ui.js';

export async function convertStrategyCommand(input: string, output: string | undefined, jsonOutput: boolean): Promise<number> {
  try {
    const result = transpilePineScript(fs.readFileSync(input, 'utf8'));
    if (output) fs.writeFileSync(output, result.code, 'utf8');
    if (jsonOutput) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    else if (!output) process.stdout.write(result.code);
    else ui.success(`Converted ${input} → ${output} (${result.warnings.length} warnings, ${result.unsupported.length} unsupported groups)`);
    return result.unsupported.length ? 2 : 0;
  } catch (error: any) { ui.error(`Strategy conversion failed: ${error?.message ?? error}`); return 1; }
}
