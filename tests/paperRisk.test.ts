import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validatePaperRiskOptions } from '../src/util/paperRisk.js';

describe('validatePaperRiskOptions', () => {
  it('accepts defaults and valid explicit safety limits', () => {
    assert.equal(validatePaperRiskOptions({}), null);
    assert.equal(validatePaperRiskOptions({
      maxOrderNotional: 1_000,
      maxOrdersPerDay: 10,
      dailyLossLimit: 250,
    }), null);
  });

  it('rejects non-finite, out-of-range, and fractional order counts', () => {
    assert.match(validatePaperRiskOptions({ maxOrderNotional: Number.NaN }) || '', /between 1 and 100,000/);
    assert.match(validatePaperRiskOptions({ dailyLossLimit: 0 }) || '', /between 1 and 100,000/);
    assert.match(validatePaperRiskOptions({ maxOrdersPerDay: 10.5 }) || '', /whole number/);
    assert.match(validatePaperRiskOptions({ maxOrdersPerDay: 101 }) || '', /between 1 and 100/);
  });
});
