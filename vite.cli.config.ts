import { defineConfig } from 'vite';

// Bundles the CLI (src/cli/index.ts) into one Node ES module.
export default defineConfig({
  publicDir: false,
  logLevel: 'warn',
  build: {
    ssr: 'src/cli/index.ts',
    outDir: 'dist-cli',
    emptyOutDir: true,
    target: 'node20',
    rollupOptions: { output: { entryFileNames: 'branchloom.mjs' } },
  },
  ssr: { noExternal: true },
});
