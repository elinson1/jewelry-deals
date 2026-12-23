// Starts the whole system on this computer: database updates, server, and screens.
//   node scripts/dev.mjs           runs in this window (npm run dev, and the screen tests)
//   node scripts/dev.mjs --start   what start.cmd runs: starts the system in the background, opens the browser, and the window closes
//   node scripts/dev.mjs --stop    what stop.cmd runs: shuts the system down
// Messages for the owner are shown in a Windows message box, which shows Hebrew correctly; the console window does not.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
// The screen tests pass their own ports and a temporary data folder.
const { WEB_PORT = '5180', API_PORT = '8787', DATA_DIR = '.wrangler/state' } = process.env;
const address = `http://127.0.0.1:${WEB_PORT}`;
const server = `http://127.0.0.1:${API_PORT}`;
const LOG = 'logs/system.log';
const node = process.execPath;
const wrangler = 'node_modules/wrangler/bin/wrangler.js';
const env = { ...process.env, WEB_PORT, API_PORT, CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' };
const local = ['--persist-to', DATA_DIR];
const mode = ['--start', '--stop', '--serve'].find((m) => process.argv.includes(m));

const isUp = (url = address) => fetch(`${url}/api/health`).then((r) => r.ok, () => false);
// SYSTEM_QUIET=1 prints instead of opening the browser and message boxes, for checking start and stop automatically.
const quiet = process.env.SYSTEM_QUIET === '1';
const openBrowser = () => (quiet ? console.log(`OPEN ${address}`) : spawn('cmd', ['/c', 'start', '', address], { stdio: 'ignore', detached: true }).unref());
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

function tell(text, problem = true) {
  if (quiet || process.platform !== 'win32') return console[problem ? 'error' : 'log'](text);
  // The text goes in an environment variable, so no quotes in it can break the command.
  const show = "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show($env:SYSTEM_MESSAGE, 'מערכת העסקאות', 'OK', $env:SYSTEM_ICON, 'Button1', 'RightAlign, RtlReading')";
  spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', show], { env: { ...process.env, SYSTEM_MESSAGE: text, SYSTEM_ICON: problem ? 'Error' : 'Information' }, windowsHide: true });
}

const isFree = (port) => new Promise((done) => {
  const probe = createServer().once('error', () => done(false)).once('listening', () => probe.close(() => done(true)));
  probe.listen(Number(port), '127.0.0.1');
});

if (mode === '--stop') {
  const stopped = await fetch(`${address}/system/stop`, { method: 'POST', headers: { 'X-System': 'stop' } }).then((r) => r.ok, () => false);
  tell(stopped ? 'המערכת כובתה.' : 'המערכת לא פועלת כרגע, ואין מה לכבות.', false);
  process.exit(0);
}

if (mode === '--start') {
  if (await isUp()) { // already running: only the browser is needed
    openBrowser();
    process.exit(0);
  }
  const taken = [];
  for (const port of [WEB_PORT, API_PORT]) if (!(await isFree(port))) taken.push(port);
  if (taken.length) {
    tell(`המערכת לא הופעלה, כי תוכנה אחרת במחשב משתמשת ב${taken.length > 1 ? 'כתובות' : 'כתובת'} שהיא צריכה (${taken.join(', ')}).\n\nאפשר להפעיל מחדש את המחשב ולנסות שוב.`);
    process.exit(1);
  }
}

if (mode !== '--serve') {
  if (!existsSync('dist')) mkdirSync('dist'); // the server config points at this folder
  const db = spawnSync(node, [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', ...local], { stdio: 'inherit', env });
  if (db.status !== 0) {
    if (mode === '--start') tell('המערכת לא הופעלה: עדכון מסד הנתונים נכשל. הנתונים לא נמחקו.\n\nאפשר לצלם את החלון השחור ולשלוח למי שמתחזק את המערכת.');
    process.exit(db.status ?? 1);
  }
}

if (mode === '--start') {
  // The system runs on in the background, with no window. What it writes goes to the log file.
  mkdirSync('logs', { recursive: true });
  const log = openSync(LOG, 'w');
  const child = spawn(node, ['scripts/dev.mjs', '--serve'], { detached: true, windowsHide: true, stdio: ['ignore', log, log], env: process.env });
  let ended = false;
  child.on('exit', () => { ended = true; });
  child.unref();
  console.log('Starting... This window closes when the system is ready.');
  // One check at a time: on a slow computer, overlapping checks opened the browser twice.
  for (let second = 0; second < 120 && !ended; second++) {
    await wait(1000);
    if (await isUp(server) && await isUp()) {
      openBrowser();
      process.exit(0);
    }
  }
  tell(`המערכת לא עלתה.\n\nפרטי התקלה נשמרו בקובץ:\n${fileURLToPath(new URL(`../${LOG}`, import.meta.url))}`);
  process.exit(1);
}

const stdio = ['ignore', 'inherit', 'inherit'];
// Only the background system can be shut down from the browser or by stop.cmd. The screens read VITE_ variables too.
const childEnv = mode === '--serve' ? { ...env, VITE_SYSTEM_CONTROL: '1' } : env;
const children = [
  // LOCAL_DEV exists only here. Without it the server refuses every request.
  spawn(node, [wrangler, 'dev', '--ip', '127.0.0.1', '--port', API_PORT, '--inspector-port', '0', '--var', 'LOCAL_DEV:1', ...local], { stdio, env: childEnv, windowsHide: true }),
  spawn(node, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', ...(process.env.WEB_PORT ? ['--bypass-lock'] : [])], { stdio, env: childEnv, windowsHide: true }),
];
let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); // also ends what it started
    else c.kill();
  }
  process.exit(code);
};
for (const c of children) c.on('exit', (code) => stop(code ?? 1));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
