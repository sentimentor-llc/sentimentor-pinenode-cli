// Local credentials file management.
//
// Format on disk: a single JSON object matching the `Credentials`
// interface. File mode 0600 so other system users can't read the
// token. No multi-profile support yet — that's PR 5.

import * as fs from 'node:fs';
import { CREDENTIALS_PATH, ensureConfigDir } from '../util/paths.js';
import type { Credentials } from './types.js';

const FILE_MODE = 0o600;

/** Read the credentials file. Returns null when the file doesn't
 *  exist OR is unreadable (corrupt JSON, wrong permissions, etc.).
 *  Callers should treat null as "user is logged out" and either
 *  prompt the user to run `sentimentor pine login` or proceed with
 *  whatever free-tier path is available. */
export async function readCredentials(): Promise<Credentials | null> {
  try {
    const raw = fs.readFileSync(CREDENTIALS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.token !== 'string') return null;
    return parsed as Credentials;
  } catch {
    return null;
  }
}

/** Atomically write the credentials file. Writes to a sibling temp
 *  file first then renames so a Ctrl-C mid-write can't leave a half-
 *  written credentials.json that a later read would parse as JSON
 *  with a partial token. */
export async function writeCredentials(creds: Credentials): Promise<void> {
  ensureConfigDir();
  const tmp = `${CREDENTIALS_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(creds, null, 2), { encoding: 'utf8', mode: FILE_MODE });
  fs.renameSync(tmp, CREDENTIALS_PATH);
  // rename preserves the source's mode bits on most systems, but
  // double-stamp them just in case the temp file inherited 0644
  // from a parent dir's umask.
  try { fs.chmodSync(CREDENTIALS_PATH, FILE_MODE); } catch { /* best-effort */ }
}

/** Delete the credentials file. No-op when it doesn't exist. */
export async function clearCredentials(): Promise<void> {
  try { fs.unlinkSync(CREDENTIALS_PATH); }
  catch { /* file already gone */ }
}
