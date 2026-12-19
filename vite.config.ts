import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Bind dev and preview servers to loopback only. "host: true" exposed them to the whole LAN.
  server: {
    host: '127.0.0.1',
    port: 5173
  },
  preview: {
    host: '127.0.0.1',
    port: 4173
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 4096
  }
});
