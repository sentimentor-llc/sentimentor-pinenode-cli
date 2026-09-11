// Load + (optionally) transpile a strategy source into the PineNode
// JS the sandbox can execute. Shared by every command that takes a
// strategy identifier (run / optimize / deploy — and push, which
// only accepts local files).
//
// Two resolution modes:
//   • loadStrategyCode(path)             — filesystem only. Used by
//                                           push (you can only push a
//                                           local file).
//   • resolveStrategySource(id, version) — filesystem first, then
//                                           cloud library by name-or-id.
//                                           Used by run / optimize /
//                                           deploy so users can
//                                           `--strategy "SMA Cross"`
//                                           against a saved strategy
//                                           without pulling to disk.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { transpilePineScript } from '@engine/transpiler/PineScriptTranspiler';
import { listStrategies, pullStrategy } from '../auth/apiClient.js';
import { requireCapability } from '../auth/requireCapability.js';
import { ui } from './ui.js';

export function loadStrategyCode(strategyPath: string): string {
  const raw = fs.readFileSync(strategyPath, 'utf8');
  const ext = path.extname(strategyPath).toLowerCase();
  if (ext === '.pine') {
    const { code, warnings, unsupported } = transpilePineScript(raw);
    if (warnings.length) {
      ui.warn('Transpiler warnings:');
      for (const w of warnings) ui.plain(`    ${w}`);
    }
    if (unsupported.length) {
      ui.warn('Transpiler skipped (unsupported):');
      for (const u of unsupported) ui.plain(`    ${u}`);
    }
    return code;
  }
  return raw;
}

/** Conventional default the CLI looks for when `--strategy` is
 *  omitted. Matches `README` / docs verbatim so users can copy any
 *  `pn run <verb>` example from the docs into a fresh project and
 *  have it work without extra flags. */
export const DEFAULT_STRATEGY_PATH = 'strategy.pinenode';

/** Resolve which strategy file a command should read. If the caller
 *  passed `--strategy <file>`, use that verbatim. Otherwise fall back
 *  to `./strategy.pinenode` in the cwd — but ONLY if the default file
 *  actually exists on disk. Returns null when neither the flag nor
 *  the default is available; callers turn that into a friendly
 *  "Usage:" hint pointing at both options.
 *
 *  Kept separate from `loadStrategyCode` so the dispatch layer can
 *  print a specific error (with the fallback path) before touching
 *  the filesystem via `readFileSync`. */
export function resolveStrategyPath(flagValue: string | undefined): string | null {
  if (flagValue) return flagValue;
  try {
    if (fs.statSync(DEFAULT_STRATEGY_PATH).isFile()) return DEFAULT_STRATEGY_PATH;
  } catch { /* file absent — fall through */ }
  return null;
}

/** UUID v4-ish regex for detecting cloud-strategy IDs. Kept loose
 *  (any 32 hex chars with the canonical 8-4-4-4-12 dash pattern)
 *  because the cloud store's id format isn't strictly v4. */
const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cloud-aware strategy resolver used by run / optimize / deploy.
 *
 *  Resolution order:
 *    1. `nameOrPath` empty → try the default `./strategy.pinenode`
 *       file if present, else throw a "no strategy specified" error.
 *    2. `nameOrPath` exists on disk → read + transpile locally,
 *       return `{ code, label: 'file:<path>' }`.
 *    3. Otherwise → auth + list cloud strategies, match by ID (UUID
 *       form, case-insensitive) first, then by name (case-
 *       insensitive exact match). On match, pull the source and
 *       return `{ code, label: 'cloud:<name>' }`.
 *    4. No match anywhere → throw with a hint pointing at both a
 *       missing-file and missing-cloud-strategy possibility.
 *
 *  Multiple cloud strategies sharing the same name (case-insensitive)
 *  ambiguates the pick — we surface an error naming both IDs so the
 *  caller can retry with a specific UUID. */
export async function resolveStrategySource(
  nameOrPath: string | undefined,
  cliVersion: string,
): Promise<{ code: string; label: string; cloudId?: string }> {
  const raw = nameOrPath ?? '';

  // ── Path 1: default file when the flag is empty ───────────────
  if (!raw) {
    if (existsAsFile(DEFAULT_STRATEGY_PATH)) {
      return { code: loadStrategyCode(DEFAULT_STRATEGY_PATH), label: `file:${DEFAULT_STRATEGY_PATH}` };
    }
    throw new Error(`No strategy specified. Pass --strategy <file> or --strategy "<cloud name or id>", or drop a ./${DEFAULT_STRATEGY_PATH} into the current directory.`);
  }

  // ── Path 2: caller provided a value that resolves to a file ──
  if (existsAsFile(raw)) {
    return { code: loadStrategyCode(raw), label: `file:${raw}` };
  }

  // ── Path 3: try cloud library by id, then by name ────────────
  const creds = await requireCapability('cloudSave', cliVersion);
  const list = await listStrategies(creds.token);
  const strategies = list.strategies ?? [];

  // ID hits go first — a UUID-shaped input is unambiguous.
  if (UUID_LIKE.test(raw)) {
    const byId = strategies.find(s => s.id.toLowerCase() === raw.toLowerCase());
    if (byId) {
      const pulled = await pullStrategy(creds.token, byId.id);
      return { code: pulled.code, label: `cloud:${pulled.name}`, cloudId: pulled.id };
    }
  }

  // Name match — case-insensitive exact. Ambiguity here is a hard
  // error rather than a silent pick so the user doesn't accidentally
  // backtest the wrong strategy in a scripted workflow.
  const byName = strategies.filter(s => s.name.toLowerCase() === raw.toLowerCase());
  if (byName.length === 1) {
    const pulled = await pullStrategy(creds.token, byName[0].id);
    return { code: pulled.code, label: `cloud:${pulled.name}`, cloudId: pulled.id };
  }
  if (byName.length > 1) {
    const ids = byName.map(s => s.id).join(', ');
    throw new Error(`Multiple cloud strategies match "${raw}": ${ids}. Retry with --strategy <uuid> to pin the exact one.`);
  }

  // ── Path 4: no match anywhere ────────────────────────────────
  throw new Error(
    `Could not resolve --strategy "${raw}":\n` +
    `  • Not a file on disk (looked at that literal path)\n` +
    `  • Not a cloud strategy id or name (checked ${strategies.length} strategies via \`pn run pull\`)\n` +
    `  Try \`pn run pull\` without an argument to see the exact ids + names available.`,
  );
}

function existsAsFile(p: string): boolean {
  try { return fs.statSync(p).isFile(); }
  catch { return false; }
}
