import { defineConfig } from 'vite';
import { resolve } from 'path';

// Windows: a terminal opened as "c:\…" gives lower-case drive paths, while Vite looks up the inline <style> of
// guest.html under "C:\…" and fails ("No matching HTML proxy module found"). Always use an upper-case drive letter.
const page = (file: string) => resolve(__dirname, file).replace(/^[a-z]:/, (d) => d.toUpperCase());

export default defineConfig({
  // relative paths so the site works under https://<user>.github.io/<repo>/
  base: './',
  // allow importing ../shared
  server: { fs: { allow: ['..'] } },
  build: {
    rollupOptions: {
      input: {
        host: page('index.html'),
        guest: page('guest.html'),
      },
    },
  },
});
