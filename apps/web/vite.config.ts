import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@aiot/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)) } },
  server: {
    port: 5173,
    // Lets the app be opened through an ngrok tunnel (Vite refuses unknown host names by default).
    allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.ngrok.io'],
    // One address for everything: the browser talks only to this server, which forwards /api to the API.
    proxy: { '/api': { target: 'http://127.0.0.1:3001', xfwd: true } },
  },
});
