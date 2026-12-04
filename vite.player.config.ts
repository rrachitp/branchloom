import { defineConfig } from 'vite';

// Builds the standalone reader that is embedded in exported HTML files.
// It reuses src/core (runtime + markup), so the exported player and the
// in-app Play mode can never drift apart.
export default defineConfig({
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: 'src/generated',
    emptyOutDir: false,
    minify: true,
    sourcemap: false,
    target: 'es2019',
    lib: {
      entry: 'src/player/main.ts',
      name: 'BranchloomPlayer',
      formats: ['iife'],
      fileName: () => 'player.js',
    },
  },
});
