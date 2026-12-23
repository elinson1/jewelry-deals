import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { sampleDeal } from '../sample.ts';
import { addPhotos, DESKTOP, fill, fillExample, fillStone, IPADS, layoutProblems, mockRate, noSidewaysScroll, PHONE, pick, press, setDate, text, until, value } from './helpers.mjs';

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
/** Opens the jewelry type list and sets which types are checked. */
const chooseTypes = async (page, chosen) => {
  if (await page.$eval('#f-type', (b) => b.getAttribute('aria-expanded')) !== 'true') await page.click('#f-type');
  await page.waitForSelector('#f-types');
  await page.$$eval('#f-types label.chk', (labels, want) => labels.forEach((l) => {
    const box = l.querySelector('input');
    if (box.checked !== want.includes(l.querySelector('span').textContent)) box.click();
  }), chosen);
};
const names = (page) => page.$$eval('a.row .c2', (x) => x.map((e) => e.textContent));
const typeDate = (page, id, date) => page.$eval(`#${id}`, (e, v) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v);
  e.dispatchEvent(new Event('input', { bubbles: true }));
}, date);

/** Checks the open screen in every iPad size, without reloading it. */
const onEveryIpad = async (page, shot, name) => {
  const problems = [];
  for (const size of IPADS) {
    await page.setViewport(size);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await noSidewaysScroll(page);
    problems.push(...(await layoutProblems(page)).map((p) => `${name} ${size.width}: ${p}`));
    await shot(`ipad-${name}-${size.width}`);
  }
  await page.setViewport(IPADS[2]);
  assert.deepEqual(problems, []);
};

export const scenarios = {
  async 'טופס: עסקה מלאה ממחשב'({ page, base, shot }) {
    await open(page, base);
    await until(page, () => document.querySelector('#usdRate').value === '3.379');
    await fillExample(page);
    await press(page, '+ הוספת אבן');
    await fillStone(page, 0, { weight: '1', color: 'F', clarity: 'VS1', cost: '800' });
    await press(page, '+ הוספת אבן');
    await fillStone(page, 1, { quantity: '4', weight: '0.05', color: 'G', cost: '1000', perCarat: true }); // $1,000 a carat x 0.2 ct = $200
    assert.equal(await text(page, '.save .in'), 'עלות 6,179 ₪ רווח 3,821 ₪ שיעור רווח 38.2% שמירה');
    assert.equal(await text(page, '.weights'), 'יהלום 1.20 קראט');
    assert.match(await text(page, '.calc'), /3,379 ₪/);
    await shot('form-desktop');
    await press(page, 'שמירה');
    const deal = await saved(page, base);
    assert.equal(deal.customerName, 'נועה לוי');
    assert.deepEqual([deal.price.amount, deal.usdRate, deal.usdRateDate, deal.goldWeight, deal.goldKarat, deal.goldColor], [1_000_000, 33_790, '2026-12-16', 420, 18, 'yellow']);
    assert.deepEqual(deal.stones.map((s) => [s.cost, s.costBasis]), [[{ amount: 80_000, currency: 'USD' }, 'total'], [{ amount: 100_000, currency: 'USD' }, 'per_carat']]);
    assert.deepEqual(deal.stones.map((s) => [s.quantity, s.weight, s.weightFor, s.color]), [[1, 1000, 'each', 'F'], [4, 50, 'each', 'G']]);
  },
  async 'טופס: עסקה מלאה מטלפון'({ page, base, shot }) {
    await open(page, base, PHONE);
    await fillExample(page, 'דניאל כהן');
    await press(page, '+ הוספת אבן');
    await fillStone(page, 0, { quantity: '2', weight: '0.5' });
    await noSidewaysScroll(page);
    await shot('form-phone');
    await press(page, 'שמירה');
    assert.equal((await saved(page, base)).stones[0].weight, 500);
  },
  async 'טופס: שדות חסרים חוסמים שמירה ולא מוחקים'({ page, base, shot }) {
    await open(page, base);
    await fill(page, 'price', '3,5');
    await press(page, '+ הוספת אבן');
    await press(page, 'שמירה');
    await page.waitForSelector('[aria-invalid=true]');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'customerName');
    const bad = await page.$$eval('[aria-invalid=true]', (x) => x.map((e) => e.id));
    // Karat and color have defaults (14, white), so they are never missing.
    assert.deepEqual(bad, ['customerName', 'price', 'jewelryTypeId', 'goldWeight', 'stones-0-weight', 'stones-0-origin', 'stones-0-shapeId', 'goldCost']);
    assert.deepEqual([await value(page, 'goldKarat'), await value(page, 'goldColor')], ['14', 'white']);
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
    await page.select('#extraCost ~ select', 'USD'); // a dollar amount cannot be converted without a rate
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
    await fill(page, 'extraCostDetails', '');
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
  async 'תמונות: בחירת תמונה ראשית, בעסקה חדשה ובעריכה'({ page, base, shot }) {
    await open(page, base);
    await fillExample(page, 'תמונה ראשית');
    await addPhotos(page, 3);
    assert.equal(await page.$('[aria-label="הפיכת תמונה 1 לראשית"]'), null, 'the main photo has no such button');
    await page.click('[aria-label="הפיכת תמונה 3 לראשית"]');
    await until(page, () => document.activeElement?.getAttribute('aria-label') === 'הסרת תמונה 1');
    await shot('form-main-photo');
    await press(page, 'שמירה');
    const deal = await saved(page, base);
    // The third picture is the phone sketch, the only one taller than wide.
    const tall = await page.evaluate(async (id) => {
      const b = await createImageBitmap(await (await fetch(`/api/photos/${id}?size=small`)).blob());
      return b.height > b.width;
    }, deal.photos[0]);
    assert.ok(tall, 'the chosen photo is first');

    await press(page, 'עריכה');
    await page.waitForSelector('.photos li');
    await page.click('[aria-label="הפיכת תמונה 2 לראשית"]');
    await press(page, 'שמירה');
    const [a, b, c] = deal.photos;
    assert.deepEqual((await saved(page, base)).photos, [b, a, c]);
    await press(page, 'חזרה לרשימה');
    await until(page, (id) => [...document.querySelectorAll('a.row')].find((r) => r.innerText.includes('תמונה ראשית'))?.querySelector('img')?.src.includes(id), b);
  },
  async 'אבנים: משקל לאבן או לכל הקבוצה'({ page, base, shot }) {
    await open(page, base, PHONE);
    await fillExample(page, 'משקל קבוצה');
    await press(page, '+ הוספת אבן');
    await fillStone(page, 0, { quantity: '1', weight: '0.1' });
    assert.equal(await page.$('[aria-label="המשקל שהוזן, אבן 1"]'), null, 'one stone has no choice');
    await fill(page, 'stones-0-quantity', '3');
    await until(page, () => document.querySelector('.stone .sh .sub')?.textContent === 'משקל כולל: 0.30 קראט');
    await press(page, 'לכל הקבוצה');
    await until(page, () => document.querySelector('.stone .sh .sub')?.textContent === 'בערך 0.033 קראט לאבן');
    assert.equal(await text(page, 'label[for="stones-0-weight"]'), 'משקל הקבוצה (קראט) *');
    await noSidewaysScroll(page);
    await shot('form-stone-group-phone');
    await press(page, 'שמירה');
    const deal = await saved(page, base);
    assert.deepEqual(deal.stones.map((s) => [s.quantity, s.weight, s.weightFor]), [[3, 100, 'group']]);
    await until(page, () => document.querySelector('.stones-table tbody tr')?.innerText.includes('בערך 0.033 קראט'));
    assert.match(await text(page, '.stones-table tbody tr'), /0\.10 קראט/);

    await press(page, 'עריכה');
    await page.waitForSelector('#stones-0-weight');
    assert.equal(await value(page, 'stones-0-weight'), '0.1');
    await press(page, 'לאבן');
    await press(page, 'שמירה');
    assert.deepEqual((await saved(page, base)).stones.map((s) => [s.weight, s.weightFor]), [[100, 'each']]);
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
    assert.deepEqual([await value(page, 'customerName'), await value(page, 'price'), await value(page, 'stones-0-weight'), await value(page, 'usdRate')], ['לקוחת טיוטה', '10,000', '1', '3.379']);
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
    await fillStone(page, 0, { quantity: '4', weight: '0.05', color: 'G', cost: '1000' });
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('h1')?.textContent === 'טבעת, לקוחה לניהול');
    assert.match(await text(page, '.figures'), /10,000 ₪ עלות 6,179 ₪ רווח 3,821 ₪ שיעור רווח 38.2%/);
    assert.match(await text(page, '.stones-table'), /יהלום, טבעי 4 0.05 קראט 0.20 קראט עגול G/);
    await page.click('[aria-label="דולרים"]');
    assert.match(await text(page, '.figures'), /\$2,959.46 עלות \$1,828.65 רווח \$1,130.81/);
    await shot('deal-desktop');

    await press(page, 'עריכה');
    await page.waitForSelector('#customerName');
    assert.deepEqual([await value(page, 'price'), await value(page, 'usdRate'), await value(page, 'stones-0-weight')], ['10000', '3.379', '0.05']);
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
  async 'חיפוש: לפי טקסט, כמה סוגים ותאריך, לבד ויחד, עם סיכום'({ page, base, shot }) {
    await put(base, { customerName: 'חיפוש אחת', jewelryTypeId: 'type-ring', dealDate: '2025-03-01' });
    await put(base, { customerName: 'חיפוש שתיים', jewelryTypeId: 'type-earrings', dealDate: '2025-03-05', notes: 'אריזת מתנה' });
    await put(base, { customerName: 'חיפוש שלוש', jewelryTypeId: 'type-ring', dealDate: '2025-04-01', description: 'סוליטר חיפוש' });
    await put(base, { customerName: 'חיפוש ארבע', jewelryTypeId: 'type-necklace', dealDate: '2025-03-02' });
    await page.setViewport(DESKTOP);
    await mockRate(page);
    await page.goto(base);
    await fill(page, 'f-text', 'חיפוש');
    assert.deepEqual(await names(page), ['חיפוש שלוש', 'חיפוש שתיים', 'חיפוש ארבע', 'חיפוש אחת']);
    assert.equal(await text(page, '.sums'), 'סה"כ מחיר 40,000 ₪ סה"כ עלות 24,716 ₪ סה"כ רווח 15,284 ₪ (38.2%)');
    await fill(page, 'f-text', 'מתנה');
    assert.deepEqual(await names(page), ['חיפוש שתיים'], 'notes are searched');
    await fill(page, 'f-text', 'סוליטר שלוש');
    assert.deepEqual(await names(page), ['חיפוש שלוש'], 'every word, in name or description');
    await fill(page, 'f-text', 'חיפוש');
    await chooseTypes(page, ['טבעת']);
    assert.equal(await text(page, '#f-type'), 'טבעת');
    assert.deepEqual(await names(page), ['חיפוש שלוש', 'חיפוש אחת']);
    await chooseTypes(page, ['טבעת', 'עגילים']);
    assert.equal(await text(page, '#f-type'), 'טבעת, עגילים');
    assert.deepEqual(await names(page), ['חיפוש שלוש', 'חיפוש שתיים', 'חיפוש אחת']);
    await shot('search-types-open', { fullPage: false });
    await page.keyboard.press('Escape');
    await until(page, () => !document.querySelector('#f-types') && document.activeElement?.id === 'f-type');
    await typeDate(page, 'f-to', '2025-03-31');
    await until(page, () => document.querySelectorAll('a.row').length === 2);
    assert.match(await text(page, '[role=status]'), /^2 מתוך \d+ עסקאות ניקוי$/);
    assert.equal(await text(page, '.sums'), 'סה"כ מחיר 20,000 ₪ סה"כ עלות 12,358 ₪ סה"כ רווח 7,642 ₪ (38.2%)');
    await shot('search-desktop', { fullPage: false });
    await page.click('a.row');
    await press(page, 'חזרה לרשימה');
    await page.waitForSelector('a.row');
    assert.deepEqual(await names(page), ['חיפוש שתיים', 'חיפוש אחת'], 'the search is kept when coming back');
    await page.click('#f-type');
    await page.click('h1'); // a click elsewhere closes the list
    await until(page, () => !document.querySelector('#f-types'));
    await fill(page, 'f-text', 'אין כזה');
    await until(page, () => document.body.innerText.includes('לא נמצאו עסקאות'));
    assert.equal(await page.$('.sums'), null);
    await press(page, 'ניקוי');
    await until(page, () => document.querySelectorAll('a.row').length > 3);
    assert.deepEqual([await value(page, 'f-text'), await text(page, '#f-type'), await value(page, 'f-to')], ['', 'כל הסוגים', '']);
  },
  async 'אקסל: מיוצאות רק העסקאות שמוצגות'({ page, base, downloaded }) {
    await put(base, { customerName: 'לאקסל', dealDate: '2024-05-01' });
    await page.setViewport(DESKTOP);
    await mockRate(page);
    await page.goto(base);
    await fill(page, 'f-text', 'לאקסל');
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
  async 'הגנה: כפתור החזרה של הטלפון שואל לפני שמאבדים שינויים'({ page, base }) {
    const id = await put(base, { customerName: 'חזרה', dealDate: '2024-07-01' });
    await page.setViewport(PHONE);
    await mockRate(page);
    await page.goto(base);
    await page.waitForSelector('a.row');
    await page.$$eval('a.row', (x) => x.find((e) => e.innerText.includes('חזרה')).click());
    await press(page, 'עריכה');
    await fill(page, 'price', '12345');
    const goBack = () => page.evaluate(() => { history.back(); });
    await goBack();
    await until(page, () => document.querySelector('dialog')?.innerText.includes('לצאת בלי לשמור?'));
    assert.match(page.url(), /\/edit$/);
    await press(page, 'המשך עריכה', 'dialog');
    assert.equal(await value(page, 'price'), '12345');
    await goBack();
    await press(page, 'יציאה בלי שמירה', 'dialog');
    await page.waitForSelector('.figures');
    assert.match(page.url(), new RegExp(`${id}$`));
    await press(page, 'עריכה');
    await fill(page, 'price', '20000');
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('.note.done')?.innerText.includes('השינויים נשמרו') && document.querySelector('.figures').innerText.includes('20,000'));
    await goBack(); // one press is enough to reach the list
    await until(page, () => location.pathname === '/');
  },
  async 'הגנה: שני מכשירים באותה עסקה לא דורסים זה את זה'({ page, base }) {
    const id = await put(base, { customerName: 'שני מכשירים', dealDate: '2024-07-02' });
    const read = async () => (await fetch(`${base}/api/deals/${id}`)).json();
    await page.setViewport(DESKTOP);
    await mockRate(page);
    await page.goto(`${base}/deals/${id}/edit`);
    await page.waitForSelector('#customerName');
    // meanwhile on the phone: another price and a photo
    const change = await fetch(`${base}/api/deals/${id}?base=${(await read()).updatedAt}`, { method: 'PUT', body: JSON.stringify(sampleDeal({ customerName: 'שני מכשירים', dealDate: '2024-07-02', price: { amount: 1_200_000, currency: 'ILS' } })) });
    assert.equal(change.status, 200);
    const body = new FormData();
    const photo = randomUUID();
    body.set('id', photo);
    for (const part of ['file', 'thumb']) body.set(part, new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])]));
    assert.equal((await fetch(`${base}/api/deals/${id}/photos`, { method: 'POST', body })).status, 200);

    await fill(page, 'notes', 'מהמחשב');
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('dialog')?.innerText.includes('העסקה השתנתה במקום אחר'));
    assert.equal((await read()).price.amount, 1_200_000);
    await press(page, 'שמירת הגרסה שלי', 'dialog');
    await page.waitForSelector('.figures');
    const after = await read();
    assert.deepEqual([after.notes, after.price.amount, after.photos], ['מהמחשב', 1_000_000, [photo]], 'a photo from the other device is never removed');
  },
  async 'הגנה: טיוטה של עסקה שכבר נשמרה לא דורסת אותה'({ page, base }) {
    await open(page, base);
    await fillExample(page, 'תשובה שאבדה');
    page.loseAnswer = true;
    await press(page, 'שמירה');
    await until(page, () => document.body.innerText.includes('העסקה לא נשמרה'));
    page.loseAnswer = false;
    await press(page, 'חזרה לרשימה');
    await press(page, 'עסקה חדשה', '.top');
    await fill(page, 'customerName', 'לקוח אחר לגמרי');
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('dialog')?.innerText.includes('העסקה כבר נשמרה קודם'));
    assert.match(await text(page, 'dialog'), /טבעת, תשובה שאבדה, .* 10,000 ₪/);
    await press(page, 'שמירה כעסקה חדשה', 'dialog');
    await saved(page, base);
    const all = (await (await fetch(`${base}/api/deals`)).json()).map((d) => d.customerName);
    assert.ok(all.includes('תשובה שאבדה') && all.includes('לקוח אחר לגמרי'));
  },
  async 'הגנה: בזמן שמירה הטופס נעול ואי אפשר לצאת'({ page, base, shot }) {
    await page.setViewport(PHONE);
    await mockRate(page);
    await page.goto(base);
    await press(page, 'עסקה חדשה', '.fab');
    await page.waitForSelector('#customerName');
    await fillExample(page, 'רשת איטית');
    await addPhotos(page, 2);
    page.slow = /^POST .*photos$/;
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('.save .btn').textContent === 'מעלה תמונה 1 מתוך 2');
    await shot('saving-phone', { fullPage: false });
    assert.deepEqual(await page.evaluate(() => [document.querySelector('.wrap').inert, document.querySelector('.top .btn').disabled]), [true, true]);
    await page.evaluate(() => { history.back(); });
    await new Promise((r) => setTimeout(r, 200));
    assert.match(page.url(), /\/deals\/new$/);
    const deal = await saved(page, base);
    assert.deepEqual([deal.customerName, deal.photos.length], ['רשת איטית', 2]);
  },
  async 'הגנה: חלון מחיקה נפתח על ביטול, והפוקוס חוזר'({ page, base }) {
    const id = await put(base, { customerName: 'מקלדת', dealDate: '2024-07-03' });
    await page.setViewport(DESKTOP);
    await mockRate(page);
    await page.goto(`${base}/deals/${id}`);
    await page.waitForSelector('.btn.danger');
    assert.equal(await page.title(), 'טבעת, מקלדת | ניהול עסקאות');
    await page.focus('.btn.danger');
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'ביטול');
    await page.keyboard.press('Enter');
    await until(page, () => !document.querySelector('dialog'));
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'מחיקת העסקה');
    assert.equal((await fetch(`${base}/api/deals/${id}`)).status, 200);
  },
  async 'הגנה: מספרים חלקיים לא מוצגים כרווח, ופסיק במשקל נדחה'({ page, base }) {
    await open(page, base);
    const bar = () => text(page, '.save .in');
    await fill(page, 'price', '10000');
    assert.match(await bar(), /עלות - רווח -/);
    await fill(page, 'goldCost', '2000 ₪');
    assert.match(await bar(), /עלות 2,000 ₪ רווח 8,000 ₪/);
    await fill(page, 'extraCost', '3,5');
    assert.match(await bar(), /עלות - רווח -/);
    await fill(page, 'extraCost', '');
    await fill(page, 'goldWeight', '0,420');
    await press(page, '+ הוספת אבן');
    await fill(page, 'stones-0-weight', '0,305');
    await press(page, 'שמירה');
    await page.waitForSelector('#goldWeight-err');
    assert.ok(await page.$('#stones-0-weight-err'));
    assert.match(await bar(), /יש \d+ שדות שצריך לתקן/);
    await press(page, 'הסרה');
    for (const [id, v] of [['customerName', 'א'], ['goldWeight', '0.42']]) await fill(page, id, v);
    for (const [id, v] of [['jewelryTypeId', 'טבעת'], ['goldKarat', '18'], ['goldColor', 'לבן']]) await pick(page, id, v);
    assert.doesNotMatch(await bar(), /לתקן/);
  },
  async 'הגנה: שער שהוקלד לא נמחק בתקלה, ושינוי תאריך שואל'({ page, base }) {
    let up = true;
    await open(page, base, DESKTOP, () => (up ? { rate: 33_790, date: '2026-12-10' } : null));
    await fill(page, 'usdRate', '3.5');
    await setDate(page, '2026-12-10');
    await until(page, () => document.body.innerText.includes('התאריך השתנה, והשער הוקלד ידנית.'));
    up = false;
    await press(page, 'החלפה בשער של בנק ישראל');
    await until(page, () => document.body.innerText.includes('השער שהוקלד נשאר.') && document.querySelector('#usdRate').value === '3.5');
    up = true;
    await press(page, 'ניסיון נוסף');
    await until(page, () => document.querySelector('#usdRate').value === '3.379');
    await fill(page, 'usdRate', '33.79');
    await until(page, () => document.body.innerText.includes('השער נראה חריג'));
  },
  async 'הגנה: עסקה חדשה לא מוסתרת על ידי חיפוש ישן, ומחיר בדולרים מוצג כפי שהוזן'({ page, base, shot }) {
    await page.setViewport(PHONE);
    await mockRate(page);
    await page.goto(base);
    await fill(page, 'f-text', 'דניאל');
    await press(page, 'עסקה חדשה', '.fab');
    await fillExample(page, 'בדולרים');
    await fill(page, 'price', '$3,000');
    await page.select('#price ~ select', 'USD');
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('.note.done')?.innerText.includes('העסקה נשמרה.'));
    assert.match(await text(page, 'main'), /כפי שהוזן: המחיר ששולם \$3,000/);
    await shot('saved-phone', { fullPage: false });
    await press(page, 'חזרה לרשימה');
    await until(page, () => [...document.querySelectorAll('a.row')].some((r) => r.innerText.includes('בדולרים')));
  },
  async 'עיצוב: סכומים ותאריכים לא נשברים, ושם ארוך לא מרחיב את הדף'({ page, base, shot }) {
    const usd = (amount) => ({ amount, currency: 'USD' });
    await put(base, { customerName: 'alexandra.rosenzweig-goldenberg@example.com', dealDate: '2026-12-17', price: usd(1234567), extraCost: usd(1634567) });
    await mockRate(page);
    await page.setViewport(PHONE);
    await page.goto(base);
    await page.waitForSelector('a.row');
    for (const currency of ['דולרים', 'שקלים']) {
      await page.click(`[aria-label="${currency}"]`);
      for (const width of [320, 360, 375, 390, 590, 744, 768, 820, 1024, 1240]) {
        await page.setViewport({ width, height: 800 });
        await noSidewaysScroll(page);
        const broken = await page.$$eval('.row bdi, .row .d', (x) => x.filter((e) => e.offsetParent && e.getClientRects().length && e.getBoundingClientRect().height > 30).map((e) => e.textContent));
        assert.deepEqual(broken, [], `${width}px ${currency}`);
        const overlap = await page.$$eval('a.row', (rows) => rows.filter((r) => { const m = [...r.querySelectorAll('.m bdi')].map((e) => e.getBoundingClientRect()); return m.some((b, i) => i && b.right > m[i - 1].left + 0.5); }).length);
        assert.equal(overlap, 0, `amounts overlap at ${width}px ${currency}`);
        if ((width === 360 || width === 768) && currency === 'דולרים') await shot(`list-${width}`, { fullPage: false });
      }
    }
    await page.setViewport(PHONE); // the browser reloads the page when switching to a phone
    await until(page, () => [...document.querySelectorAll('a.row')].some((e) => e.innerText.includes('alexandra')) && innerWidth === 390);
    await page.$$eval('a.row', (x) => x.find((e) => e.innerText.includes('alexandra')).click());
    await page.waitForSelector('.figures');
    await noSidewaysScroll(page);
    await press(page, 'מחיקת העסקה');
    await noSidewaysScroll(page);
    await shot('long-name-phone', { fullPage: false });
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

  async 'עלויות: זהב לגרם, תעודות, מי שהביא את הלקוח ושיעור רווח'({ page, base, shot }) {
    await open(page, base);
    await fillExample(page, 'עלויות חדשות');
    await press(page, 'לגרם');
    await fill(page, 'goldCost', '350'); // 350 ₪ x 4.2 g = 1,470 ₪
    await until(page, () => document.body.innerText.includes('עלות הזהב: 1,470 ₪'));
    await press(page, '+ הוספת אבן');
    await fillStone(page, 0, { weight: '1', color: 'F', clarity: 'VS1', cost: '800' });
    await press(page, 'יש תעודה לאבן');
    await pick(page, 'stones-0-certificateTypeId', 'GIA');
    await fill(page, 'stones-0-certificateNumber', '2141');
    await press(page, '+ הוספת אבן');
    await fillStone(page, 1, { quantity: '3', weight: '0.4', shape: 'אובל' });
    await pick(page, 'stones-1-stoneTypeId', 'רובי');
    await fill(page, 'stones-1-weight', '0.4');
    await press(page, '+ הוספת אבן');
    await fillStone(page, 2, { quantity: '2', weight: '0.25', shape: 'טיפה', color: 'G' });
    assert.equal(await text(page, '.weights'), 'יהלום 1.50 קראט רובי 1.20 קראט');
    await press(page, 'ניתנה תעודה לתכשיט');
    await pick(page, 'certificateTypeId', 'IGI');
    await fill(page, 'referrerName', 'רינה גולד');
    await press(page, 'אחוז מהמחיר');
    await fill(page, 'referralPercent', '5');
    await until(page, () => document.body.innerText.includes('סכום: 500 ₪'));
    // 1,470 + $800 x 3.379 (2,703.20) + 800 + 500 = 5,473.20
    assert.equal(await text(page, '.save .in'), 'עלות 5,473.20 ₪ רווח 4,526.80 ₪ שיעור רווח 45.3% שמירה');
    await shot('form-costs-desktop');
    await press(page, 'שמירה');
    const deal = await saved(page, base);
    assert.deepEqual([deal.goldCostBasis, deal.goldCost.amount, deal.referralBasis, deal.referralPercent, deal.referrerName, deal.certificateTypeId], ['per_gram', 35_000, 'percent', 500, 'רינה גולד', 'cert-igi']);
    assert.deepEqual([deal.stones[0].certificateTypeId, deal.stones[0].certificateNumber, deal.stones[1].hasCertificate], ['cert-gia', '2141', false]);
    await page.waitForSelector('.figures');
    assert.match(await text(page, '.figures'), /שיעור רווח 45.3%/);
    assert.match(await text(page, 'main'), /עלות הזהב 350 ₪ לגרם, סה"כ 1,470 ₪/);
    assert.match(await text(page, 'main'), /למי שהביא את הלקוח: רינה גולד 5% מהמחיר, 500 ₪/);
    assert.match(await text(page, '.stones-table'), /GIA 2141/);
    await shot('deal-costs-desktop');
    await press(page, 'חזרה לרשימה');
    await fill(page, 'f-text', 'רינה');
    await until(page, () => document.querySelectorAll('a.row').length === 1);
    assert.match(await text(page, 'a.row .c1'), /יהלום 1.50 קראט רובי 1.20 קראט/);
    assert.match(await text(page, 'a.row'), /45.3%/);
    await shot('list-costs-desktop', { fullPage: false });
  },
  async 'מקלדת: חיצים ברשימה לא פותחים "+ הוספת חדש"'({ page, base }) {
    await open(page, base);
    await page.focus('#jewelryTypeId');
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowDown');
    for (const key of ['End', 'PageDown', 'ArrowRight']) await page.keyboard.press(key);
    assert.equal(await page.$('dialog'), null);
    assert.notEqual(await value(page, 'jewelryTypeId'), '+');
    assert.equal(await page.$eval('#jewelryTypeId', (e) => e.selectedOptions[0].text), 'צמיד'); // the last real value
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.$eval('#jewelryTypeId', (e) => e.selectedOptions[0].text), 'עגילים');
    await pick(page, 'jewelryTypeId', '+ הוספת חדש'); // chosen on purpose, it still opens
    await page.waitForSelector('dialog');
  },
  async 'טיוטה: כמה טיוטות נשמרות, ו"תכשיט נוסף" שורד רענון'({ page, base }) {
    await open(page, base);
    await fill(page, 'customerName', 'טיוטה ראשונה');
    await page.goto(`${base}/deals/new`);
    await page.waitForSelector('#customerName');
    assert.equal(await value(page, 'customerName'), 'טיוטה ראשונה');
    await press(page, 'התחלה מחדש');
    await press(page, 'התחלה מחדש', 'dialog');
    await until(page, () => document.querySelector('#customerName').value === '');
    // A second tab: a new deal while the first draft is open elsewhere.
    const other = await page.browserContext().newPage();
    await mockRate(other);
    await other.goto(`${base}/deals/new`);
    await other.waitForSelector('#customerName');
    await fill(page, 'customerName', 'טיוטה א');
    await fill(other, 'customerName', 'טיוטה ב');
    await other.close();
    await page.goto(`${base}/deals/new`);
    await page.waitForSelector('#customerName');
    assert.equal(await value(page, 'customerName'), 'טיוטה ב'); // the newest
    await until(page, () => document.body.innerText.includes('יש עוד טיוטה שלא נשמרה:'));
    await page.$$eval('.note.draft button', (b) => b.find((x) => x.textContent.startsWith('טיוטה א')).click());
    await until(page, () => document.querySelector('#customerName').value === 'טיוטה א');

    const first = await put(base, { customerName: 'רענון אחרי תכשיט נוסף', dealDate: '2026-12-10' });
    await page.goto(`${base}/deals/${first}`);
    await press(page, 'תכשיט נוסף מאותה עסקה');
    await page.waitForSelector('#customerName');
    await page.reload();
    await page.waitForSelector('#customerName');
    assert.deepEqual([await value(page, 'customerName'), await value(page, 'dealDate')], ['רענון אחרי תכשיט נוסף', '2026-12-10']);
    await until(page, () => document.body.innerText.includes('תכשיט נוסף מאותה עסקה. הלקוח, התאריך והשער מולאו.'));
  },
  async 'הגדרות: חמש רשימות, כולל סוגי תעודה, ובלי כיבוי כשלא רץ ברקע'({ page, base, shot }) {
    await page.setViewport(DESKTOP);
    await page.goto(`${base}/settings`);
    await until(page, () => [...document.querySelectorAll('.settings h3')].map((h) => h.textContent).join() === 'סוג תכשיט,סוג אבן,צורה,סוג תעודה,איך הלקוח הגיע');
    assert.match(await text(page, '.cols'), /GIA.*IGI.*HRD.*GRS/);
    assert.ok(!(await text(page, 'main')).includes('כיבוי המערכת'));
    await shot('settings-desktop');
  },
  async 'אייפד: טופס מלא, הודעות שגיאה, כרטיס ותמונה גדולה'({ page, base, shot }) {
    await open(page, base, IPADS[2]);
    await press(page, '+ הוספת אבן');
    await press(page, 'שמירה');
    await page.waitForSelector('[aria-invalid=true]');
    await onEveryIpad(page, shot, 'errors');
    await fillExample(page, 'אייפד');
    await press(page, 'לגרם');
    await fillStone(page, 0, { quantity: '12', weight: '1.25', color: 'F', clarity: 'VS1', cost: '1800', perCarat: true });
    await press(page, 'יש תעודה לאבן');
    await pick(page, 'stones-0-certificateTypeId', 'GIA');
    await fill(page, 'stones-0-certificateNumber', '2141438167');
    await press(page, '+ הוספת אבן');
    await fillStone(page, 1, { quantity: '3', weight: '0.4', shape: 'אובל' });
    await press(page, 'ניתנה תעודה לתכשיט');
    await pick(page, 'certificateTypeId', 'IGI');
    await fill(page, 'referrerName', 'רינה גולד');
    await press(page, 'אחוז מהמחיר');
    await fill(page, 'referralPercent', '5');
    await addPhotos(page, 3);
    assert.ok(await page.$$eval('.pickers button', (b) => b.some((x) => x.textContent === 'צילום' && x.offsetParent)), 'an iPad has a camera button');
    await onEveryIpad(page, shot, 'form');
    await press(page, 'שמירה');
    await saved(page, base);
    await until(page, () => [...document.querySelectorAll('.gallery img')].filter((i) => i.naturalWidth > 0).length === 3);
    await onEveryIpad(page, shot, 'deal');
    await page.click('.gallery button');
    await until(page, () => document.querySelector('dialog.large img')?.naturalWidth > 0);
    await onEveryIpad(page, shot, 'photo');
  },
  async 'אייפד: רשימה, סינון והגדרות'({ page, base, shot }) {
    await put(base, { customerName: 'אייפד רשימה' });
    const gone = await put(base, { customerName: 'אייפד פח מחזור' });
    await fetch(`${base}/api/deals/${gone}`, { method: 'DELETE' });
    await page.setViewport(IPADS[2]);
    await mockRate(page);
    await page.goto(base);
    await page.waitForSelector('a.row');
    await onEveryIpad(page, shot, 'list');
    await page.click('#f-type');
    await page.waitForSelector('#f-types');
    await onEveryIpad(page, shot, 'filter');
    await page.goto(`${base}/settings`);
    await until(page, () => document.querySelectorAll('.settings h3').length === 5 && document.body.innerText.includes('אייפד פח מחזור'));
    await onEveryIpad(page, shot, 'settings');
  },
  async 'לקוחות: שם חדש בעסקה, התראה על טלפון חסר והשלמה'({ page, base, shot }) {
    await open(page, base);
    await fillExample(page, 'תמר אלון');
    await until(page, () => document.body.innerText.includes('לקוח חדש. הכרטיס ייווצר בשמירה.'));
    await press(page, 'שמירה');
    const deal = await saved(page, base);
    // The same customer again, chosen from the list with the keyboard.
    await page.goto(`${base}/deals/new`);
    await fill(page, 'customerName', 'אלון');
    await page.waitForSelector('#customerName-list [role=option]');
    await shot('customer-pick-desktop', { fullPage: false });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await value(page, 'customerName'), 'תמר אלון');
    await until(page, () => document.body.innerText.includes('לקוח קיים') && !document.querySelector('[role=listbox]'));
    await fillExample(page, 'תמר אלון');
    await press(page, 'שמירה');
    assert.equal((await saved(page, base)).customerId, deal.customerId);
    await page.goto(base);
    await until(page, () => /חסר טלפון\./.test(document.querySelector('.note.draft')?.innerText ?? ''));
    await shot('list-missing-phone', { fullPage: false });
    await press(page, 'השלמת פרטים');
    await until(page, () => location.pathname === '/customers/missing');
    await page.$$eval('a.person', (x) => x.find((e) => e.innerText.includes('תמר אלון')).click());
    await until(page, () => document.body.innerText.includes('2 עסקאות') && document.body.innerText.includes('חסר טלפון.'));
    await press(page, 'עריכה');
    await fill(page, 'phone', '12');
    await press(page, 'שמירה');
    await page.waitForSelector('#phone-err');
    await fill(page, 'phone', '050-1234567');
    await fill(page, 'name', 'תמר אלון-רז');
    await pick(page, 'sourceId', 'אינסטגרם');
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('h1').textContent === 'תמר אלון-רז' && document.querySelector('a[href="tel:0501234567"]'));
    await press(page, 'חזרה ללקוחות');
    await until(page, () => location.pathname === '/customers/missing' && ![...document.querySelectorAll('a.person')].some((e) => e.innerText.includes('תמר')));
    await page.goto(base);
    await until(page, () => [...document.querySelectorAll('a.row .c2')].filter((e) => e.textContent === 'תמר אלון-רז').length === 2);
  },
  async 'לקוחות: הפניה מופיעה בשני הכרטיסים, מתמלאת בעסקה, ומפנה שני רק באישור'({ page, base, shot }) {
    const cards = async () => (await fetch(`${base}/api/customers`)).json();
    const card = async (name) => (await cards()).find((c) => c.name === name);
    await put(base, { customerName: 'נגה שדה', referrerName: 'רינה ברק' });
    await open(page, base);
    await fillExample(page, 'נגה שדה');
    assert.equal(await value(page, 'referrerName'), 'רינה ברק'); // from the card, without an amount
    assert.equal(await value(page, 'referralCost'), '');
    await fill(page, 'customerName', 'מישהי אחרת');
    assert.equal(await value(page, 'referrerName'), '');
    await fill(page, 'customerName', 'נגה שדה');
    await press(page, 'שמירה');
    assert.deepEqual([(await saved(page, base)).referrerName, (await saved(page, base)).referralCost], ['רינה ברק', null]);

    await page.goto(`${base}/deals/new`);
    await fillExample(page, 'נגה שדה');
    await fill(page, 'referrerName', 'דנה פז');
    await press(page, 'שמירה');
    await page.waitForSelector('#referral-title');
    assert.match(await text(page, 'dialog'), /אצל נגה שדה כבר רשום מי שהפנה: רינה ברק. להוסיף גם את דנה פז\?/);
    await shot('referral-question', { fullPage: false });
    await press(page, 'ביטול', 'dialog');
    assert.equal(await card('דנה פז'), undefined);
    await press(page, 'שמירה');
    await page.waitForSelector('#referral-title');
    await press(page, 'הוספה', 'dialog');
    await saved(page, base);
    const [noga, rina, dana] = await Promise.all(['נגה שדה', 'רינה ברק', 'דנה פז'].map(card));
    assert.deepEqual(noga.referrerIds.toSorted(), [rina.id, dana.id].toSorted());

    // With two referrers the form offers both and does not choose.
    await page.goto(`${base}/deals/new`);
    await fill(page, 'customerName', 'נגה שדה');
    assert.equal(await value(page, 'referrerName'), '');
    await press(page, 'דנה פז');
    assert.equal(await value(page, 'referrerName'), 'דנה פז');

    // From the card of the referrer: an existing customer and a new one.
    await page.goto(`${base}/customers/${dana.id}`);
    await until(page, () => document.body.innerText.includes('נגה שדה'));
    await press(page, '+ הוספת מי שהופנה');
    await fill(page, 'person', 'אורית חדשה');
    await press(page, 'שמירה', 'dialog');
    await until(page, () => !document.querySelector('dialog') && document.body.innerText.includes('אורית חדשה'));
    const orit = await card('אורית חדשה');
    assert.deepEqual([orit.referrerIds, orit.sourceId], [[dana.id], 'source-referral']);
    await shot('customer-desktop');
    await page.goto(`${base}/customers/${rina.id}`);
    await press(page, '+ הוספת מי שהופנה');
    await fill(page, 'person', 'אורית');
    await page.waitForSelector('#person-list [role=option]');
    await page.click('#person-list [role=option]');
    await press(page, 'שמירה', 'dialog');
    await page.waitForSelector('#referral-title');
    assert.match(await text(page, 'dialog'), /אצל אורית חדשה כבר רשום מי שהפנה: דנה פז. להוסיף גם את רינה ברק/);
    await press(page, 'החלפה', 'dialog');
    await until(page, () => document.body.innerText.includes('אורית חדשה') && !document.querySelector('dialog'));
    assert.deepEqual((await card('אורית חדשה')).referrerIds, [rina.id]);
    await page.click('[aria-label="הסרת ההפניה: אורית חדשה"]');
    await until(page, () => !document.body.innerText.includes('אורית חדשה'));
    assert.deepEqual((await card('אורית חדשה')).referrerIds, []);
  },
  async 'לקוחות: חיפוש בבחירה מהרשימה מציג רק את העסקאות שלו'({ page, base }) {
    await put(base, { customerName: 'גל ים' });
    await put(base, { customerName: 'גל ים-סוף' });
    await put(base, { customerName: 'אחרת לגמרי', notes: 'גל ים המליצה' });
    await page.setViewport(DESKTOP);
    await page.goto(base);
    await fill(page, 'f-text', 'גל ים');
    await until(page, () => document.querySelectorAll('a.row').length === 3);
    await page.$$eval('#f-text-list [role=option]', (x) => x.find((o) => o.innerText.trim() === 'גל ים').click());
    await until(page, () => document.querySelectorAll('a.row').length === 1);
    assert.deepEqual(await names(page), ['גל ים']);
    await press(page, 'ניקוי');
    assert.equal(await value(page, 'f-text'), '');
  },
  async 'לקוחות: איחוד כרטיסים כפולים ומחיקה'({ page, base, shot, downloaded }) {
    const card = async (name) => (await (await fetch(`${base}/api/customers`)).json()).find((c) => c.name === name);
    await put(base, { customerName: 'שירה נוי' });
    const wrong = await put(base, { customerName: 'שירא נוי' });
    const [keep, other] = [await card('שירה נוי'), await card('שירא נוי')];
    for (const [c, phone] of [[keep, '050-1111111'], [other, '052-2222222']]) {
      const { name, email, address, sourceId, detailsWaived } = c;
      await fetch(`${base}/api/customers/${c.id}?base=${c.updatedAt}`, { method: 'PUT', body: JSON.stringify({ name, email, address: c === other ? 'חיפה' : address, sourceId, detailsWaived, phone }) });
    }
    await page.setViewport(DESKTOP);
    await page.goto(`${base}/customers/${keep.id}`);
    await press(page, 'איחוד עם כרטיס אחר');
    await fill(page, 'merge-with', 'שירא נוי');
    await page.click('#merge-with-list [role=option]');
    await page.waitForSelector('.merge');
    await page.$$eval('.merge input[type=radio]', (x) => x[1].click()); // the phone of the other card
    await shot('merge-desktop', { fullPage: false });
    await press(page, 'איחוד', 'dialog');
    await until(page, () => !document.querySelector('dialog') && document.body.innerText.includes('2 עסקאות'));
    const merged = await card('שירה נוי');
    assert.deepEqual([merged.phone, merged.address, await card('שירא נוי')], ['052-2222222', 'חיפה', undefined]);
    assert.equal((await (await fetch(`${base}/api/deals/${wrong}`)).json()).customerName, 'שירה נוי');
    // A customer without deals can be added and deleted. The same name asks first.
    await page.goto(`${base}/customers/new`);
    await fill(page, 'name', 'שירה נוי');
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('dialog')?.innerText.includes('כבר יש לקוח בשם הזה'));
    await press(page, 'חזרה לטופס', 'dialog');
    await fill(page, 'name', 'זמנית למחיקה');
    await press(page, 'שמירה');
    await press(page, 'מחיקת הלקוח');
    await press(page, 'מחיקה', 'dialog');
    await until(page, () => location.pathname === '/customers' && !document.body.innerText.includes('זמנית למחיקה'));
    await press(page, 'ייצוא לאקסל');
    const xml = strFromU8(unzipSync(readFileSync(await downloaded()))['xl/worksheets/sheet1.xml']);
    assert.match(xml, /052-2222222/);
  },
  async 'לקוחות: שם זהה, השארה בלי פרטים ושני מכשירים'({ page, base }) {
    const cards = async (name) => (await (await fetch(`${base}/api/customers`)).json()).filter((c) => c.name === name);
    const first = await put(base, { customerName: 'דוד כהן' });
    await open(page, base);
    await fillExample(page, 'דוד כהן');
    await page.$$eval('#customerName-list [role=option]', (x) => x.find((o) => o.innerText.includes('לקוח אחר עם אותו שם')).click()).catch(async () => {
      await page.click('#customerName');
      await page.waitForSelector('#customerName-list [role=option]');
      await page.$$eval('#customerName-list [role=option]', (x) => x.find((o) => o.innerText.includes('לקוח אחר עם אותו שם')).click());
    });
    await press(page, 'שמירה');
    const second = await saved(page, base);
    assert.equal((await cards('דוד כהן')).length, 2);
    assert.notEqual(second.customerId, (await (await fetch(`${base}/api/deals/${first}`)).json()).customerId);
    // Two cards with this name: typing it is not enough, one must be chosen.
    await page.goto(`${base}/deals/new`);
    await fillExample(page, 'דוד כהן');
    await press(page, 'שמירה');
    await page.waitForSelector('#customerName[aria-invalid=true]');
    assert.equal((await cards('דוד כהן')).length, 2);

    await page.goto(`${base}/customers/${second.customerId}/edit`);
    await page.waitForSelector('#phone');
    // Meanwhile on the phone.
    const card = (await cards('דוד כהן')).find((c) => c.id === second.customerId);
    const { name, phone, email, sourceId, detailsWaived } = card;
    assert.equal((await fetch(`${base}/api/customers/${card.id}?base=${card.updatedAt}`, { method: 'PUT', body: JSON.stringify({ name, phone, email, address: 'אילת', sourceId, detailsWaived }) })).status, 200);
    await page.click('.chk input');
    await press(page, 'שמירה');
    await until(page, () => document.querySelector('dialog')?.innerText.includes('אילת'));
    await press(page, 'שמירת הגרסה שלי', 'dialog');
    await until(page, () => document.querySelector('h1').textContent === 'דוד כהן' && !document.body.innerText.includes('חסר טלפון.'));
    await page.goto(`${base}/customers/missing`);
    await page.waitForSelector('a.person');
    assert.equal(await page.$$eval('a.person', (x) => x.filter((e) => e.innerText.includes('דוד כהן')).length), 1);
  },
  async 'לקוחות: כל המסכים בטלפון ובאייפד'({ page, base, shot }) {
    await put(base, { customerName: 'אלכסנדרה רוזנצוויג-גולדנברג', referrerName: 'מפנה עם שם ארוך במיוחד', referralCost: { amount: 50_000, currency: 'ILS' } });
    await put(base, { customerName: 'לקוחה של אלכסנדרה', referrerName: 'אלכסנדרה רוזנצוויג-גולדנברג' });
    const all = await (await fetch(`${base}/api/customers`)).json();
    const c = all.find((x) => x.name.startsWith('אלכסנדרה'));
    await fetch(`${base}/api/customers/${c.id}?base=${c.updatedAt}`, { method: 'PUT', body: JSON.stringify({ name: c.name, phone: '+972 50-123-4567', email: 'alexandra.rosenzweig-goldenberg@example.com', address: 'שדרות ירושלים 123, תל אביב-יפו', sourceId: 'source-referral', detailsWaived: false }) });
    for (const [path, name, ready] of [['/customers', 'customers', 'a.person'], [`/customers/${c.id}`, 'customer', '.two'], [`/customers/${c.id}/edit`, 'customer-edit', '#phone']]) {
      await page.setViewport(PHONE);
      await page.goto(`${base}${path}`);
      await page.waitForSelector(ready);
      await noSidewaysScroll(page);
      assert.deepEqual(await layoutProblems(page), [], name);
      await shot(`${name}-phone`);
      await page.setViewport({ ...PHONE, width: 320 });
      await noSidewaysScroll(page);
      await onEveryIpad(page, shot, name);
    }
    await page.setViewport(PHONE);
    await page.goto(`${base}/customers/${c.id}`);
    await press(page, 'איחוד עם כרטיס אחר');
    await fill(page, 'merge-with', 'לקוחה של אלכסנדרה');
    await page.click('#merge-with-list [role=option]');
    await page.waitForSelector('.merge');
    await noSidewaysScroll(page);
    assert.deepEqual(await layoutProblems(page), []);
    assert.ok(await page.$$eval('.merge tbody th', (x) => x.every((e) => e.clientHeight && getComputedStyle(e).whiteSpace === 'nowrap')), 'row titles stay on one line');
    await shot('merge-phone', { fullPage: false });
    await page.goto(`${base}/deals/new`);
    await fill(page, 'customerName', 'אלכ');
    await page.waitForSelector('#customerName-list [role=option]');
    await noSidewaysScroll(page);
    await shot('customer-pick-phone', { fullPage: false });
    await page.goto(base);
    await page.waitForSelector('a.row');
    await page.setViewport({ ...PHONE, width: 320 });
    await noSidewaysScroll(page);
  },
};
