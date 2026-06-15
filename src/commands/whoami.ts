// sentimentor pine whoami — show the cached user / plan / capabilities
// without round-tripping the server. Useful for `pine whoami | grep
// pro` patterns in shell scripts.
//
// Pass --refresh to force a verify call so the output reflects very
// recent billing changes.

import { fingerprint, verifySession } from '../auth/apiClient.js';
import { readCredentials, writeCredentials } from '../auth/credentialsStore.js';
import { ui } from '../util/ui.js';

export async function whoamiCommand(cliVersion: string, opts: { refresh?: boolean }): Promise<number> {
  let creds = await readCredentials();
  if (!creds) {
    ui.error('Not logged in. Run `sentimentor pine login`.');
    return 1;
  }

  if (opts.refresh) {
    try {
      const v = await verifySession(creds.token, fingerprint(cliVersion));
      creds = {
        ...creds,
        capabilities: v.capabilities,
        subscription: v.subscription,
        refreshAfter: v.refreshAfter,
        refreshedAt: Date.now(),
      };
      await writeCredentials(creds);
    } catch (e: any) {
      ui.warn(`Could not refresh: ${e?.message ?? e}`);
      ui.warn('Showing cached info.');
    }
  }

  ui.plain('');
  ui.plain(`  User       ${ui.c.bold(creds.user.email)}${creds.user.displayName ? `  (${creds.user.displayName})` : ''}`);
  ui.plain(`  Plan       ${ui.c.bold(creds.subscription.tier.toUpperCase())}${creds.subscription.expiresAt ? `  (renews ${formatDate(creds.subscription.expiresAt)})` : ''}`);
  ui.plain(`  Last sync  ${formatDate(creds.refreshedAt)}`);
  ui.plain('');
  ui.plain(`  Capabilities`);
  for (const [k, v] of Object.entries(creds.capabilities)) {
    ui.plain(`    ${v ? ui.c.green('✓') : ui.c.gray('·')} ${k}`);
  }
  ui.plain('');
  return 0;
}

function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + 'Z';
}
