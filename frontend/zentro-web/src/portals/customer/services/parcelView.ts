import type { Parcel } from './types';

/** The design's five delivery milestones, in order. */
export const STEPS = ['Created', 'Picked up', 'In transit', 'Out for delivery', 'Delivered'] as const;
const STEP_STATUS = ['CREATED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
const FAILED = new Set(['FAILED', 'CANCELLED', 'RETURNED', 'REJECTED']);

const upper = (value?: string | null) => (value ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');

/** The backend status of a parcel, e.g. OUT_FOR_DELIVERY (falls back to the coarse customer status). */
export function backendStatus(parcel: Pick<Parcel, 'rawStatus' | 'status'>): string {
  const raw = upper(parcel.rawStatus);
  if (raw) return raw;
  const coarse = upper(parcel.status);
  return coarse === 'IN_PROGRESS' ? 'IN_TRANSIT' : coarse;
}

export const isFailed = (parcel: Pick<Parcel, 'rawStatus' | 'status'>) => FAILED.has(backendStatus(parcel));

/**
 * Index of the current milestone (0 = Created … 4 = Delivered). A failed parcel stays on the last milestone it
 * reached, taken from its event history.
 */
export function stepIndex(parcel: Pick<Parcel, 'rawStatus' | 'status' | 'timeline'>): number {
  const status = backendStatus(parcel);
  const direct = (STEP_STATUS as readonly string[]).indexOf(status);
  if (direct >= 0) return direct;
  if (FAILED.has(status)) {
    const reached = (parcel.timeline ?? []).map((event) => (STEP_STATUS as readonly string[]).indexOf(upper(event.eventStatus)));
    return Math.max(0, ...reached);
  }
  return 0;
}

/** "29 Nov, 13:09" in Sri Lanka time, like the design's milestone and booking times. */
export function formatDateTime(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Colombo' })
    .formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('day')} ${get('month')}, ${get('hour')}:${get('minute')}`;
}

/** "29 Nov" in Sri Lanka time (History "Booked" column). */
export function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Colombo' }).format(date);
}

/** "1 Dec 2026" in Sri Lanka time (design facts row). */
export function formatLongDate(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo' }).format(date);
}

/** The time each milestone was first reached, from the parcel's events. */
export function stepTimes(parcel: Pick<Parcel, 'timeline'>): (string | undefined)[] {
  return STEP_STATUS.map((status) => {
    const event = (parcel.timeline ?? []).find((entry) => upper(entry.eventStatus) === status);
    return event ? formatDateTime(event.timestamp) : undefined;
  });
}

export type StatusTone = 'accent' | 'ok' | 'info' | 'warn' | 'err' | 'muted';

/** Design status badge: Delivered ok, Out for delivery accent + pulse, moving info, Created muted, failed err. */
export function statusBadge(parcel: Pick<Parcel, 'rawStatus' | 'status'>): { label: string; tone: StatusTone; pulse: boolean } {
  const status = backendStatus(parcel);
  if (status === 'DELIVERED') return { label: 'Delivered', tone: 'ok', pulse: false };
  if (status === 'OUT_FOR_DELIVERY') return { label: 'Out for delivery', tone: 'accent', pulse: true };
  if (status === 'PICKED_UP') return { label: 'Picked up', tone: 'info', pulse: false };
  if (status === 'IN_TRANSIT') return { label: 'In transit', tone: 'info', pulse: false };
  if (status === 'CANCELLED') return { label: 'Cancelled', tone: 'err', pulse: false };
  if (FAILED.has(status)) return { label: 'Failed', tone: 'err', pulse: false };
  return { label: 'Created', tone: 'muted', pulse: false };
}

/** S2 estimatedDays → "2 days". */
export const deliveryDays = (days?: number) => (typeof days === 'number' ? `${days} ${days === 1 ? 'day' : 'days'}` : '—');

/** SMALL → "Small". */
export function sizeLabel(size?: string | null): string {
  if (!size) return '';
  const value = String(size).toLowerCase();
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function destinationLabel(type?: string | null): string {
  if (type === 'SAME_CITY') return 'Same city';
  if (type === 'OTHER_DISTRICT') return 'Another district';
  return '';
}

export function weightLabel(kg?: number | null): string {
  return typeof kg === 'number' && Number.isFinite(kg) ? `${Number(kg.toFixed(2))} kg` : '';
}

/** A route end: the city, else the address. */
export const place = (party: { city?: string; address?: string }) => party.city || party.address || '—';

export function personInitials(name?: string): string {
  return (name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]!.toUpperCase()).join('');
}

/** Tracking references issued by S2: "ZT-" + 10 characters (also accepts legacy ZTR- and test references). */
export const TRACKING_REF_INPUT = /^[A-Za-z0-9_-]{6,32}$/;

/** CSV for the loaded History rows. Cells are quoted and spreadsheet formulas are neutralised. */
export function toCsv(rows: (string | number)[][]): string {
  const cell = (value: string | number) => {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}
