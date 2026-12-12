import { defineConfig } from 'vite';


export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(process.env.BUILD_ID ?? 'local') },
  build: { target: 'es2022', chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
});
