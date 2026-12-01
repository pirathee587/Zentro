import { useCallback, useSyncExternalStore } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useAuth } from '@/shared/auth/useAuth';
import { principalCacheScope } from '@/shared/api/queryKeys';
import { getSupportTicket } from './customerApi';

/**
 * S5 has no "list my tickets" endpoint, so the ids of tickets this user sent from this device are kept in
 * localStorage (key `swiftdrop-tickets:<user sub>`) and each one is loaded with GET /api/v1/support/tickets/{id}
 * to show its real subject and status. Ids only; no ticket content is stored.
 */
const storageKey = (subject: string) => `swiftdrop-tickets:${subject}`;
const MAX_TICKETS = 20;
const listeners = new Set<() => void>();
const EMPTY: string[] = [];
const cache = new Map<string, { raw: string | null; ids: string[] }>();

function read(subject: string): string[] {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(storageKey(subject)); } catch { raw = null; }
  const cached = cache.get(subject);
  if (cached && cached.raw === raw) return cached.ids;
  let ids: string[] = EMPTY;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id));
  } catch { ids = EMPTY; }
  cache.set(subject, { raw, ids });
  return ids;
}

/** Records a ticket created by this user (newest first, de-duplicated, capped). */
export function rememberTicket(subject: string, id: string): void {
  const ids = [id, ...read(subject).filter((existing) => existing !== id)].slice(0, MAX_TICKETS);
  try { window.localStorage.setItem(storageKey(subject), JSON.stringify(ids)); } catch { /* storage unavailable */ }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key?.startsWith('swiftdrop-tickets:')) listener(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
}

/** Ticket ids sent from this device by the signed-in user. */
export function useStoredTicketIds(): string[] {
  const { user } = useAuth();
  const subject = user?.id;
  const snapshot = useCallback(() => (subject ? read(subject) : EMPTY), [subject]);
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}

/** The stored tickets, each loaded from S5 for its real subject and status. */
export function useStoredTickets() {
  const { user } = useAuth();
  const ids = useStoredTicketIds();
  const scope = principalCacheScope(user?.id);
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['support-ticket', scope, id],
      queryFn: ({ signal }: { signal: AbortSignal }) => getSupportTicket(id, signal),
      staleTime: 30000,
    })),
  });
  return { ids, results };
}

/** S5 has no problem-type field: it is put at the start of the message, e.g. "[Parcel is late] …" (brief §2). */
export const packReportMessage = (type: string, message: string) => `[${type}] ${message.trim()}`;
