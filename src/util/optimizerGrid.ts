export function expandGrid(grid: Record<string, { min: number; max: number; step: number }>, limit: number): Array<Record<string, number>> {
  let rows: Array<Record<string, number>> = [{}];
  for (const [name, spec] of Object.entries(grid)) {
    const min = Number(spec.min), max = Number(spec.max), step = Number(spec.step);
    if (![min, max, step].every(Number.isFinite) || step <= 0 || max < min) throw new Error(`Invalid grid for ${name}.`);
    const values: number[] = [];
    for (let value = min; value <= max + step / 1e6; value += step) values.push(Number(value.toFixed(10)));
    if (rows.length * values.length > limit) throw new Error(`Grid exceeds ${limit} combinations. Narrow the ranges or increase the step.`);
    rows = rows.flatMap(row => values.map(value => ({ ...row, [name]: value })));
  }
  return rows;
}
