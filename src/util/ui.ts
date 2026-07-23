// Small terminal-output helpers used across every command.
//
// Three concerns:
//   • Colored output via `kleur` — kept thin so tests don't need a
//     tty. Falls back to plain text when NO_COLOR=1 is set.
//   • Interactive prompts via `prompts` — wrapped so we can swap the
//     impl later (e.g. for non-interactive CI usage with --token).
//   • Status banners (✓ / ✗ / ▸) that look the same everywhere.
//
// Stream policy (Unix convention — matches curl / git / docker):
//   • stdout is the DATA path. Only `plain()` writes there, and
//     commands like `pn run fetch` (JSON dump) or `pn run backtest
//     --json` write structured payloads there via `process.stdout`.
//   • stderr is the STATUS path. Progress spinners, informational
//     banners, warnings, and errors go here so a downstream pipe
//     (`pn run fetch … | jq`) only sees the data. Also true for the
//     "success" banner — it's a status message, not a value.

import kleur from 'kleur';
import prompts from 'prompts';

const NO_COLOR = process.env.NO_COLOR === '1' || process.env.NO_COLOR === 'true';
const stylize = NO_COLOR
  ? new Proxy({} as typeof kleur, { get: () => (s: string) => s })
  : kleur;

export const ui = {
  c: stylize,

  success(msg: string): void {
    process.stderr.write(`${stylize.green('✓')} ${msg}\n`);
  },
  error(msg: string): void {
    process.stderr.write(`${stylize.red('✗')} ${msg}\n`);
  },
  info(msg: string): void {
    process.stderr.write(`${stylize.blue('▸')} ${msg}\n`);
  },
  warn(msg: string): void {
    process.stderr.write(`${stylize.yellow('!')} ${msg}\n`);
  },
  plain(msg: string): void {
    process.stdout.write(`${msg}\n`);
  },
  dim(msg: string): void {
    process.stderr.write(`${stylize.gray(msg)}\n`);
  },

  /** Prompt the user for free-text input (password-masked when
   *  `mask=true`). Returns the value or `null` when the user
   *  Ctrl-C'd. */
  async ask(message: string, opts?: { mask?: boolean; initial?: string }): Promise<string | null> {
    const r = await prompts({
      type: opts?.mask ? 'password' : 'text',
      name: 'v',
      message,
      initial: opts?.initial,
    }, { onCancel: () => false });
    return typeof r.v === 'string' ? r.v : null;
  },

  /** Yes/no prompt. Defaults to `false` when the user Ctrl-C's. */
  async confirm(message: string, opts?: { initial?: boolean }): Promise<boolean> {
    const r = await prompts({
      type: 'confirm',
      name: 'v',
      message,
      initial: opts?.initial ?? false,
    }, { onCancel: () => false });
    return r.v === true;
  },
};
