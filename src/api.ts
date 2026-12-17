import type { ReadyPhoto } from './photos.ts';
import type { Backup, Deal, DealInput, DeletedDeal, FieldErrors, ListKind, Lists } from '../shared/model.ts';

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly fields?: FieldErrors) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { ...init, signal: init.signal ?? AbortSignal.timeout(20_000) });
  } catch {
    throw new ApiError('אין חיבור לשרת. צריך לבדוק את האינטרנט ולנסות שוב.', 0);
  }
  const body = (await res.json().catch(() => null)) as { error?: string; fields?: FieldErrors } | null;
  if (!res.ok || body === null) throw new ApiError(body?.error ?? 'השרת לא ענה כצפוי. אפשר לנסות שוב.', res.status, body?.fields);
  return body as T;
}

const JSON_TYPE = { 'Content-Type': 'application/json' };

export const api = {
  lists: () => call<Lists>('/lists'),
  addListValue: (kind: ListKind, name: string) =>
    call<{ id: string; lists: Lists }>(`/lists/${kind}`, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ name }) }),
  changeListValue: (kind: ListKind, id: string, change: { name?: string; isHidden?: boolean }) =>
    call<Lists>(`/lists/${kind}/${encodeURIComponent(id)}`, { method: 'PATCH', headers: JSON_TYPE, body: JSON.stringify(change) }),
  deals: () => call<Deal[]>('/deals'),
  deal: (id: string) => call<Deal>(`/deals/${encodeURIComponent(id)}`),
  saveDeal: (id: string, input: DealInput, partOf?: string) =>
    call<Deal>(`/deals/${id}${partOf ? `?partOf=${partOf}` : ''}`, { method: 'PUT', headers: JSON_TYPE, body: JSON.stringify(input) }),
  deleteDeal: (id: string) => call<{ ok: true }>(`/deals/${id}`, { method: 'DELETE' }),
  addPhoto: (dealId: string, id: string, { file, thumb }: ReadyPhoto) => {
    const body = new FormData();
    body.set('id', id);
    body.set('file', file, 'photo.jpg');
    body.set('thumb', thumb, 'small.jpg');
    return call<{ ok: true }>(`/deals/${dealId}/photos`, { method: 'POST', body, signal: AbortSignal.timeout(90_000) }); // slow mobile networks
  },
  deletePhoto: (id: string) => call<{ ok: true }>(`/photos/${id}`, { method: 'DELETE' }),
  trash: () => call<DeletedDeal[]>('/trash'),
  restoreDeal: (id: string) => call<{ ok: true }>(`/deals/${id}/restore`, { method: 'POST' }),
  backup: () => call<Backup>('/backup'),
  lastBackup: () => call<{ at: string | null }>('/backup/last'),
  markBackup: () => call<{ at: string }>('/backup/last', { method: 'POST' }),
  rate: (date: string) => call<{ rate: number; date: string }>(`/rate?date=${date}`),
};
