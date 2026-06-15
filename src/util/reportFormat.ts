// Shared human-readable backtest-report printer. Used by `pine run`
// and `pine optimize`'s per-row breakdown.

export function formatPercent(n: number): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

export function formatMoney(n: number): string {
  return `$${n.toFixed(2)}`;
}

export function printHumanReport(report: any, out: NodeJS.WriteStream = process.stdout): void {
  const startDate = report.startDate ? new Date(report.startDate).toISOString().slice(0, 10) : '—';
  const endDate = report.endDate ? new Date(report.endDate).toISOString().slice(0, 10) : '—';
  const lines = [
    '',
    `  Backtest report`,
    `  ───────────────`,
    `  Period           ${startDate}  →  ${endDate}`,
    `  Initial capital  ${formatMoney(report.initialCapital)}`,
    `  Final equity     ${formatMoney(report.finalEquity)}   (${formatPercent(report.totalReturnPercent)})`,
    ``,
    `  Trades           ${report.totalTrades}   (${report.winningTrades}W / ${report.losingTrades}L)`,
    `  Win rate         ${report.winRate.toFixed(1)}%`,
    `  Profit factor    ${report.profitFactor === Infinity ? '∞' : report.profitFactor.toFixed(2)}`,
    `  Expectancy       ${formatMoney(report.expectancy)} / trade`,
    `  Sharpe           ${report.sharpeRatio.toFixed(2)}`,
    `  Max drawdown     ${formatMoney(report.maxDrawdown)}   (${report.maxDrawdownPercent.toFixed(2)}%)`,
    ``,
    `  Avg win          ${formatMoney(report.averageWin)}`,
    `  Avg loss         ${formatMoney(report.averageLoss)}`,
    `  Largest win      ${formatMoney(report.largestWin)}`,
    `  Largest loss     ${formatMoney(report.largestLoss)}`,
    `  Avg holding      ${report.averageHoldingBars.toFixed(1)} bars`,
    ``,
    `  Total commission ${formatMoney(report.totalCommission)}`,
    `  Total slippage   ${formatMoney(report.totalSlippage)}`,
    '',
  ];
  out.write(lines.join('\n'));
}
