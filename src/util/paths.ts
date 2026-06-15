// XDG-conformant config / cache paths.
//
// $XDG_CONFIG_HOME defaults to ~/.config on Linux / macOS. Windows
// gets a sane equivalent via APPDATA. We tuck everything under
// `sentimentor/` so users with multiple Sentimentor-published CLIs
// can share a single config directory.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

function configRoot(): string {
  if (process.env.XDG_CONFIG_HOME) return path.join(process.env.XDG_CONFIG_HOME, 'sentimentor');
  if (process.platform === 'win32' && process.env.APPDATA) return path.join(process.env.APPDATA, 'Sentimentor');
  return path.join(os.homedir(), '.config', 'sentimentor');
}

export const SENTIMENTOR_CONFIG_DIR = configRoot();
export const CREDENTIALS_PATH = path.join(SENTIMENTOR_CONFIG_DIR, 'credentials.json');

/** Ensure the config directory exists with mode 0700 so other system
 *  users can't read the credentials file we'll drop into it. Safe to
 *  call repeatedly — no-op if the dir already exists. */
export function ensureConfigDir(): void {
  fs.mkdirSync(SENTIMENTOR_CONFIG_DIR, { recursive: true, mode: 0o700 });
}
