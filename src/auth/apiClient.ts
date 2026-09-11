// HTTP client for the /api/cli/* endpoints in sentimentor-api-auth.
//
// All gated commands route through here, so this is the one place
// where token attachment + error normalization lives. The base URL
// is configurable via SENTIMENTOR_API_BASE so dev / staging / prod
// can be swapped without a rebuild — defaults to prod.

import * as os from 'node:os';
import type {
  CliFingerprint,
  ExchangeResponse,
  VerifyResponse,
} from './types.js';

// Auth endpoints (/api/cli/auth/*, /api/cli/data/*, /api/cli/optimize,
// /api/cli/strategies) live in sentimentor-api-auth, deployed at
// auth.sentimentor.ai. Data.sentimentor.ai is the Polygon proxy —
// pointing at it here returns "Route not found" on every /api/cli/*.
const DEFAULT_API_BASE = 'https://auth.sentimentor.ai';
const DEFAULT_WEB_BASE = 'https://www.sentimentor.ai';

export const API_BASE = process.env.SENTIMENTOR_API_BASE || DEFAULT_API_BASE;
export const WEB_BASE = process.env.SENTIMENTOR_WEB_BASE || DEFAULT_WEB_BASE;

/** A failed API call. The CLI's main error printer special-cases
 *  these so the user sees a clean upgrade-required or login-required
 *  message instead of a Node stack trace. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Subclass thrown by the server when the user's tier doesn't include
 *  the requested feature. The CLI surfaces the upgradeUrl in the
 *  error message so the user can click directly to billing. */
export class UpgradeRequiredError extends ApiError {
  constructor(
    public feature: string,
    public requiredTier: string,
    public upgradeUrl: string,
    public currentTier: string,
  ) {
    super(403, 'upgrade_required', `This command needs the "${feature}" capability.`);
  }
}

/** Subclass thrown when there's no credentials file OR the token was
 *  revoked / expired. The CLI prints "run sentimentor pine login"
 *  and exits non-zero. */
export class NeedsLoginError extends ApiError {
  constructor(message = 'You are not logged in.') {
    super(401, 'needs_login', message);
  }
}

export function fingerprint(cliVersion: string): CliFingerprint {
  return {
    cliVersion,
    hostname: os.hostname(),
    platform: process.platform,
  };
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** When supplied, sent as `Authorization: Bearer <token>`. */
  token?: string;
}

async function request<T>(pathname: string, opts: RequestOptions = {}): Promise<T> {
  const url = `${API_BASE}${pathname}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': `sentimentor-pinenode-cli/${process.env.npm_package_version ?? 'dev'}`,
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch (e: any) {
    throw new ApiError(0, 'network_error', `Could not reach Sentimentor (${url}): ${e?.message ?? e}`);
  }

  let payload: any = null;
  try { payload = await res.json(); } catch { /* server returned non-JSON */ }

  if (!res.ok) {
    const code = payload?.code ?? 'unknown_error';
    const message = payload?.message ?? `Request failed with ${res.status}`;
    if (res.status === 403 && code === 'upgrade_required') {
      throw new UpgradeRequiredError(
        payload.feature ?? 'unknown',
        payload.requiredTier ?? 'pro',
        payload.upgradeUrl ?? WEB_BASE,
        payload.currentTier ?? 'free',
      );
    }
    if (res.status === 401) {
      throw new NeedsLoginError(message);
    }
    throw new ApiError(res.status, code, message, payload);
  }
  return payload as T;
}

/** Validate a freshly-pasted PAT and load the user's session
 *  context. Called once by `sentimentor pine login`. */
export async function exchangeToken(token: string, fp: CliFingerprint): Promise<ExchangeResponse> {
  return request<ExchangeResponse>('/api/cli/auth/exchange', {
    method: 'POST',
    body: { token, fingerprint: fp },
  });
}

/** Heartbeat — called when cached capabilities are past their
 *  refreshAfter timestamp, so the CLI doesn't hand-wave a Pro feature
 *  through after the user has downgraded. */
export async function verifySession(token: string, fp: CliFingerprint): Promise<VerifyResponse> {
  return request<VerifyResponse>('/api/cli/auth/verify', {
    method: 'POST',
    token,
    body: { fingerprint: fp },
  });
}

/** Server-side revocation — clears the token on the auth server in
 *  addition to deleting the local credentials file. The local delete
 *  happens in `clearCredentials()`; this is the network half. */
export async function revokeToken(token: string): Promise<void> {
  try {
    await request<void>('/api/cli/auth/revoke', { method: 'POST', token });
  } catch (e) {
    if (e instanceof NeedsLoginError) return; // already revoked — fine
    throw e;
  }
}

// ── Gated commands ──────────────────────────────────────────────────
// These are thin wrappers — every command file imports the call it
// needs and lets `request()` handle auth + error normalization.

export interface FetchBarsParams {
  ticker: string;
  days: number;
  timeframe: string;
  /** Asset class — defaults to 'stocks' server-side when omitted.
   *  Older CLI clients (1.1.x and earlier) don't send this field.
   *  See src/util/market.ts for the resolver + docs. */
  market?: 'stocks' | 'crypto' | 'forex' | 'indices' | 'futures';
}
export interface FetchBarsResponse {
  bars: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>;
  symbol: string;
  timeframe: string;
}
export async function fetchHistoricalBars(token: string, params: FetchBarsParams): Promise<FetchBarsResponse> {
  return request<FetchBarsResponse>('/api/cli/data/historical', {
    method: 'POST',
    token,
    body: params,
  });
}

export interface FetchSentimentorParams { ticker: string; }
export interface FetchSentimentorResponse {
  darkPool: any | null;
  optionsFlow: any | null;
  sentiment: any | null;
  signals: any | null;
}
export async function fetchSentimentor(token: string, params: FetchSentimentorParams): Promise<FetchSentimentorResponse> {
  return request<FetchSentimentorResponse>('/api/cli/data/sentimentor', {
    method: 'POST',
    token,
    body: params,
  });
}

export interface OptimizeJobParams {
  code: string;
  ticker: string;
  timeframe: string;
  days: number;
  capital: number;
  paramGrid?: Record<string, { min: number; max: number; step: number }>;
  /** Same semantics as FetchBarsParams.market — the optimizer service
   *  fetches bars server-side, so it needs to know which asset class to
   *  hit. Older CLI clients omit this and default to 'stocks'. */
  market?: 'stocks' | 'crypto' | 'forex' | 'indices' | 'futures';
}
export interface OptimizeJobResponse {
  jobId: string;
  results: Array<{ params: Record<string, number>; metrics: { totalReturnPercent: number; sharpe: number; maxDrawdownPercent: number; totalTrades: number; winRate: number } }>;
}
export async function runOptimizer(token: string, params: OptimizeJobParams): Promise<OptimizeJobResponse> {
  return request<OptimizeJobResponse>('/api/cli/optimize', {
    method: 'POST',
    token,
    body: params,
  });
}

export interface CloudStrategy { id: string; name: string; code: string; updatedAt: number; description?: string | null; status?: string; timeframe?: string | null; lookbackDays?: number | null; researchProtocol?: any; runners?: any[]; }
export async function pushStrategy(token: string, name: string, code: string): Promise<{ id: string }> {
  return request<{ id: string }>('/api/cli/strategies', {
    method: 'POST',
    token,
    body: { name, code },
  });
}
export async function pullStrategy(token: string, id: string): Promise<CloudStrategy> {
  return request<CloudStrategy>(`/api/cli/strategies/${encodeURIComponent(id)}`, { token });
}
export async function listStrategies(token: string): Promise<{ strategies: CloudStrategy[] }> {
  return request<{ strategies: CloudStrategy[] }>('/api/cli/strategies', { token });
}
export async function updateStrategy(token: string, id: string, fields: { name?: string; description?: string; code?: string; status?: 'draft' | 'archived'; researchProtocol?: any }): Promise<any> {
  return request(`/api/cli/strategies/${encodeURIComponent(id)}`, { method: 'PATCH', token, body: fields });
}
export async function deleteStrategy(token: string, id: string): Promise<void> {
  await request(`/api/cli/strategies/${encodeURIComponent(id)}`, { method: 'DELETE', token });
}

export async function validateStrategy(token: string, body: any): Promise<any> {
  return request('/api/cli/validate', { method: 'POST', token, body });
}
export async function fetchLedger(token: string, query = ''): Promise<any> {
  return request(`/api/cli/ledger${query ? `?${query}` : ''}`, { token });
}
export async function publishVerify(token: string, body: any): Promise<{ id: string; url: string }> {
  return request('/api/cli/verify/publish', { method: 'POST', token, body });
}
export async function startAugur(token: string, body: any): Promise<{ runId: string; status: string }> {
  return request('/api/cli/augur', { method: 'POST', token, body });
}
export async function getAugurRun(token: string, id: string): Promise<any> {
  return request(`/api/cli/augur/runs/${encodeURIComponent(id)}`, { token });
}

export async function listRunners(token: string): Promise<{ runners: any[]; quota: any }> {
  return request('/api/cli/runners', { token });
}
export async function createRunner(token: string, body: any): Promise<{ runners: any[] }> {
  return request('/api/cli/runners', { method: 'POST', token, body });
}
export async function updateRunner(token: string, strategyId: string, runnerId: string, status: 'active' | 'paused'): Promise<any> {
  return request(`/api/cli/runners/${encodeURIComponent(strategyId)}/${encodeURIComponent(runnerId)}`, { method: 'PATCH', token, body: { status } });
}
export async function deleteRunner(token: string, strategyId: string, runnerId: string): Promise<void> {
  await request(`/api/cli/runners/${encodeURIComponent(strategyId)}/${encodeURIComponent(runnerId)}`, { method: 'DELETE', token });
}

export interface DeployRequest {
  strategyId: string;
  ticker: string;
  timeframe: string;
  mode: 'paper';
  maxOrderNotional?: number;
  maxOrdersPerDay?: number;
  dailyLossLimit?: number;
}
export interface DeployResponse {
  deploymentId: string;
  runnerId: string;
  strategyId: string;
  brokerAccountLabel?: string;
  status: 'active';
}
export async function deployStrategy(token: string, params: DeployRequest): Promise<DeployResponse> {
  return request<DeployResponse>('/api/cli/deploy', {
    method: 'POST',
    token,
    body: params,
  });
}

export async function stopDeployment(token: string, deploymentId: string): Promise<void> {
  await request<void>(`/api/cli/deploy/${encodeURIComponent(deploymentId)}/stop`, { method: 'POST', token });
}
