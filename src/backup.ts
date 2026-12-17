import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { Backup } from '../shared/model.ts';
import { photoUrl } from './photos.ts';

type Get = (url: string, init?: RequestInit) => Promise<Response>;

/** Builds the backup file in the browser. If one photo cannot be read, the whole backup fails, so a partial file never looks complete.
 *  `missing` counts photos that no longer exist on the server. */
export async function buildBackup(data: Backup, onProgress: (done: number) => void = () => {}, get: Get = fetch): Promise<{ parts: Uint8Array<ArrayBuffer>[]; missing: number }> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let failure: Error | undefined;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else parts.push(chunk as Uint8Array<ArrayBuffer>);
  });
  const add = (file: ZipDeflate | ZipPassThrough, content: Uint8Array) => { zip.add(file); file.push(content, true); };
  add(new ZipDeflate('data.json'), strToU8(JSON.stringify(data)));
  let done = 0, missing = 0;
  for (const photo of data.tables.photos) {
    const files = await Promise.all([false, true].map((small) => read(photoUrl(photo.id as string, small), get)));
    if (files.every((f) => f)) {
      add(new ZipPassThrough(`photos/${photo.file_key}`), files[0]!);
      add(new ZipPassThrough(`photos/${photo.thumb_key}`), files[1]!);
    } else missing++;
    onProgress(++done);
  }
  zip.end();
  if (failure) throw failure;
  return { parts, missing };
}

async function read(url: string, get: Get): Promise<Uint8Array | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await get(url, { signal: AbortSignal.timeout(60_000) });
      if (res.ok) return new Uint8Array(await res.arrayBuffer()); // may also fail in the middle of the photo
      if (res.status === 404) return null;
    } catch { /* tried again below */ }
    if (attempt === 3) throw new Error('תמונה אחת לפחות לא ירדה. צריך לבדוק את האינטרנט ולנסות שוב.');
    await new Promise((r) => setTimeout(r, 500 * attempt));
  }
}
