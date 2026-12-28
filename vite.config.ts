import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { rulesName } from './scripts/rules';

// The Vite root is src/ so that the source index.html never collides with the
// built index.html, which is committed at the repo root for GitHub Pages.
export default defineConfig({
  root: 'src',
  base: './',
  publicDir: '../public',
  plugins: [react()],
  define: { __RULES__: JSON.stringify(rulesName()) },
  server: { fs: { allow: ['..'] } },
  build: {
    outDir: '../.site',
    emptyOutDir: true,
  },
});
