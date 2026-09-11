import assert from 'node:assert/strict';
import { it } from 'node:test';
import { expandGrid } from '../src/util/optimizerGrid.js';

it('expands a deterministic numeric parameter grid', () => {
  assert.deepEqual(expandGrid({ fast: { min: 5, max: 10, step: 5 }, slow: { min: 20, max: 30, step: 10 } }, 10), [
    { fast: 5, slow: 20 }, { fast: 5, slow: 30 },
    { fast: 10, slow: 20 }, { fast: 10, slow: 30 },
  ]);
});

it('refuses grids above the configured cap', () => {
  assert.throws(() => expandGrid({ p: { min: 1, max: 100, step: 1 } }, 50), /exceeds 50/);
});
