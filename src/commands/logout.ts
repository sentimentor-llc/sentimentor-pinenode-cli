// sentimentor pine logout — revoke the current PAT server-side and
// delete the local credentials file. Safe to call when not logged in.

import { revokeToken } from '../auth/apiClient.js';
import { clearCredentials, readCredentials } from '../auth/credentialsStore.js';
import { ui } from '../util/ui.js';

export async function logoutCommand(): Promise<number> {
  const creds = await readCredentials();
  if (!creds) {
    ui.info('Already logged out.');
    return 0;
  }
  try {
    await revokeToken(creds.token);
  } catch (e: any) {
    // Server-side revocation failed (offline, rate-limited, etc.).
    // Still wipe the local file so the CLI behaves as logged out.
    ui.warn(`Could not revoke the token server-side: ${e?.message ?? e}`);
    ui.warn('Removing the local credentials file anyway. Revoke this CLI from the web app for full safety.');
  }
  await clearCredentials();
  ui.success(`Signed out ${creds.user.email}.`);
  return 0;
}
