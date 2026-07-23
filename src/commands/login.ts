// pn login — paste-a-token flow (the v1 PAT model).
//
// Why paste-a-token instead of OAuth device flow:
//   • Half the implementation cost on both sides
//   • Zero local listening port (more secure on shared dev boxes)
//   • Same security ceiling — both flows ultimately store a PAT-like
//     opaque token on disk
//
// We open https://www.sentimentor.ai/account/cli-tokens (where the
// user clicks "Generate token", sees the value once, and copies it),
// then accept the pasted token at the CLI prompt. The token is
// exchanged immediately so the user finds out within seconds whether
// it's valid or not.

import { exchangeToken, fingerprint, WEB_BASE } from '../auth/apiClient.js';
import { writeCredentials } from '../auth/credentialsStore.js';
import { CREDENTIALS_PATH } from '../util/paths.js';
import { openInBrowser } from '../util/browser.js';
import { printBanner } from '../util/banner.js';
import { ui } from '../util/ui.js';

export async function loginCommand(cliVersion: string, presetToken?: string): Promise<number> {
  // Big pixel-block PineNode banner up top so users see what they're
  // logging into. Skipped when a token was pre-supplied because CI
  // callers don't want ANSI escape sequences leaking into their logs.
  if (!presetToken) printBanner(cliVersion);
  // CI / scripted flows can pass --token to skip the prompt + browser.
  let token = presetToken;
  if (!token) {
    ui.info(`Opening ${WEB_BASE}/account/cli-tokens in your browser…`);
    await openInBrowser(`${WEB_BASE}/account/cli-tokens`);
    ui.plain('');
    ui.plain('1. Sign in to Sentimentor in the page that just opened.');
    ui.plain('2. Click "Generate token". You will see the value once — copy it.');
    ui.plain('3. Paste the token below.');
    ui.plain('');
    const pasted = await ui.ask('Token', { mask: true });
    if (!pasted) {
      ui.error('Login cancelled.');
      return 1;
    }
    token = pasted.trim();
  }
  if (!token) {
    ui.error('Empty token. Re-run `pn login` to try again.');
    return 1;
  }

  let session: Awaited<ReturnType<typeof exchangeToken>>;
  try {
    session = await exchangeToken(token, fingerprint(cliVersion));
  } catch (e: any) {
    ui.error(`Could not validate the token: ${e?.message ?? e}`);
    ui.dim('Tip: tokens are single-shot — generate a fresh one if you saw it before but lost the value.');
    return 1;
  }

  await writeCredentials({
    token,
    user: session.user,
    subscription: session.subscription,
    capabilities: session.capabilities,
    refreshAfter: session.refreshAfter,
    refreshedAt: Date.now(),
  });

  ui.success(`Connected as ${session.user.email} — Plan: ${formatTier(session.subscription.tier)}`);
  ui.dim(`Capabilities: ${describeCapabilities(session.capabilities)}`);
  ui.dim(`Saved to ${CREDENTIALS_PATH}`);
  return 0;
}

function formatTier(tier: string): string {
  return tier.charAt(0).toUpperCase() + tier.slice(1);
}

function describeCapabilities(c: Record<string, boolean>): string {
  const labels: Record<string, string> = {
    fetchHistoricalData: 'data fetch',
    sentimentorData:     'sentimentor feed',
    optimizer:           'optimizer',
    cloudSave:           'cloud library',
    paperDeploy:         'paper deploy',
    liveDeploy:          'live deploy',
  };
  const enabled = Object.entries(labels)
    .filter(([key]) => c[key])
    .map(([, label]) => label);
  if (enabled.length === 0) return 'local backtest only';
  return enabled.join(' · ');
}
