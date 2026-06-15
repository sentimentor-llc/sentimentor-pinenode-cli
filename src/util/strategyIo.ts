// Load + (optionally) transpile a strategy file from disk into the
// PineNode JS source the sandbox can execute. Shared by every
// command that takes a strategy path (run / optimize / push /
// deploy).

import * as fs from 'node:fs';
import * as path from 'node:path';
import { transpilePineScript } from '@engine/transpiler/PineScriptTranspiler';
import { ui } from './ui.js';

export function loadStrategyCode(strategyPath: string): string {
  const raw = fs.readFileSync(strategyPath, 'utf8');
  const ext = path.extname(strategyPath).toLowerCase();
  if (ext === '.pine') {
    const { code, warnings, unsupported } = transpilePineScript(raw);
    if (warnings.length) {
      ui.warn('Transpiler warnings:');
      for (const w of warnings) ui.plain(`    ${w}`);
    }
    if (unsupported.length) {
      ui.warn('Transpiler skipped (unsupported):');
      for (const u of unsupported) ui.plain(`    ${u}`);
    }
    return code;
  }
  return raw;
}
