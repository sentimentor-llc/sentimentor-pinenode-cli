export interface PaperRiskOptions {
  maxOrderNotional?: number;
  maxOrdersPerDay?: number;
  dailyLossLimit?: number;
}

/** Validate the operational limits accepted by Alpaca Paper activation.
 * Research-time settings are deliberately handled elsewhere because they are
 * frozen by the final-lockbox proof. */
export function validatePaperRiskOptions(opts: PaperRiskOptions): string | null {
  const checks: Array<[string, number | undefined, number]> = [
    ['--max-order-notional', opts.maxOrderNotional, 100_000],
    ['--max-orders-per-day', opts.maxOrdersPerDay, 100],
    ['--daily-loss-limit', opts.dailyLossLimit, 100_000],
  ];
  for (const [flag, value, max] of checks) {
    if (value === undefined) continue;
    if (!Number.isFinite(value) || value < 1 || value > max) {
      return `${flag} must be a number between 1 and ${max.toLocaleString('en-US')}.`;
    }
    if (flag === '--max-orders-per-day' && !Number.isInteger(value)) {
      return `${flag} must be a whole number.`;
    }
  }
  return null;
}
