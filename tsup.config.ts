import { defineConfig } from 'tsup';

// Bundles the entire CLI into a single-file ESM artifact under dist/.
// The PineNode engine that lives in `../sentimentor/pinenode/` is
// pulled in via the `@engine/*` path mapping (see tsconfig.json) so
// the published npm package is fully self-contained — users don't
// need the rest of the monorepo present after installing.
export default defineConfig({
  entry: ['src/sentimentor.ts'],
  format: ['esm'],
  target: 'node18',
  splitting: false,
  sourcemap: true,
  clean: true,
  minify: false,
  bundle: true,
  // Prepend a shebang so the file is directly executable after
  // npm-install-g links it into the user's PATH as `sentimentor`.
  banner: { js: '#!/usr/bin/env node' },
  // tsup writes the bin entry without an executable bit by default —
  // mark it so npm's symlink doesn't trip on permissions.
  onSuccess: 'chmod +x dist/sentimentor.js',
  outExtension: () => ({ js: '.js' }),
});
