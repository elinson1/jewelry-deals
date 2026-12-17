import type { Deal, DealInput, FieldErrors, Lists } from '../shared/model.ts';

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly fields?: FieldErrors) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new ApiError('אין חיבור לשרת. צריך לבדוק את האינטרנט ולנסות שוב.', 0);
  }
  const body = (await res.json().catch(() => null)) as { error?: string; fields?: FieldErrors } | null;
  if (!res.ok || body === null) throw new ApiError(body?.error ?? 'השרת לא ענה כצפוי. אפשר לנסות שוב.', res.status, body?.fields);
  return body as T;
}

export const api = {
  lists: () => call<Lists>('/lists'),
  deals: () => call<Deal[]>('/deals'),
  deal: (id: string) => call<Deal>(`/deals/${encodeURIComponent(id)}`),
  saveDeal: (id: string, input: DealInput) =>
    call<Deal>(`/deals/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }),
  deleteDeal: (id: string) => call<{ ok: true }>(`/deals/${id}`, { method: 'DELETE' }),
  rate: (date: string) => call<{ rate: number; date: string }>(`/rate?date=${date}`),
};
