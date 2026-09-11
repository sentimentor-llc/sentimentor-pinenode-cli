import * as fs from 'node:fs';
import { deleteStrategy, listStrategies, pullStrategy, updateStrategy } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { ui } from '../util/ui.js';

async function resolveId(token: string, value: string): Promise<string> {
  const rows = (await listStrategies(token)).strategies;
  const hits = rows.filter(row => row.id === value || row.name.toLowerCase() === value.toLowerCase());
  if (hits.length !== 1) throw new Error(hits.length ? `Strategy name is ambiguous; use one of: ${hits.map(h => h.id).join(', ')}` : `Strategy not found: ${value}`);
  return hits[0].id;
}

export async function strategiesCommand(action: string | undefined, value: string | undefined, flags: Record<string, string>, cliVersion: string): Promise<number> {
  const creds = await requireCapability('cloudSave', cliVersion);
  if (!action || action === 'list') {
    const rows = (await listStrategies(creds.token)).strategies;
    if (flags.json === 'true') process.stdout.write(JSON.stringify(rows, null, 2) + '\n');
    else rows.forEach(row => ui.plain(`  ${row.id}  ${row.name}  ${row.status || 'draft'}  runners:${row.runners?.length || 0}`));
    return 0;
  }
  if (!value) { ui.error('Usage: pn strategies <get|rename|describe|archive|delete> <id-or-name> …'); return 1; }
  const id = await resolveId(creds.token, value);
  if (action === 'get') {
    const row = await pullStrategy(creds.token, id);
    if (flags.out) { fs.writeFileSync(flags.out, row.code, 'utf8'); ui.success(`Wrote ${row.name} to ${flags.out}.`); }
    else process.stdout.write(flags.json === 'true' ? JSON.stringify(row, null, 2) + '\n' : row.code);
    return 0;
  }
  if (action === 'rename' && flags.name) await updateStrategy(creds.token, id, { name: flags.name });
  else if (action === 'describe' && flags.description !== undefined) await updateStrategy(creds.token, id, { description: flags.description });
  else if (action === 'archive') await updateStrategy(creds.token, id, { status: 'archived' });
  else if (action === 'delete') await deleteStrategy(creds.token, id);
  else { ui.error('Usage: rename --name <name> | describe --description <text> | archive | delete'); return 1; }
  ui.success(`${action} completed for ${id}.`);
  return 0;
}
