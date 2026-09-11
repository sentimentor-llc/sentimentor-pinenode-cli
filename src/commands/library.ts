import * as fs from 'node:fs';
import { strategyLibrary, getStrategyById } from '@engine/strategyLibrary';
import { ui } from '../util/ui.js';

export async function libraryCommand(action: string | undefined, id: string | undefined, out: string | undefined, jsonOutput: boolean): Promise<number> {
  if (!action || action === 'list') {
    const rows = strategyLibrary.map(({ id, name, description, category, params, boolParams, editorCode }) => ({ id, name, description, category, params, boolParams: boolParams ?? [], runnable: Boolean(editorCode) }));
    if (jsonOutput) process.stdout.write(JSON.stringify(rows, null, 2) + '\n');
    else rows.forEach(row => ui.plain(`  ${row.id.padEnd(20)} ${row.name} · ${row.category}${row.runnable ? '' : ' · pseudocode only'}`));
    return 0;
  }
  if (action !== 'get' || !id) { ui.error('Usage: pn library list | pn library get <id> [--out strategy.pinenode]'); return 1; }
  const entry = getStrategyById(id);
  if (!entry) { ui.error(`Unknown library strategy: ${id}`); return 1; }
  if (jsonOutput) process.stdout.write(JSON.stringify({ ...entry, factory: undefined }, null, 2) + '\n');
  else if (out) { fs.writeFileSync(out, entry.editorCode || entry.code, 'utf8'); ui.success(`Wrote ${entry.name} to ${out}.`); }
  else process.stdout.write(entry.editorCode || entry.code);
  return 0;
}
