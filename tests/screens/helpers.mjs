import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

export const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
export const DESKTOP = { width: 1240, height: 860 };

/** Answers rate requests without the internet. `reply` gets the date and returns a rate, or null for an outage. */
export async function mockRate(page, reply = () => ({ rate: 33_790, date: '2026-12-16' })) {
  await page.setRequestInterception(true);
  page.on('request', async (r) => {
    const url = new URL(r.url());
    if (page.slow && page.slow.test(`${r.method()} ${url.pathname}`)) await new Promise((done) => setTimeout(done, 1200));
    if (page.loseAnswer && r.method() === 'PUT') { // the server gets the request, the browser never gets the answer
      await fetch(r.url(), { method: 'PUT', body: r.postData() });
      return r.abort();
    }
    if (page.failPhotos && r.method() !== 'GET' && url.pathname.includes('/photos')) return r.abort();
    if (page.lastBackup !== undefined && r.method() === 'GET' && url.pathname === '/api/backup/last') return r.respond({ contentType: 'application/json', body: JSON.stringify({ at: page.lastBackup }) });
    if (url.pathname !== '/api/rate') return r.continue();
    const body = await reply(url.searchParams.get('date'));
    return r.respond(body ? { contentType: 'application/json', body: JSON.stringify(body) } : { status: 502, contentType: 'application/json', body: '{"error":"x"}' });
  });
}
/** Replaces the text of a field, the way a user would. */
export async function fill(page, id, text) {
  const field = await page.waitForSelector(`[id="${id}"]`);
  await field.evaluate((e) => { e.scrollIntoView({ block: 'center' }); e.focus(); e.select?.(); });
  await page.keyboard.press('Backspace');
  if (text) await page.keyboard.type(text);
}
export const pick = async (page, id, label) => {
  const value = await page.$eval(`[id="${id}"]`, (e, t) => [...e.options].find((o) => o.text === t)?.value, label);
  assert.ok(value !== undefined, `"${label}" is missing in ${id}`);
  await page.select(`[id="${id}"]`, value);
};
export async function press(page, text, scope = 'body') {
  const el = await page.waitForFunction((t, s) => [...document.querySelectorAll(`${s} button, ${s} a, ${s} label.chk`)].find((b) => b.textContent.trim() === t && b.offsetParent), {}, text, scope);
  await el.evaluate((e) => { e.scrollIntoView({ block: 'center' }); e.click(); });
}
export const text = (page, selector) => page.$eval(selector, (e) => e.innerText.replace(/\s+/g, ' ').trim());
export const value = (page, id) => page.$eval(`[id="${id}"]`, (e) => e.value);
export const until = (page, fn, ...args) => page.waitForFunction(fn, {}, ...args);
export async function setDate(page, date) {
  await page.$eval('#dealDate', (e, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v);
    e.dispatchEvent(new Event('input', { bubbles: true }));
  }, date);
}
export async function noSidewaysScroll(page) {
  const [scroll, width] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.ok(scroll <= width, `the page is wider than the screen: ${scroll} > ${width}`);
}
const pictures = ['רשימה-מחשב', 'טופס-מחשב-1', 'טופס-טלפון-1'].map((n) => fileURLToPath(new URL(`../../docs/design-sketch/${n}.png`, import.meta.url)));
export async function addPhotos(page, count) {
  const before = (await page.$$('.photos li')).length;
  await (await page.$('#photo-files')).uploadFile(...pictures.slice(0, count));
  await page.waitForFunction((n) => document.querySelectorAll('.photos li').length === n && !document.body.innerText.includes('מכין תמונות'), {}, before + count);
}
/** Fills the example deal from chapter 4 of the spec, without the stones: their cost is entered in each group (fillStone). */
export async function fillExample(page, customer = 'נועה לוי') {
  await fill(page, 'customerName', customer);
  await fill(page, 'price', '10,000');
  await pick(page, 'jewelryTypeId', 'טבעת');
  await fill(page, 'goldWeight', '4.2');
  await pick(page, 'goldKarat', '18');
  await pick(page, 'goldColor', 'צהוב');
  await fill(page, 'goldCost', '2000');
  await fill(page, 'extraCost', '800');
  await fill(page, 'extraCostDetails', 'תעודה ואריזה');
}
/** `cost` is in dollars, of the whole group unless `perCarat`. */
export async function fillStone(page, i, { quantity = '1', weight, origin = 'טבעי', shape = 'עגול', color, clarity, cost, perCarat = false }) {
  await fill(page, `stones-${i}-quantity`, quantity);
  await fill(page, `stones-${i}-weight`, weight);
  await pick(page, `stones-${i}-origin`, origin);
  await pick(page, `stones-${i}-shapeId`, shape);
  if (color) await pick(page, `stones-${i}-color`, color);
  if (clarity) await pick(page, `stones-${i}-clarity`, clarity);
  if (cost) {
    await fill(page, `stones-${i}-cost`, cost);
    await (await page.$(`[id="stones-${i}-cost"] + select`)).select('USD');
    if (perCarat) await page.$eval(`[aria-label="העלות שהוזנה, אבן ${i + 1}"] button:last-child`, (b) => b.click());
  }
}
