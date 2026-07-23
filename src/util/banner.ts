// Chunky pixel-block banner shown at the top of `pn login` / `pn whoami`.
//
// Each glyph is a hand-drawn 5-wide × 7-tall bitmap. A "pixel" prints
// as TWO block characters so the letters render square-ish in a
// standard monospace terminal (1-cell wide, ~2-cells tall per char).
//
// Kept as a plain string map instead of pulling in figlet — one file,
// zero deps, exact control over the P I N E N O D E letterforms.

const PIXEL_ON = '██';       // ██
const PIXEL_OFF = '  ';                //  (two spaces)
const ROW_HEIGHT = 7;

/** 5×7 bitmaps for the letters we need. '#' = filled, ' ' = blank.
 *  Add letters here as new banners get commissioned. */
const GLYPHS: Record<string, string[]> = {
  P: [
    '#### ',
    '#   #',
    '#   #',
    '#### ',
    '#    ',
    '#    ',
    '#    ',
  ],
  I: [
    '#####',
    '  #  ',
    '  #  ',
    '  #  ',
    '  #  ',
    '  #  ',
    '#####',
  ],
  N: [
    '#   #',
    '##  #',
    '# # #',
    '# # #',
    '#  ##',
    '#   #',
    '#   #',
  ],
  E: [
    '#####',
    '#    ',
    '#    ',
    '#### ',
    '#    ',
    '#    ',
    '#####',
  ],
  O: [
    ' ### ',
    '#   #',
    '#   #',
    '#   #',
    '#   #',
    '#   #',
    ' ### ',
  ],
  D: [
    '#### ',
    '#   #',
    '#   #',
    '#   #',
    '#   #',
    '#   #',
    '#### ',
  ],
  ' ': [
    '     ',
    '     ',
    '     ',
    '     ',
    '     ',
    '     ',
    '     ',
  ],
};

// ── ANSI SGR — inlined to avoid pulling kleur into a low-level util ─
const CYAN = '\x1b[38;5;51m';
const DIM  = '\x1b[2m';
const RESET = '\x1b[0m';

/** Render a word using the glyph bitmaps above. Unknown letters render
 *  as a blank column so the layout stays consistent. Returns an array
 *  of pre-coloured lines ready to write. */
function renderWord(word: string, color: string = CYAN): string[] {
  const upper = word.toUpperCase();
  const rows: string[] = [];
  for (let r = 0; r < ROW_HEIGHT; r++) {
    const parts: string[] = [];
    for (const ch of upper) {
      const glyph = GLYPHS[ch] ?? GLYPHS[' '];
      let cellRow = '';
      for (const px of glyph[r]) cellRow += px === '#' ? PIXEL_ON : PIXEL_OFF;
      // 2-cell (1-column of the letter grid) gap between glyphs so the
      // characters read as separate letters instead of one long band.
      parts.push(cellRow, PIXEL_OFF);
    }
    rows.push(`${color}${parts.join('')}${RESET}`);
  }
  return rows;
}

/** Render the "PineNode" banner + a version + tagline underneath.
 *  Written as pure functions returning string arrays so callers can
 *  pipe them through `ui.plain()` or buffer them into a report. */
export function pineNodeBanner(version: string): string[] {
  const bannerRows = renderWord('PineNode');
  const glyphWidth = 12; // 5 pixels × 2 chars + 2-char gap = 12 per letter
  const totalWidth = 'PineNode'.length * glyphWidth;
  const tagline = `PineNode CLI v${version}  ·  Sentimentor`;
  // Center the tagline under the banner.
  const pad = Math.max(0, Math.floor((totalWidth - tagline.length) / 2));
  const centered = ' '.repeat(pad) + tagline;
  return [
    '',
    ...bannerRows,
    '',
    `${DIM}${centered}${RESET}`,
    '',
  ];
}

/** Convenience — write the banner directly to a stream. */
export function printBanner(version: string, out: NodeJS.WriteStream = process.stdout): void {
  out.write(pineNodeBanner(version).join('\n') + '\n');
}
