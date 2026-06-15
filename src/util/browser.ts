// Cross-platform browser opener — wraps `open` so the rest of the
// CLI doesn't import an npm dep directly. Falls back to printing the
// URL when launching fails (headless CI, locked-down dev box, etc.).

import open from 'open';
import { ui } from './ui.js';

export async function openInBrowser(url: string): Promise<void> {
  try {
    await open(url);
  } catch {
    ui.warn(`Could not open a browser automatically.`);
    ui.plain(`Open this URL manually:\n  ${url}`);
  }
}
