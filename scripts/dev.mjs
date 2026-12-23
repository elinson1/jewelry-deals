// Starts the whole system on this computer: database updates, server, and screens.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const address = `http://127.0.0.1:${process.env.WEB_PORT ?? 5180}`;
const isUp = (url = address) => fetch(`${url}/api/health`).then((r) => r.ok, () => false);
if (process.argv.includes('--open')) {
  const open = () => spawn('cmd', ['/c', 'start', '', address], { stdio: 'ignore' });
  if (await isUp()) {
    open();
    setTimeout(() => process.exit(0), 500);
    await new Promise(() => {});
  }
  // Asks the server directly, so the screens do not log an error while it is still starting.
  // Checks run one after another: on a slow computer two overlapping checks opened the browser twice.
  const server = `http://127.0.0.1:${process.env.API_PORT ?? 8787}`;
  const waitAndOpen = async () => {
    if (await isUp(server) && await isUp()) open();
    else setTimeout(waitAndOpen, 1000);
  };
  setTimeout(waitAndOpen, 1000);
}
if (!existsSync('dist')) mkdirSync('dist'); // the server config points at this folder
const node = process.execPath;
const wrangler = 'node_modules/wrangler/bin/wrangler.js';
// The screen tests pass their own ports and a temporary data folder.
const { WEB_PORT = '5180', API_PORT = '8787', DATA_DIR = '.wrangler/state' } = process.env;
const env = { ...process.env, WEB_PORT, API_PORT, CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' };
const local = ['--persist-to', DATA_DIR];

const db = spawnSync(node, [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', ...local], { stdio: 'inherit', env });
if (db.status !== 0) process.exit(db.status ?? 1);

const stdio = ['ignore', 'inherit', 'inherit'];
const children = [
  // LOCAL_DEV exists only here. Without it the server refuses every request.
  spawn(node, [wrangler, 'dev', '--ip', '127.0.0.1', '--port', API_PORT, '--inspector-port', '0', '--var', 'LOCAL_DEV:1', ...local], { stdio, env }),
  spawn(node, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', ...(process.env.WEB_PORT ? ['--bypass-lock'] : [])], { stdio, env }),
];
let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' }); // also ends what it started
    else c.kill();
  }
  process.exit(code);
};
for (const c of children) c.on('exit', (code) => stop(code ?? 1));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
