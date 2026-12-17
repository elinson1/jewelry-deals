import { expect, it } from 'vitest';
import { createApp } from '../worker/app.ts';
import { fetchRate } from '../worker/rate.ts';

// Copied from a real Bank of Israel answer; 12-13 December 2026 is a weekend.
const line = (date: string, value: string) => `RER_USD_ILS,D,USD,ILS,ILS,OF00,BOI_MRKT,V,F,Y,0,,${date},${value},YP`;
const CSV = ['SERIES_CODE,FREQ,BASE_CURRENCY,COUNTER_CURRENCY,UNIT_MEASURE,DATA_TYPE,DATA_SOURCE,TIME_COLLECT,CONF_STATUS,PUB_WEBSITE,UNIT_MULT,COMMENTS,TIME_PERIOD,OBS_VALUE,RELEASE_STATUS',
  line('2026-12-10', '3.285'), line('2026-12-11', '3.326')].join('\r\n');
const answer = (body: string, status = 200) => (async () => new Response(body, { status })) as typeof fetch;

it('בשבת מתקבל השער האחרון שפורסם לפניה', async () => {
  let url = '';
  const get = (async (u: string) => { url = u; return new Response(CSV); }) as typeof fetch;
  expect(await fetchRate('2026-12-12', get)).toEqual({ rate: 33_260, date: '2026-12-11' });
  expect(url).toContain('startperiod=2026-11-28&endperiod=2026-12-12');
});
it('לא נעשה שימוש בשער מאוחר מהתאריך', async () => expect((await fetchRate('2026-12-10', answer(CSV)))?.date).toBe('2026-12-10'));
it('תקלה, תשובה ריקה או תשובה משובשת מחזירות "אין שער"', async () => {
  expect(await fetchRate('2026-12-12', answer('x', 404))).toBeNull();
  expect(await fetchRate('2026-12-12', answer('<html>error</html>'))).toBeNull();
  expect(await fetchRate('2026-12-12', answer(''))).toBeNull();
  expect(await fetchRate('2026-12-12', (async () => { throw new Error('offline'); }) as typeof fetch)).toBeNull();
});
it('השרת מחזיר הודעה ברורה כשאין שער', async () => {
  const env = { LOCAL_DEV: '1' } as never;
  const call = async (app: ReturnType<typeof createApp>, date: string) => app.request(`/api/rate?date=${date}`, {}, env);
  const none = await call(createApp(async () => null), '2026-12-12');
  expect([none.status, ((await none.json()) as any).error]).toEqual([502, 'לא הצלחנו לקבל שער מבנק ישראל. אפשר להקליד אותו ידנית.']);
  expect((await call(createApp(), '2999-01-01')).status).toBe(400);
  expect((await call(createApp(), 'x')).status).toBe(400);
});
