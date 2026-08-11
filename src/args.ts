// Tiny arg-parser tailored to this CLI's surface. Intentionally not
// commander/yargs — we want a single-file dependency footprint, no
// auto-generated help that drifts from our hand-written README, and
// fine control over how `pn <subcommand>` dispatches.
//
// Grammar:
//   pn <subcommand> [positional…] [--flag] [--key value]
//
// A leading `pine` token is also tolerated for backward compat with
// the 0.1.x invocation style (`sentimentor pine <subcommand>`).
//
// Flags are detected by `--` prefix. A flag with no value following
// it (or followed by another `--flag`) is boolean true. Otherwise
// the next token is its value.

export interface ParsedArgs {
  /** First positional after the (optional) `pine` shim. e.g. "run",
   *  "login", "deploy". */
  subcommand: string | null;
  /** Remaining positionals in order. */
  positionals: string[];
  /** Map of flag name (without the `--`) to string value (or "true"
   *  when the flag was bare). */
  flags: Record<string, string>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  // argv[0] is node, argv[1] is the script. Skip those AND a leading
  // "pine" so users typing `pn pine run` AND `pn run` both work —
  // `pine` is a legacy namespace marker preserved for backward compat
  // with 0.1.x's `sentimentor pine <verb>` invocation style.
  const rest = argv.slice(2);
  if (rest[0] === 'pine') rest.shift();

  // Normalize the front-of-argv --help/-h/--version/-v aliases so they
  // become the subcommand instead of being parsed as bare flags. Without
  // this, `pn --version` produces flags={version:'true'} + subcommand=null,
  // which falls through to printUsage() and prints the full help text
  // instead of just the version string. Only applies to the FIRST token
  // so that `pn login --help` still routes to the login handler (whose
  // caller decides what --help means in that context).
  const FRONT_ALIASES: Record<string, string> = {
    '--help': 'help',
    '-h': 'help',
    '--version': 'version',
    '-v': 'version',
  };
  if (rest[0] && FRONT_ALIASES[rest[0]]) {
    rest[0] = FRONT_ALIASES[rest[0]];
  }

  const positionals: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith('--')) {
      const name = a.slice(2);
      const next = rest[i + 1];
      if (next == null || next.startsWith('--')) {
        flags[name] = 'true';
      } else {
        flags[name] = next;
        i++;
      }
    } else {
      positionals.push(a);
    }
  }
  return {
    subcommand: positionals.shift() ?? null,
    positionals,
    flags,
  };
}

/** Helpers for safe flag access. Defaults are applied at the
 *  consumer's choosing — these helpers just do type coercion. */
export function flagInt(flags: Record<string, string>, name: string, fallback: number): number {
  const v = flags[name];
  if (v == null) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
export function flagFloat(flags: Record<string, string>, name: string, fallback: number): number {
  return flagInt(flags, name, fallback);
}
export function flagBool(flags: Record<string, string>, name: string): boolean {
  return flags[name] === 'true';
}
export function flagStr(flags: Record<string, string>, name: string, fallback?: string): string | undefined {
  return flags[name] ?? fallback;
}
