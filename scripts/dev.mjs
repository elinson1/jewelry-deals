// Starts the whole system on this computer: database updates, server, and screens.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
if (!existsSync('dist')) mkdirSync('dist'); // the server config points at this folder
const node = process.execPath;
const wrangler = 'node_modules/wrangler/bin/wrangler.js';
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' };

const db = spawnSync(node, [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local'], { stdio: 'inherit', env });
if (db.status !== 0) process.exit(db.status ?? 1);

const children = [
  // LOCAL_DEV exists only here. Without it the server refuses every request.
  spawn(node, [wrangler, 'dev', '--ip', '127.0.0.1', '--port', '8787', '--var', 'LOCAL_DEV:1'], { stdio: ['ignore', 'inherit', 'inherit'], env }),
  spawn(node, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1'], { stdio: ['ignore', 'inherit', 'inherit'], env }),
];
const stop = (code) => { for (const c of children) c.kill(); process.exit(code); };
for (const c of children) c.on('exit', (code) => stop(code ?? 1));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
