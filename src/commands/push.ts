// sentimentor pine push — upload a local strategy file to the user's
// cloud library. Pro feature.

import * as fs from 'node:fs';
import { pushStrategy } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { loadStrategyCode } from '../util/strategyIo.js';
import { ui } from '../util/ui.js';

export interface PushOptions {
  strategyPath: string;
  name?: string;
}

export async function pushCommand(opts: PushOptions, cliVersion: string): Promise<number> {
  const creds = await requireCapability('cloudSave', cliVersion);
  let code: string;
  try {
    code = loadStrategyCode(opts.strategyPath);
  } catch (e: any) {
    ui.error(`Could not read strategy: ${e?.message ?? e}`);
    return 1;
  }
  // Default the name to the filename without extension if the user
  // didn't pass --name explicitly. Matches the convention `pine pull`
  // uses to write files back out.
  const name = opts.name ?? deriveNameFromPath(opts.strategyPath);
  ui.info(`Pushing "${name}" to your cloud library…`);
  try {
    const res = await pushStrategy(creds.token, name, code);
    ui.success(`Saved as id=${res.id}`);
    ui.dim(`Pull elsewhere with: sentimentor pine pull ${res.id}`);
    return 0;
  } catch (e: any) {
    ui.error(`Push failed: ${e?.message ?? e}`);
    return 1;
  }
}

function deriveNameFromPath(p: string): string {
  const base = p.split(/[\\/]/).pop() ?? p;
  return base.replace(/\.(pine|js|ts|pinenode)$/i, '');
}
