import type { ReadyPhoto } from './photos.ts';
import type { Backup, Customer, CustomerInput, Deal, DealInput, DeletedDeal, FieldErrors, ListKind, Lists } from '../shared/model.ts';

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly fields?: FieldErrors, readonly current?: Deal, readonly needsChoice = false) {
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
  const body = (await res.json().catch(() => null)) as { error?: string; fields?: FieldErrors; current?: Deal; needsChoice?: boolean } | null;
  if (!res.ok || body === null) throw new ApiError(body?.error ?? 'השרת לא ענה כצפוי. אפשר לנסות שוב.', res.status, body?.fields, body?.current, body?.needsChoice);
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
  /** `base` is the updatedAt of the version being edited. When the server has another version it answers 409, with `current` in the error. */
  saveDeal: (id: string, input: DealInput, link: { base?: string; partOf?: string; others?: string; referral?: string }) =>
    call<Deal>(`/deals/${id}?${new URLSearchParams(Object.entries(link).filter(([, v]) => v))}`, { method: 'PUT', headers: JSON_TYPE, body: JSON.stringify(input) }),
  deleteDeal: (id: string) => call<{ ok: true }>(`/deals/${id}`, { method: 'DELETE' }),
  addPhoto: (dealId: string, id: string, { file, thumb }: ReadyPhoto) => {
    const body = new FormData();
    body.set('id', id);
    body.set('file', file, 'photo.jpg');
    body.set('thumb', thumb, 'small.jpg');
    return call<{ ok: true }>(`/deals/${dealId}/photos`, { method: 'POST', body, signal: AbortSignal.timeout(90_000) }); // slow mobile networks
  },
  orderPhotos: (dealId: string, ids: string[]) =>
    call<{ ok: true }>(`/deals/${dealId}/photos/order`, { method: 'PUT', headers: JSON_TYPE, body: JSON.stringify(ids) }),
  deletePhoto: (id: string) => call<{ ok: true }>(`/photos/${id}`, { method: 'DELETE' }),
  customers: () => call<Customer[]>('/customers'),
  /** `base` works as in saveDeal; `current` in the error is then a customer. */
  saveCustomer: (id: string, input: CustomerInput, base?: string) =>
    call<{ ok: true }>(`/customers/${id}${base ? `?base=${encodeURIComponent(base)}` : ''}`, { method: 'PUT', headers: JSON_TYPE, body: JSON.stringify(input) }),
  deleteCustomer: (id: string) => call<{ ok: true }>(`/customers/${id}`, { method: 'DELETE' }),
  mergeCustomers: (id: string, body: { other: string; details: CustomerInput; bases: { keep: string; other: string } }) =>
    call<{ ok: true }>(`/customers/${id}/merge`, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(body) }),
  /** Each side is a card, or a name that gets one. When the customer has another referrer and there is no choice, needsChoice is set in the error. */
  addReferral: (body: { customer: { id: string; name: string }; referrer: { id: string; name: string }; others: string[]; choice?: 'add' | 'replace' }) =>
    call<{ ok: true }>('/referrals', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(body) }),
  deleteReferral: (customer: string, referrer: string) => call<{ ok: true }>(`/referrals/${customer}/${referrer}`, { method: 'DELETE' }),
  trash: () => call<DeletedDeal[]>('/trash'),
  restoreDeal: (id: string) => call<{ ok: true }>(`/deals/${id}/restore`, { method: 'POST' }),
  backup: () => call<Backup>('/backup'),
  lastBackup: () => call<{ at: string | null }>('/backup/last'),
  markBackup: () => call<{ at: string }>('/backup/last', { method: 'POST' }),
  rate: (date: string) => call<{ rate: number; date: string }>(`/rate?date=${date}`),
};
