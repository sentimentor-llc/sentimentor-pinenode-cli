// requireCapability — the single gate that every paid-plan
// command file calls at the start of `execute()`.
//
// Flow:
//   1. Read the on-disk credentials file. If missing → NeedsLoginError.
//   2. Check the cached `capabilities` map. If the requested capability
//      is true AND the cache hasn't expired, return the loaded creds.
//   3. Otherwise call /api/cli/auth/verify to refresh the capability
//      map. Persist the refreshed snapshot back to disk and re-check.
//   4. If the verified capabilities still don't include the requested
//      name, throw UpgradeRequiredError so main() prints a clean
//      "upgrade your plan" message.

import { readCredentials, writeCredentials } from './credentialsStore.js';
import {
  ApiError,
  fingerprint,
  NeedsLoginError,
  UpgradeRequiredError,
  verifySession,
  WEB_BASE,
} from './apiClient.js';
import type { Capabilities, Credentials } from './types.js';

/** Asserts that the user's plan includes `capability`. Returns the
 *  loaded credentials on success — callers use them to attach the
 *  bearer token on subsequent API calls within the same command. */
export async function requireCapability(
  capability: keyof Capabilities,
  cliVersion: string,
): Promise<Credentials> {
  const creds = await readCredentials();
  if (!creds) throw new NeedsLoginError('Run "pn login" to connect this CLI to your Sentimentor account.');

  // Subscription expiry is a hard wall — if the plan lapsed, refresh
  // unconditionally so the user gets a fresh capability map.
  const subExpired = creds.subscription.expiresAt != null && Date.now() > creds.subscription.expiresAt;
  const cacheExpired = Date.now() > creds.refreshAfter;

  if (!cacheExpired && !subExpired && creds.capabilities[capability]) {
    return creds;
  }

  // Refresh — failure here is fatal because we can't know the current
  // tier without round-tripping. Network errors fall through with the
  // original ApiError so main() shows a clear "could not reach
  // Sentimentor" line instead of a generic "upgrade required".
  let verified: Awaited<ReturnType<typeof verifySession>>;
  try {
    verified = await verifySession(creds.token, fingerprint(cliVersion));
  } catch (e) {
    if (e instanceof NeedsLoginError) throw e;
    throw new ApiError(0, 'verify_failed', `Could not refresh session: ${(e as Error).message}`);
  }

  const refreshed: Credentials = {
    ...creds,
    capabilities: verified.capabilities,
    subscription: verified.subscription,
    refreshAfter: verified.refreshAfter,
    refreshedAt: Date.now(),
  };
  await writeCredentials(refreshed);

  if (!refreshed.capabilities[capability]) {
    throw new UpgradeRequiredError(
      capability,
      tierForCapability(capability),
      WEB_BASE,
      refreshed.subscription.tier,
    );
  }
  return refreshed;
}

/** Map a capability back to the lowest tier that grants it. Used to
 *  format the "Required tier: <tier>" line on UpgradeRequiredError. */
function tierForCapability(c: keyof Capabilities): string {
  switch (c) {
    case 'runLocalBacktest':
      return 'free';
    case 'fetchHistoricalData':
    case 'sentimentorData':
      return 'pro';
    case 'optimizer':
    case 'cloudSave':
      return 'elite';
    case 'paperDeploy':
      return 'elite';
    case 'liveDeploy':
      return 'trader';
  }
}
