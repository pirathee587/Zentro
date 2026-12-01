import type { NotificationItem } from '@/shared/domain/notifications/api';

export type NotificationKind = 'booked' | 'transit' | 'parcel' | 'delivered' | 'failed' | 'support';

/** Maps an S5 inbox type (e.g. CUSTOMER_PARCEL_OUT_FOR_DELIVERY) to the design's icon/tone family. */
export function notificationKind(item: Pick<NotificationItem, 'type' | 'target'>): NotificationKind {
  const type = item.type.toUpperCase();
  if (isSupportNotification(item)) return 'support';
  if (/FAILED|REJECTED|BLOCKED|CANCELLED/.test(type)) return 'failed';
  if (/DELIVERED|COMPLETED/.test(type)) return 'delivered';
  if (/OUT_FOR_DELIVERY|IN_TRANSIT|ASSIGN|REASSIGNED|ACCEPTED/.test(type)) return 'transit';
  if (/CREATED|BOOKED|CONFIRMED/.test(type)) return 'booked';
  return 'parcel';
}

/** Support replies: S5 does not emit them yet, so this tab is honestly empty until it does. */
export function isSupportNotification(item: Pick<NotificationItem, 'type' | 'target'>): boolean {
  return /SUPPORT|TICKET/i.test(item.type) || (item.target ?? '').startsWith('/customer/support');
}

/** Design time labels: "13:19" today, "Yesterday", otherwise "29 Nov". */
export function notificationTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diffDays = Math.round((day(now) - day(date)) / 86400000);
  if (diffDays === 0) return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
