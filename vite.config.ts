import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The window loads the built files from app://lmzh (electron/main.cjs); nothing from the web.
export default defineConfig({
  root: 'src',
  base: './',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
});
