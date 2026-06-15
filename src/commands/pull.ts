// sentimentor pine pull — download a strategy from the user's cloud
// library to a local file. Free (you only see your own strategies,
// and reading them is the unblocking-low-friction default).
//
// With no id argument we list the available strategies. With an id
// we write the strategy source to disk (default file path is the
// strategy name + ".pinenode").

import * as fs from 'node:fs';
import { listStrategies, pullStrategy } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { ui } from '../util/ui.js';

export interface PullOptions {
  id?: string;
  out?: string;
}

export async function pullCommand(opts: PullOptions, cliVersion: string): Promise<number> {
  // We gate on cloudSave because pulling reaches the same store as
  // push. The capability label is shared — keep them coupled so the
  // tier matrix doesn't get out of hand.
  const creds = await requireCapability('cloudSave', cliVersion);

  if (!opts.id) {
    ui.info('Listing your cloud strategies…');
    try {
      const res = await listStrategies(creds.token);
      if (res.strategies.length === 0) {
        ui.plain('No strategies saved yet. Push one with `sentimentor pine push <file>`.');
        return 0;
      }
      ui.plain('');
      ui.plain('  ID                                    Name                          Updated');
      ui.plain('  ────────────────────────────────────  ────────────────────────────  ──────────');
      for (const s of res.strategies) {
        const updated = new Date(s.updatedAt).toISOString().slice(0, 10);
        ui.plain(`  ${s.id.padEnd(36)}  ${s.name.padEnd(28).slice(0, 28)}  ${updated}`);
      }
      ui.plain('');
      return 0;
    } catch (e: any) {
      ui.error(`List failed: ${e?.message ?? e}`);
      return 1;
    }
  }

  ui.info(`Fetching ${opts.id}…`);
  let strat: Awaited<ReturnType<typeof pullStrategy>>;
  try {
    strat = await pullStrategy(creds.token, opts.id);
  } catch (e: any) {
    ui.error(`Pull failed: ${e?.message ?? e}`);
    return 1;
  }
  const out = opts.out ?? `${sanitize(strat.name)}.pinenode`;
  fs.writeFileSync(out, strat.code, 'utf8');
  ui.success(`Wrote ${out}`);
  return 0;
}

function sanitize(name: string): string {
  return name.replace(/[^a-z0-9._-]/gi, '_').replace(/^_+|_+$/g, '') || 'strategy';
}
