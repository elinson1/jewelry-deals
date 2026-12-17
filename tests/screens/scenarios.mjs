import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { sampleDeal } from '../sample.ts';
import { addPhotos, DESKTOP, fill, fillExample, fillStone, mockRate, noSidewaysScroll, PHONE, pick, press, setDate, text, until, value } from './helpers.mjs';

const open = async (page, base, size = DESKTOP, reply) => {
  await page.setViewport(size);
  await mockRate(page, reply);
  await page.goto(`${base}/deals/new`);
  await page.waitForSelector('#customerName');
};
const saved = async (page, base) => {
  await until(page, () => /^\/deals\/[0-9a-f-]{36}$/.test(location.pathname));
  return (await fetch(`${base}/api${new URL(page.url()).pathname}`)).json();
};

const put = async (base, change, id = randomUUID()) => {
  const res = await fetch(`${base}/api/deals/${id}`, { method: 'PUT', body: JSON.stringify(sampleDeal(change)) });
  assert.equal(res.status, 200);
  return id;
};
const names = (page) => page.$$eval('a.row .c2', (x) => x.map((e) => e.textContent));
const typeDate = (page, id, date) => page.$eval(`#${id}`, (e, v) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v);
  e.dispatchEvent(new Event('input', { bubbles: true }));
}, date);

export const scenarios = {
  async 'טופס: עסקה מלאה ממחשב'({ page, base, shot }) {
    await open(page, base);
    await until(page, () => document.querySelector('#usdRate').value === '3.379');
    await fillExample(page);
    await press(page, '+ הוספת אבן');
    await fillStone(page, 0, { weight: '1', color: 'F', clarity: 'VS1' });
    await press(page, '+ הוספת אבן');
    await fillStone(page, 1, { quantity: '4', weight: '0.05', color: 'G' });
    assert.equal(await text(page, '.save .in'), 'עלות 6,179 ₪ רווח 3,821 ₪ שמירה');
    await shot('form-desktop');
    await press(page, 'שמירה');
    const deal = await saved(page, base);
    assert.equal(deal.customerName, 'נועה לוי');
    assert.deepEqual([deal.price.amount, deal.stonesCost, deal.usdRate, deal.usdRateDate, deal.goldWeight], [1_000_000, { amount: 100_000, currency: 'USD' }, 33_790, '2026-12-16', 420]);
    assert.deepEqual(deal.stones.map((s) => [s.quantity, s.weightEach, s.color]), [[1, 1000, 'F'], [4, 50, 'G']]);
  },
  async 'טופס: עסקה מלאה מטלפון'({ page, base, shot }) {
    await open(page, base, PHONE);
    await fillExample(page, 'דניאל כהן');
    await press(page, '+ הוספת אבן');
    await fillStone(page, 0, { quantity: '2', weight: '0.5' });
    await noSidewaysScroll(page);
    await shot('form-phone');
    await press(page, 'שמירה');
    assert.equal((await saved(page, base)).stones[0].weightEach, 500);
  },
  async 'טופס: שדות חסרים חוסמים שמירה ולא מוחקים'({ page, base, shot }) {
    await open(page, base);
    await fill(page, 'price', '3,5');
    await press(page, '+ הוספת אבן');
    await press(page, 'שמירה');
    await page.waitForSelector('[aria-invalid=true]');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'customerName');
    const bad = await page.$$eval('[aria-invalid=true]', (x) => x.map((e) => e.id));
    assert.deepEqual(bad, ['customerName', 'price', 'jewelryTypeId', 'goldWeight', 'goldKarat', 'goldColor', 'stones-0-weightEach', 'stones-0-origin', 'stones-0-shapeId', 'goldCost']);
    assert.equal(await value(page, 'price'), '3,5');
    await shot('form-errors');
    await fill(page, 'customerName', 'א');
    assert.equal(await page.$('#customerName-err'), null);
  },
  async 'טופס: השער מתעדכן לפי תאריך ולא מחליף הקלדה ידנית'({ page, base }) {
    await open(page, base, DESKTOP, (date) => (date === '2026-12-12' ? { rate: 33_260, date: '2026-12-11' } : { rate: 33_790, date: '2026-12-16' }));
    await setDate(page, '2026-12-12');
    await until(page, () => document.querySelector('#usdRate').value === '3.326' && document.body.innerText.includes('בנק ישראל, 11.12.2026'));
    await fill(page, 'usdRate', '3.5');
    await setDate(page, '2026-12-16');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await value(page, 'usdRate'), '3.5');
    await press(page, 'החלפה בשער של בנק ישראל');
    await until(page, () => document.querySelector('#usdRate').value === '3.379');
  },
  async 'טופס: כשבנק ישראל לא זמין שומרים עם שער ידני'({ page, base }) {
    await open(page, base, DESKTOP, () => null);
    await until(page, () => document.body.innerText.includes('לא התקבל שער מבנק ישראל'));
    await fillExample(page);
    assert.match(await text(page, '.save .in'), /עלות - רווח -/);
    await fill(page, 'usdRate', '3.4');
    await press(page, 'שמירה');
    const deal = await saved(page, base);
    assert.deepEqual([deal.usdRate, deal.usdRateSource, deal.usdRateDate], [34_000, 'manual', null]);
  },
  async 'טופס: אבן אחרת, סכום כולל ועלויות נוספות'({ page, base }) {
    await open(page, base);
    await fillExample(page);
    await press(page, '+ הוספת אבן');
    await fillStone(page, 0, { weight: '1', color: 'F', clarity: 'VS1' });
    await pick(page, 'stones-0-stoneTypeId', 'ספיר');
    assert.deepEqual([await value(page, 'stones-0-color'), await value(page, 'stones-0-clarity')], ['', '']);
    await fill(page, 'stones-0-color', 'כחול עמוק');
    await fill(page, 'extraCost', '50');
    await press(page, 'שמירה');
    await page.waitForSelector('#extraCostDetails-err');
    await press(page, 'סכום כולל בלבד');
    await fill(page, 'totalCost', '6000');
    assert.match(await text(page, '.save .in'), /רווח 4,000 ₪/);
    await press(page, 'שמירה');
    const deal = await saved(page, base);
    assert.deepEqual([deal.totalCost.amount, deal.goldCost, deal.extraCost, deal.stones[0].color], [600_000, null, null, 'כחול עמוק']);
  },
  async 'טופס: תקלת רשת לא מוחקת, וניסיון חוזר לא מכפיל'({ page, base }) {
    const before = (await (await fetch(`${base}/api/deals`)).json()).length;
    await open(page, base);
    await fillExample(page, 'בדיקת רשת');
    await until(page, () => document.querySelector('#usdRate').value);
    await page.setOfflineMode(true);
    await press(page, 'שמירה');
    await until(page, () => document.body.innerText.includes('העסקה לא נשמרה. אין חיבור לשרת'));
    assert.equal(await value(page, 'customerName'), 'בדיקת רשת');
    await page.setOfflineMode(false);
    await press(page, 'שמירה');
    await saved(page, base);
    assert.equal((await (await fetch(`${base}/api/deals`)).json()).length, before + 1);
  },

  async 'תמונות: שלוש תמונות נשמרות, מוקטנות ומוצגות'({ page, base, shot }) {
    await open(page, base, PHONE);
    await fillExample(page, 'תמונות');
    await addPhotos(page, 3);
    await noSidewaysScroll(page);
    await shot('form-photos-phone');
    await press(page, 'שמירה');
    const deal = await saved(page, base);
    assert.equal(deal.photos.length, 3);
    await until(page, () => [...document.querySelectorAll('.gallery img')].filter((i) => i.naturalWidth > 0).length === 3);
    const sizes = await page.evaluate((ids) => Promise.all(ids.flatMap((id) => ['', '?size=small'].map(async (s) => {
      const b = await createImageBitmap(await (await fetch(`/api/photos/${id}${s}`)).blob());
      return Math.max(b.width, b.height);
    }))), deal.photos);
    assert.ok(sizes.every((v, i) => v <= (i % 2 ? 400 : 2000)), `sizes: ${sizes}`);
    await page.click('.gallery button');
    await until(page, () => document.querySelector('dialog.large img')?.naturalWidth > 0);
    await press(page, 'הבאה', 'dialog');
    assert.match(await text(page, 'dialog .num'), /2 מתוך 3/);
    await noSidewaysScroll(page);
    await shot('photo-large-phone', { fullPage: false });
    await press(page, 'סגירה', 'dialog');
    await shot('deal-photos-phone');
    await press(page, 'חזרה לרשימה');
    await until(page, () => [...document.querySelectorAll('a.row')].find((r) => r.innerText.includes('תמונות'))?.querySelector('img')?.naturalWidth > 0);
  },
  async 'תמונות: תקלה בהעלאה לא מוחקת את העסקה, וניסיון נוסף משלים'({ page, base }) {
    await open(page, base);
    await fillExample(page, 'תקלת תמונות');
    await addPhotos(page, 2);
    page.failPhotos = true;
    await press(page, 'שמירה');
    await until(page, () => document.body.innerText.includes('העסקה נשמרה, אבל 2 תמונות לא עודכנו.'));
    const stored = async () => (await (await fetch(`${base}/api/deals`)).json()).filter((d) => d.customerName === 'תקלת תמונות');
    assert.deepEqual((await stored()).map((d) => d.photos.length), [0]);
    page.failPhotos = false;
    await press(page, 'ניסיון נוסף');
    await saved(page, base);
    assert.deepEqual((await stored()).map((d) => d.photos.length), [2]);

    const [first, second] = (await stored())[0].photos;
    await press(page, 'עריכה');
    await page.waitForSelector('.photos li');
    await page.click('[aria-label="הסרת תמונה 1"]');
    assert.deepEqual((await stored())[0].photos, [first, second], 'nothing is removed before saving');
    await press(page, 'שמירה');
    await saved(page, base);
    assert.deepEqual((await stored())[0].photos, [second]);
  },
  async 'תמונות: קובץ שלא נפתח מקבל הודעה ברורה'({ page, base }) {
    await open(page, base);
    await (await page.$('#photo-files')).uploadFile(fileURLToPath(new URL('../../package.json', import.meta.url)));
    await until(page, () => document.body.innerText.includes('לא הצלחנו לפתוח: package.json'));
    assert.equal(await page.$('.photos'), null);
  },

  async 'טיוטה: סגירת הדף לא מאבדת את מה שהוקלד'({ page, base, shot }) {
    await open(page, base);
    await fillExample(page, 'לקוחת טיוטה');
    await press(page, '+ הוספת אבן');
    await fillStone(page, 0, { weight: '1', color: 'F' });
    await page.goto('about:blank');
    await page.goto(base);
    await press(page, 'עסקה חדשה', '.top');
    await until(page, () => document.body.innerText.includes('הוחזרו הפרטים שהוקלדו ולא נשמרו'));
    assert.deepEqual([await value(page, 'customerName'), await value(page, 'price'), await value(page, 'stones-0-weightEach'), await value(page, 'usdRate')], ['לקוחת טיוטה', '10,000', '1', '3.379']);
    await shot('draft', { fullPage: false });
    await press(page, 'התחלה מחדש');
    await press(page, 'התחלה מחדש', 'dialog');
    await until(page, () => document.querySelector('#customerName').value === '' && document.querySelector('#usdRate').value === '3.379' && !document.querySelector('.note'));
    await page.reload();
    await page.waitForSelector('#customerName');
    assert.equal(await value(page, 'customerName'), '');
    await fillExample(page, 'לקוחת טיוטה');
    await press(page, 'שמירה');
    await saved(page, base);
    await page.goto(`${base}/deals/new`);
    await page.waitForSelector('#customerName');
    assert.equal(await value(page, 'customerName'), '', 'a saved deal leaves no draft');
  },
  async 'טיוטה: יציאה עם תמונות שלא נשמרו מבקשת אישור'({ page, base }) {
    await open(page, base);
    await fill(page, 'customerName', 'עם תמונה');
    await addPhotos(page, 1);
    await press(page, 'חזרה לרשימה');
    await until(page, () => document.querySelector('dialog')?.innerText.includes('נשמר כטיוטה, אבל התמונות לא'));
    await press(page, 'יציאה בלי שמירה', 'dialog');
    await until(page, () => location.pathname === '/');
  },
  async 'תכשיט נוסף מאותה עסקה'({ page, base, shot }) {
    const first = await put(base, { customerName: 'שני תכשיטים', dealDate: '2026-12-10' });
    await page.setViewport(PHONE);
    await mockRate(page);
    await page.goto(`${base}/deals/${first}`);
    await press(page, 'תכשיט נוסף מאותה עסקה');
    await page.waitForSelector('#customerName');
    assert.deepEqual([await value(page, 'customerName'), await value(page, 'dealDate'), await value(page, 'usdRate'), await value(page, 'price')], ['שני תכשיטים', '2026-12-10', '3.379', '']);
    await fillExample(page, 'שני תכשיטים');
    await fill(page, 'goldCost', '');
    await until(page, () => document.body.innerText.includes('לא הוזנה עלות הזהב. הרווח עלול להיראות גבוה מדי.'));
    await fill(page, 'price', '10');
    await until(page, () => document.body.innerText.includes('ולכן יש הפסד'));
    await noSidewaysScroll(page);
    await shot('another-phone');
    await press(page, 'שמירה');
    const second = await saved(page, base);
    assert.ok(second.id !== first && second.isPartOfLargerDeal);
    assert.equal((await (await fetch(`${base}/api/deals/${first}`)).json()).isPartOfLargerDeal, true);
  },

  async 'ניהול: מהוספה ועד מחיקה, במחשב'({ page, base, shot }) {
    await page.setViewport(DESKTOP);
    await mockRate(page);
    await page.goto(base);
    await press(page, 'עסקה חדשה', '.top');
    await fillExample(page, 'לקוחה לניהול');
    await press(page, '+ הוספת אבן');
    await fillStone(page, 0, { quantity: '4', weight: '0.05', color: 'G' });
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('h1')?.textContent === 'טבעת, לקוחה לניהול');
    assert.match(await text(page, '.figures'), /10,000 ₪ עלות 6,179 ₪ רווח 3,821 ₪/);
    assert.match(await text(page, '.stones-table'), /יהלום, טבעי 4 0.05 קראט 0.20 קראט עגול G/);
    await page.click('[aria-label="דולרים"]');
    assert.match(await text(page, '.figures'), /\$2,959.46 עלות \$1,828.65 רווח \$1,130.81/);
    await shot('deal-desktop');

    await press(page, 'עריכה');
    await page.waitForSelector('#customerName');
    assert.deepEqual([await value(page, 'price'), await value(page, 'usdRate'), await value(page, 'stones-0-weightEach')], ['10000', '3.379', '0.05']);
    await fill(page, 'price', '5000');
    assert.match(await text(page, '.save .in'), /הפסד -1,179 ₪/);
    await press(page, 'ביטול');
    await press(page, 'המשך עריכה', 'dialog');
    assert.equal(await value(page, 'price'), '5000');
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('.figures')?.innerText.includes('הפסד'));

    await press(page, 'חזרה לרשימה');
    const row = () => page.$$eval('a.row', (x) => x.map((e) => e.innerText.replace(/\s+/g, ' ')).find((t) => t.includes('לקוחה לניהול')));
    await page.waitForSelector('a.row');
    assert.match(await row(), /-\$348.92/);
    await page.reload();
    await page.waitForSelector('a.row');
    assert.match(await row(), /\$1,479.73/, 'the chosen currency is remembered');
    await page.click('[aria-label="שקלים"]');
    await noSidewaysScroll(page);
    await shot('list-desktop', { fullPage: false });

    await page.$$eval('a.row', (x) => x.find((e) => e.innerText.includes('לקוחה לניהול')).click());
    await press(page, 'מחיקת העסקה');
    assert.match(await text(page, 'dialog'), /טבעת, לקוחה לניהול, \d\d\.\d\d\.\d{4}/);
    await press(page, 'ביטול', 'dialog');
    assert.ok(await page.$('.figures'));
    await press(page, 'מחיקת העסקה');
    await press(page, 'מחיקה', 'dialog');
    await until(page, () => location.pathname === '/');
    assert.equal(await row(), undefined);
    await page.reload();
    await page.waitForSelector('h1');
    await until(page, () => document.body.innerText.includes('עסק'));
    assert.equal(await row(), undefined);
  },
  async 'רשימות: הוספה מתוך הטופס, בלי כפילויות'({ page, base, shot }) {
    await open(page, base);
    await fillExample(page, 'רשימות');
    const add = async (id, name) => {
      await page.select(`[id="${id}"]`, '+');
      await page.waitForSelector('#new-name');
      await fill(page, 'new-name', name);
      await page.keyboard.press('Enter');
      await until(page, () => !document.querySelector('dialog'));
    };
    const chosen = (id) => page.$eval(`[id="${id}"]`, (e) => e.selectedOptions[0].text);
    await page.select('#jewelryTypeId', '+');
    await page.waitForSelector('#new-name');
    await shot('list-add', { fullPage: false });
    await press(page, 'ביטול', 'dialog');
    assert.equal(await chosen('jewelryTypeId'), 'טבעת', 'cancel keeps the previous choice');
    await add('jewelryTypeId', 'Broche');
    assert.equal(await chosen('jewelryTypeId'), 'Broche');
    assert.equal(await value(page, 'customerName'), 'רשימות');
    await add('jewelryTypeId', '  broche ');
    assert.equal(await chosen('jewelryTypeId'), 'Broche');
    await press(page, '+ הוספת אבן');
    await fillStone(page, 0, { weight: '1', color: 'F' });
    await add('stones-0-stoneTypeId', 'טופז');
    assert.deepEqual([await chosen('stones-0-stoneTypeId'), await value(page, 'stones-0-color')], ['טופז', '']);
    await add('stones-0-shapeId', 'טרפז');
    await press(page, 'שמירה');
    await saved(page, base);
    const lists = await (await fetch(`${base}/api/lists`)).json();
    assert.equal(lists.jewelry_type.filter((v) => v.name.toLowerCase() === 'broche').length, 1);
  },
  async 'רשימות: תיקון שם והסתרה בהגדרות'({ page, base, shot }) {
    await page.setViewport(PHONE);
    await mockRate(page);
    await page.goto(base);
    await press(page, 'הגדרות');
    await page.waitForSelector('[aria-label="תיקון השם: Broche"]');
    await page.click('[aria-label="תיקון השם: Broche"]');
    await fill(page, 'new-name', 'טבעת');
    await press(page, 'שמירה', 'dialog');
    await until(page, () => document.querySelector('dialog')?.innerText.includes('השם כבר קיים ברשימה'));
    await fill(page, 'new-name', 'סיכה');
    await press(page, 'שמירה', 'dialog');
    await page.waitForSelector('[aria-label="הסתרה: סיכה"]');
    await page.click('[aria-label="הסתרה: סיכה"]');
    await page.waitForSelector('[aria-label="החזרה: סיכה"]');
    assert.equal(await page.$('[aria-label="הסתרה: יהלום"]'), null);
    await noSidewaysScroll(page);
    await shot('settings-phone');
    await press(page, 'חזרה לרשימה');
    await until(page, () => [...document.querySelectorAll('a.row')].some((r) => /סיכה[^]*רשימות/.test(r.innerText)));
    await page.goto(`${base}/deals/new`);
    await page.waitForSelector('#jewelryTypeId');
    assert.ok(!(await page.$$eval('#jewelryTypeId option', (o) => o.map((x) => x.text))).includes('סיכה'));
  },
  async 'חיפוש: לפי לקוח, סוג ותאריך, לבד ויחד'({ page, base, shot }) {
    await put(base, { customerName: 'חיפוש אחת', jewelryTypeId: 'type-ring', dealDate: '2025-03-01' });
    await put(base, { customerName: 'חיפוש שתיים', jewelryTypeId: 'type-earrings', dealDate: '2025-03-05' });
    await put(base, { customerName: 'חיפוש שלוש', jewelryTypeId: 'type-ring', dealDate: '2025-04-01' });
    await page.setViewport(DESKTOP);
    await mockRate(page);
    await page.goto(base);
    await fill(page, 'f-customer', 'חיפוש');
    assert.deepEqual(await names(page), ['חיפוש שלוש', 'חיפוש שתיים', 'חיפוש אחת']);
    await fill(page, 'f-type', 'טבעת');
    assert.deepEqual(await names(page), ['חיפוש שלוש', 'חיפוש אחת']);
    await typeDate(page, 'f-to', '2025-03-31');
    await until(page, () => document.querySelectorAll('a.row').length === 1);
    assert.match(await text(page, '[role=status]'), /^1 מתוך \d+ עסקאות ניקוי$/);
    await shot('search-desktop', { fullPage: false });
    await page.click('a.row');
    await press(page, 'חזרה לרשימה');
    await page.waitForSelector('a.row');
    assert.deepEqual(await names(page), ['חיפוש אחת'], 'the search is kept when coming back');
    await fill(page, 'f-customer', 'אין כזה');
    await until(page, () => document.body.innerText.includes('לא נמצאו עסקאות'));
    await press(page, 'ניקוי');
    await until(page, () => document.querySelectorAll('a.row').length > 3);
    assert.deepEqual([await value(page, 'f-customer'), await value(page, 'f-type'), await value(page, 'f-to')], ['', '', '']);
  },
  async 'אקסל: מיוצאות רק העסקאות שמוצגות'({ page, base, downloaded }) {
    await put(base, { customerName: 'לאקסל', dealDate: '2024-05-01' });
    await page.setViewport(DESKTOP);
    await mockRate(page);
    await page.goto(base);
    await fill(page, 'f-customer', 'לאקסל');
    await press(page, 'ייצוא לאקסל');
    const file = await downloaded();
    assert.match(file, /עסקאות-\d{4}-\d\d-\d\d\.xlsx$/);
    const xml = strFromU8(unzipSync(readFileSync(file))['xl/worksheets/sheet1.xml']);
    assert.equal(xml.match(/<row /g).length, 2);
    assert.ok(xml.includes('לאקסל') && xml.includes('<v>3821</v>'));
    copyFileSync(file, fileURLToPath(new URL('../../test-results/export.xlsx', import.meta.url)));
  },
  async 'פח מחזור: עסקה שנמחקה חוזרת לרשימה'({ page, base, shot }) {
    const id = await put(base, { customerName: 'לשחזור', dealDate: '2024-06-01' });
    await page.setViewport(PHONE);
    await mockRate(page);
    await page.goto(`${base}/deals/${id}`);
    await press(page, 'מחיקת העסקה');
    await press(page, 'מחיקה', 'dialog');
    await press(page, 'הגדרות');
    const button = '[aria-label="שחזור: טבעת, לשחזור"]';
    await page.waitForSelector(button);
    await noSidewaysScroll(page);
    await shot('trash-phone', { fullPage: false });
    await page.click(button);
    await until(page, () => document.body.innerText.includes('העסקה "טבעת, לשחזור" חזרה לרשימה.'));
    await press(page, 'חזרה לרשימה');
    await until(page, () => [...document.querySelectorAll('a.row')].some((r) => r.innerText.includes('לשחזור')));
  },
  async 'גיבוי: תזכורת, הורדה ושחזור למערכת ריקה'({ page, base, downloaded, shot }) {
    await page.setViewport(DESKTOP);
    await mockRate(page);
    page.lastBackup = '2026-01-01T10:00:00Z';
    await page.goto(base);
    await until(page, () => /עברו \d+ ימים מהגיבוי האחרון/.test(document.body.innerText));
    await shot('reminder-desktop', { fullPage: false });
    await press(page, 'מעבר לגיבוי');
    page.lastBackup = undefined;
    await press(page, 'הורדת גיבוי מלא');
    const file = await downloaded();
    await until(page, () => /הגיבוי האחרון: \d\d\.\d\d\.\d{4}/.test(document.body.innerText) && document.body.innerText.includes('קובץ הגיבוי ירד'));
    await shot('settings-desktop');
    await press(page, 'חזרה לרשימה');
    await page.waitForSelector('a.row');
    assert.ok(!(await text(page, 'main')).includes('מהגיבוי האחרון'));

    const folder = mkdtempSync(join(process.env.DATA_DIR ?? tmpdir(), 'restore-')); // removed with the rest of the test data
    const restore = () => spawnSync(process.execPath, [fileURLToPath(new URL('../../scripts/restore.ts', import.meta.url)), file, folder], { encoding: 'utf8' });
    const first = restore();
    assert.equal(first.status, 0, first.stderr);
    const counts = JSON.parse(first.stdout.match(/Restored: (.*)/)[1]);
    const deals = await (await fetch(`${base}/api/deals`)).json();
    const trash = await (await fetch(`${base}/api/trash`)).json();
    const sum = (key) => [...deals, ...trash].reduce((n, d) => n + d[key].length, 0);
    assert.deepEqual(counts, { deals: deals.length + trash.length, stones: sum('stones'), photos: sum('photos'), missingPhotos: 0 });
    assert.ok(counts.photos > 0);
    assert.notEqual(restore().status, 0, 'a system with deals is never overwritten');
  },
  async 'ניהול: רשימה וכרטיס בטלפון'({ page, base, shot }) {
    await page.setViewport(PHONE);
    await mockRate(page);
    await page.goto(base);
    await page.waitForSelector('a.row');
    await noSidewaysScroll(page);
    await shot('list-phone', { fullPage: false });
    await page.$$eval('a.row', (x) => x.find((e) => e.innerText.includes('דניאל כהן')).click());
    await page.waitForSelector('.stones-table');
    await noSidewaysScroll(page);
    await shot('deal-phone');
    await page.goBack();
    await page.waitForSelector('a.row');
  },
  async 'ניהול: עסקה שלא קיימת וכתובת שגויה'({ page, base }) {
    await page.goto(`${base}/deals/a1b2c3d4-0000-4000-8000-00000000ffff`);
    await until(page, () => document.body.innerText.includes('העסקה לא נמצאה'));
    await page.goto(`${base}/nothing`);
    await press(page, 'חזרה לרשימה');
    await until(page, () => document.querySelector('h1')?.textContent === 'עסקאות');
  },
};
