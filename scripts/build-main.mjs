#!/usr/bin/env node
// Bundles the Electron main process and preload (TypeScript) into dist-electron/ as CommonJS,
// and copies the Playbook templates next to them. Type checking is a separate gate (npm run typecheck).
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist-electron');
fs.rmSync(out, { recursive: true, force: true });

await build({
  entryPoints: {
    main: path.join(root, 'src/main/index.ts'),
    preload: path.join(root, 'src/main/preload/index.ts'),
    /* A separate program: an agent CLI starts it with plain node as the "mochi-web" MCP server. */
    'mochi-web-mcp': path.join(root, 'src/main/services/web/mochi-web-server.ts')
  },
  outdir: out,
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron', 'sql.js', 'playwright'],
  sourcemap: true,
  logLevel: 'info'
});

fs.cpSync(path.join(root, 'src/main/services/playbook/templates'), path.join(out, 'templates'), { recursive: true });
