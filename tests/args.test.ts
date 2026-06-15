// Smoke tests for the arg parser. Kept light — the parser is the
// one piece of CLI surface that touches every command path, so
// regressions here are loud.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, flagBool, flagInt, flagStr } from '../src/args.js';

const argv = (s: string) => ['node', 'sentimentor', ...s.split(/\s+/).filter(Boolean)];

describe('parseArgs', () => {
  it('skips the leading `pine` namespace marker', () => {
    const r = parseArgs(argv('pine run foo.pinenode --bars bars.json'));
    assert.equal(r.subcommand, 'run');
    assert.deepEqual(r.positionals, ['foo.pinenode']);
    assert.equal(r.flags.bars, 'bars.json');
  });

  it('handles bare boolean flags', () => {
    const r = parseArgs(argv('pine run foo.pinenode --bars b.json --json'));
    assert.equal(r.flags.json, 'true');
    assert.equal(r.flags.bars, 'b.json');
  });

  it('treats consecutive --flags as boolean (no value-stealing)', () => {
    const r = parseArgs(argv('pine run foo --json --sentimentor'));
    assert.equal(r.flags.json, 'true');
    assert.equal(r.flags.sentimentor, 'true');
  });

  it('routes the `pine login --token` form', () => {
    const r = parseArgs(argv('pine login --token pn_live_ABC'));
    assert.equal(r.subcommand, 'login');
    assert.equal(r.flags.token, 'pn_live_ABC');
  });

  it('parses `deploy stop <id>` as two positionals', () => {
    const r = parseArgs(argv('pine deploy stop dep_123'));
    assert.equal(r.subcommand, 'deploy');
    assert.deepEqual(r.positionals, ['stop', 'dep_123']);
  });

  it('flagInt falls back when missing / NaN', () => {
    const r = parseArgs(argv('pine run foo --capital 25000'));
    assert.equal(flagInt(r.flags, 'capital', 10_000), 25_000);
    assert.equal(flagInt(r.flags, 'days', 365), 365);
  });

  it('flagBool returns true only for the literal "true" marker', () => {
    const r = parseArgs(argv('pine run foo --json'));
    assert.equal(flagBool(r.flags, 'json'), true);
    assert.equal(flagBool(r.flags, 'sentimentor'), false);
  });

  it('flagStr returns undefined when the flag is absent', () => {
    const r = parseArgs(argv('pine run foo'));
    assert.equal(flagStr(r.flags, 'bars'), undefined);
    assert.equal(flagStr(r.flags, 'bars', 'fallback.json'), 'fallback.json');
  });
});
