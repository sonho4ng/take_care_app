import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  // relative paths so the site works under https://<user>.github.io/<repo>/
  base: './',
  // allow importing ../shared
  server: { fs: { allow: ['..'] } },
  build: {
    rollupOptions: {
      input: {
        host: resolve(__dirname, 'index.html'),
        guest: resolve(__dirname, 'guest.html'),
      },
    },
  },
});
