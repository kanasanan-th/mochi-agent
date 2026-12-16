import { defineConfig } from 'vite';
import path from 'path';

export default defineConfig({
  base: './',
  assetsInclude: ['**/*.glb'],
  root: 'src/renderer',
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'esnext'
  },
  server: {
    port: 5173,
    strictPort: true
  }
});
