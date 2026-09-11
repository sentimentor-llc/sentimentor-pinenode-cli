// pn whoami — show the cached user / plan / capabilities without
// round-tripping the server. Useful for `pn whoami | grep pro`
// patterns in shell scripts.
//
// Pass --refresh to force a verify call so the output reflects very
// recent billing changes.

import { fingerprint, verifySession } from '../auth/apiClient.js';
import { readCredentials, writeCredentials } from '../auth/credentialsStore.js';
import { printBanner } from '../util/banner.js';
import { ui } from '../util/ui.js';

export async function whoamiCommand(cliVersion: string, opts: { refresh?: boolean }): Promise<number> {
  let creds = await readCredentials();
  if (!creds) {
    // Even on the "not logged in" path, show the banner so the user
    // immediately sees which tool they're being redirected out of.
    printBanner(cliVersion);
    ui.error('Not logged in. Run `pn login`.');
    return 1;
  }

  printBanner(cliVersion);

  // Capability policy added Alpaca Paper to Elite/Trader after older CLI
  // credential snapshots had already been cached. Repair that legacy shape
  // automatically instead of requiring users to discover --refresh.
  const stalePaperEntitlement = ['elite', 'trader'].includes(creds.subscription.tier)
    && creds.capabilities.paperDeploy !== true;

  if (opts.refresh || stalePaperEntitlement) {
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
    const availability = k === 'liveDeploy' && !v ? '  (coming December 2026)' : '';
    ui.plain(`    ${v ? ui.c.green('✓') : ui.c.gray('·')} ${k}${availability}`);
  }
  ui.plain('');
  return 0;
}

function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + 'Z';
}
