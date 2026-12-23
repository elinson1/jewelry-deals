// Runs the screens in a real browser (installed Edge or Chrome), on a separate copy with temporary data.
// Arguments: parts of scenario names, to run only those. TEST_PORT lets several runs work side by side.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { scenarios } from './scenarios.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const data = mkdtempSync(join(tmpdir(), 'jewelry-test-'));
process.env.DATA_DIR = data;
const shots = join(root, 'test-results');
mkdirSync(shots, { recursive: true });
const port = Number(process.env.TEST_PORT ?? 5190);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['scripts/dev.mjs'], { cwd: root, env: { ...process.env, WEB_PORT: String(port), API_PORT: String(port + 3600), DATA_DIR: data }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', (d) => { log += d; });
server.stderr.on('data', (d) => { log += d; });
let browser, failed = 0;
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 60 || server.exitCode !== null) throw new Error(`The server did not start\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  const executablePath = [process.env.BROWSER_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => p && existsSync(p));
  browser = await puppeteer.launch({ executablePath, headless: true });
  const only = process.argv.slice(2);
  for (const [name, run] of Object.entries(scenarios).filter(([n]) => !only.length || only.some((o) => n.includes(o)))) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.setDefaultTimeout(15000);
    const downloads = mkdtempSync(join(tmpdir(), 'jewelry-downloads-'));
    await (await page.createCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId: context.id, downloadPath: downloads });
    /** Waits for the file that the page downloads and returns its path. */
    const downloaded = async () => {
      for (let i = 0; i < 80; i++) {
        const [file] = readdirSync(downloads).filter((f) => !/\.(crdownload|tmp)$/.test(f));
        if (file) return join(downloads, file);
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error('nothing was downloaded');
    };
    try {
      await run({ page, base, downloaded, shot: (n, o) => page.screenshot({ path: join(shots, `${n}.png`), fullPage: true, ...o }) });
      if (problems.length) throw new Error(problems.join('\n'));
      console.log(`✔ ${name}`);
    } catch (e) {
      failed++;
      console.log(`✘ ${name}\n  ${e.stack}`);
      await page.screenshot({ path: join(shots, `failed-${port}-${failed}.png`) }).catch(() => {});
    }
    await context.close();
    rmSync(downloads, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
} catch (e) {
  failed++;
  console.error(e);
} finally {
  await browser?.close();
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
  else server.kill();
  await new Promise((r) => setTimeout(r, 500));
  rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(failed ? `${failed} failed` : 'All screen tests passed');
process.exit(failed ? 1 : 0);
