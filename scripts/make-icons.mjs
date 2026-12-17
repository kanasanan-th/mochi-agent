/* Builds the app icon files from scripts/icon/mochi.svg:
     build/icon.png   512x512 (window, electron-builder)
     build/icon.ico   16-256 px, every size drawn from the SVG itself instead of scaled down from one picture
   Run: node scripts/make-icons.mjs
   The drawing is done by the Electron that is already installed, so no image library or browser download is needed. */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const electron = createRequire(import.meta.url)('electron');
const res = spawnSync(electron, [path.join(root, 'scripts/icon/render.cjs')], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined }
});
process.exitCode = res.status ?? 1;
