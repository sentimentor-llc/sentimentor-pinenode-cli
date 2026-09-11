import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveMarket } from '../src/util/market.js';

describe('resolveMarket', () => {
  it('supports futures routing', () => {
    assert.deepEqual(resolveMarket({ futures: 'true' }), { market: 'futures' });
  });

  it('rejects futures combined with another market', () => {
    const result = resolveMarket({ futures: 'true', crypto: 'true' });
    assert.match(result.error || '', /Only one market flag/);
  });
});
