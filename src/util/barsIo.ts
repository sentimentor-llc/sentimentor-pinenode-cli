// Bar file I/O — JSON and CSV readers/writers shared by `pine run`,
// `pine fetch`, and the optimizer/deploy commands that round-trip
// bars to disk.

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Bar } from '@engine/core/BarSeries';

export function loadBars(barsPath: string): Bar[] {
  const ext = path.extname(barsPath).toLowerCase();
  const raw = fs.readFileSync(barsPath, 'utf8');
  if (ext === '.json') {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) throw new Error('Bars JSON must be an array');
    return arr.map((b: any) => normalizeBar(b));
  }
  if (ext === '.csv') {
    return parseCsvBars(raw);
  }
  throw new Error(`Unsupported bars extension: ${ext}`);
}

export function saveBars(barsPath: string, bars: Bar[]): void {
  const ext = path.extname(barsPath).toLowerCase();
  if (ext === '.csv') {
    const lines = ['time,open,high,low,close,volume'];
    for (const b of bars) {
      lines.push([b.time, b.open, b.high, b.low, b.close, b.volume].join(','));
    }
    fs.writeFileSync(barsPath, lines.join('\n'), 'utf8');
    return;
  }
  // Default to JSON for any other extension (.json explicit, or no ext).
  fs.writeFileSync(barsPath, JSON.stringify(bars, null, 2), 'utf8');
}

function parseCsvBars(raw: string): Bar[] {
  const lines = raw.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) throw new Error('CSV needs a header + at least one row');
  const header = lines[0].split(',').map(s => s.trim().toLowerCase());
  const idx = (name: string) => header.indexOf(name);
  const iTime = idx('time'), iOpen = idx('open'), iHigh = idx('high');
  const iLow = idx('low'), iClose = idx('close'), iVol = idx('volume');
  if ([iTime, iOpen, iHigh, iLow, iClose, iVol].some(i => i < 0)) {
    throw new Error('CSV header must include time,open,high,low,close,volume');
  }
  return lines.slice(1).map(line => {
    const cells = line.split(',');
    return normalizeBar({
      time: cells[iTime],
      open: cells[iOpen],
      high: cells[iHigh],
      low: cells[iLow],
      close: cells[iClose],
      volume: cells[iVol],
    });
  });
}

export function normalizeBar(raw: any): Bar {
  const t = raw.time;
  const time = typeof t === 'number' ? t
    : /^\d+$/.test(String(t)) ? Number(t)
    : new Date(String(t)).getTime();
  return {
    time,
    open: Number(raw.open),
    high: Number(raw.high),
    low: Number(raw.low),
    close: Number(raw.close),
    volume: Number(raw.volume),
    symbol: String(raw.symbol ?? 'CLI'),
    timeframe: String(raw.timeframe ?? '1d'),
  };
}
