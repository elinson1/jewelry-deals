import { parseDecimal } from '../shared/money.ts';

const SERIES = 'https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/RER_USD_ILS';
/** Long enough to cover any run of holidays and weekends without a published rate. */
const DAYS_BACK = 14;

export interface Rate {
  /** x 10,000 */
  rate: number;
  date: string;
}

/** The last representative USD rate published by the Bank of Israel up to the given date, or null when unavailable. */
export async function fetchRate(date: string, get: typeof fetch = fetch): Promise<Rate | null> {
  const start = new Date(Date.parse(`${date}T00:00:00Z`) - DAYS_BACK * 86_400_000).toISOString().slice(0, 10);
  try {
    const res = await get(`${SERIES}?startperiod=${start}&endperiod=${date}&format=csv`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null; // also how the bank answers when the period has no rates
    const [head, ...rows] = (await res.text()).trim().split(/\r?\n/).map((line) => line.split(','));
    const dateAt = head!.indexOf('TIME_PERIOD'), valueAt = head!.indexOf('OBS_VALUE');
    if (dateAt < 0 || valueAt < 0) return null;
    const rates = rows
      .map((r) => ({ date: r[dateAt] ?? '', rate: parseDecimal(r[valueAt] ?? '', 4) }))
      .filter((r): r is Rate => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date <= date && !!r.rate)
      .sort((a, b) => a.date.localeCompare(b.date));
    return rates.at(-1) ?? null;
  } catch {
    return null;
  }
}
