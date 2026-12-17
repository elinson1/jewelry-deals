import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const { WEB_PORT = '5180', API_PORT = '8787' } = process.env;

export default defineConfig({
  plugins: [react()],
  cacheDir: `node_modules/.vite-${WEB_PORT}`,
  server: { port: Number(WEB_PORT), strictPort: true,
    cors: false, // other websites must not read the data through this address
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.wrangler/**'] },
    proxy: { '/api': `http://127.0.0.1:${API_PORT}` } },
  build: { target: 'es2022' },
});
