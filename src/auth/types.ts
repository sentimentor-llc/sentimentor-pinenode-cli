// Wire shapes for the /api/cli/* endpoints.
//
// These are the single source of truth for what the CLI sends and
// receives. The Sentimentor auth service implements the inverse —
// keep both sides in sync.

export type SubscriptionTier = 'free' | 'pro' | 'elite' | 'trader';

/** All capabilities the CLI knows how to gate on. The server returns
 *  the boolean map for the user's current plan; the CLI uses
 *  `requireCapability(name)` to assert one is allowed before running
 *  a gated command. */
export interface Capabilities {
  runLocalBacktest:     boolean;  // Always true today — no API for local-only runs
  fetchHistoricalData:  boolean;  // Pro+: hits Sentimentor's market-data feed
  sentimentorData:      boolean;  // Pro+: dark-pool / options-flow / sentiment
  optimizer:            boolean;  // Elite/Trader: local parameter-grid optimization
  cloudSave:            boolean;  // Elite+: push/pull strategies to/from the cloud library
  paperDeploy:          boolean;  // Elite+: Alpaca Paper runner activation
  liveDeploy:           boolean;  // Reserved for Trader; planned December 2026
}

export interface UserContext {
  id: string;
  email: string;
  displayName?: string;
}

export interface Subscription {
  tier: SubscriptionTier;
  expiresAt: number | null;        // null = no expiry (free)
}

/** What the CLI stores on disk after a successful login. */
export interface Credentials {
  /** The PAT itself — never echoed back to the user after this file
   *  is written, since the server only stores a hash. */
  token: string;
  user: UserContext;
  subscription: Subscription;
  capabilities: Capabilities;
  /** Server-suggested wall-clock time (ms) when the CLI should call
   *  /verify again. Treated as advisory: a sooner expiry on the
   *  subscription itself short-circuits it. */
  refreshAfter: number;
  /** When the CLI last successfully refreshed these creds. Used to
   *  format the "logged in for N days" line in `whoami`. */
  refreshedAt: number;
}

/** Fingerprint sent with the exchange/verify calls so the user's
 *  "connected devices" page can show context per token. None of
 *  these are used as auth — they're for display + auditing only. */
export interface CliFingerprint {
  cliVersion: string;
  hostname: string;
  platform: NodeJS.Platform;
}

export interface ExchangeRequest {
  token: string;
  fingerprint: CliFingerprint;
}

export interface ExchangeResponse {
  user: UserContext;
  subscription: Subscription;
  capabilities: Capabilities;
  refreshAfter: number;
}

/** Subset of ExchangeResponse — /verify omits user/subscription
 *  because the CLI already knows those from the last exchange. */
export type VerifyResponse = Pick<ExchangeResponse, 'capabilities' | 'subscription' | 'refreshAfter'>;
