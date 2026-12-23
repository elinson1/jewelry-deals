import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const { WEB_PORT = '5180', API_PORT = '8787', VITE_SYSTEM_CONTROL } = process.env;

/** POST /system/stop shuts the system down: the settings button and stop.cmd send it. Only when it runs in the background on
 *  this computer (scripts/dev.mjs --start); in the cloud there is nothing to shut down. Like the server, it accepts only this
 *  computer's own address, so a website cannot reach it under its own name, and only this page: another website cannot send
 *  the X-System header without asking first, and this server never says yes. */
const systemControl = (): Plugin => ({
  name: 'system-control',
  configureServer(server) {
    if (VITE_SYSTEM_CONTROL !== '1') return;
    server.middlewares.use('/system/stop', (req, res) => {
      const host = (req.headers.host ?? '').replace(/:\d+$/, '');
      const from = req.headers['sec-fetch-site'];
      if (req.method !== 'POST' || req.headers['x-system'] !== 'stop' || !['127.0.0.1', 'localhost'].includes(host) || (from && from !== 'same-origin')) {
        res.statusCode = 403;
        return res.end();
      }
      res.setHeader('Content-Type', 'application/json');
      res.end('{"ok":true}');
      // dev.mjs stops the server too when this ends.
      setTimeout(() => process.exit(0), 300);
    });
  },
});

export default defineConfig({
  plugins: [react(), systemControl()],
  cacheDir: `node_modules/.vite-${WEB_PORT}`,
  server: { port: Number(WEB_PORT), strictPort: true,
    cors: false, // other websites must not read the data through this address
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.wrangler/**', '**/logs/**'] },
    proxy: { '/api': `http://127.0.0.1:${API_PORT}` } },
  build: { target: 'es2022' },
});
