import { formatMoney } from '../services/formatters';
import type { CreateDeliveryRequest, Parcel, ParcelBookingResponse } from '../services/types';
import type { SendParcelForm } from './sendParcelForm';

/**
 * Booking extras from the design that S2 has no fields for (brief §2): contents go to parcel.category, the
 * rest is packed into one line at the start of `notes`, followed by the courier note. S2 limits notes to 500
 * characters (code points).
 */
export const NOTES_MAX = 500;
export const CONTENTS = ['Documents', 'Clothing', 'Electronics', 'Books', 'Food items', 'Other'] as const;
export const HANDLING = ['Fragile', 'Keep upright', 'Keep dry'] as const;
export const PAYMENTS = [
  { value: 'Cash on pickup', description: 'Pay the courier at collection' },
  { value: 'Card on pickup', description: 'Courier brings a card machine' },
] as const;
export const SLOTS = [
  { value: 'Morning (9–12)', label: 'Morning', sub: '9–12', end: 12 },
  { value: 'Afternoon (12–4)', label: 'Afternoon', sub: '12–4', end: 16 },
  { value: 'Evening (4–7)', label: 'Evening', sub: '4–7', end: 19 },
] as const;

export type Slot = (typeof SLOTS)[number]['value'];
export type Payment = (typeof PAYMENTS)[number]['value'];

export interface BookingExtras {
  contents: string;
  declaredValue: string;
  handling: string[];
  /** Pickup day as YYYY-MM-DD (Sri Lanka time). */
  pickupDay: string;
  slot: Slot;
  payment: Payment;
  note: string;
}

export interface PickupDay { value: string; label: string; short: string; offset: number }

const ZONE = 'Asia/Colombo';
const SHORT = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const DAY_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function colomboParts(now: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', timeZone: ZONE })
    .formatToParts(now);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') };
}

/** Slots still bookable on a day: today only offers slots that end at least an hour from now. */
export function availableSlots(day: PickupDay | undefined, now: Date): Slot[] {
  const hour = colomboParts(now).hour;
  return SLOTS.filter((slot) => !day || day.offset > 0 || hour + 1 < slot.end).map((slot) => slot.value);
}

/** Design pickup dates: today (while a slot is left), tomorrow and the next two days, in Sri Lanka time. */
export function pickupDays(now: Date): PickupDay[] {
  const { year, month, day } = colomboParts(now);
  const days = [0, 1, 2, 3].map((offset) => {
    const date = new Date(Date.UTC(year, month - 1, day + offset, 12));
    const short = SHORT.format(date).replace(',', '');
    const label = offset === 0 ? `Today, ${DAY_MONTH.format(date)}` : offset === 1 ? `Tomorrow, ${DAY_MONTH.format(date)}` : short.replace(' ', ', ');
    return { value: date.toISOString().slice(0, 10), label, short, offset };
  });
  return availableSlots(days[0], now).length ? days : days.slice(1);
}

export function defaultExtras(now: Date): BookingExtras {
  const days = pickupDays(now);
  const tomorrow = days.find((day) => day.offset === 1) ?? days[0]!;
  return { contents: 'Documents', declaredValue: '', handling: [], pickupDay: tomorrow.value, slot: SLOTS[0].value, payment: 'Cash on pickup', note: '' };
}

/** A string's length as S2 counts it (Unicode code points). */
export const codePoints = (value: string) => [...value].length;

export function parseDeclaredValue(value: string): number | null {
  if (value.trim() === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : NaN;
}

/** "Pickup: Wed 2 Dec, Morning (9–12) · Pay: Cash on pickup · Value: LKR 25,000 · Handling: Fragile". */
export function notesHeader(extras: BookingExtras, days: PickupDay[]): string {
  const day = days.find((entry) => entry.value === extras.pickupDay);
  const value = parseDeclaredValue(extras.declaredValue);
  return [
    `Pickup: ${day?.short ?? extras.pickupDay}, ${extras.slot}`,
    `Pay: ${extras.payment}`,
    value ? `Value: ${formatMoney(value)}` : '',
    extras.handling.length ? `Handling: ${extras.handling.join(', ')}` : '',
  ].filter(Boolean).join(' · ');
}

export function buildNotes(extras: BookingExtras, days: PickupDay[]): string {
  const note = extras.note.trim();
  const header = notesHeader(extras, days);
  return note ? `${header}\n${note}` : header;
}

/** Characters left for the courier note once the booking details line is in place. */
export const noteRoom = (extras: BookingExtras, days: PickupDay[]) => NOTES_MAX - codePoints(notesHeader(extras, days)) - 1;

/** Errors for step 2's extras (the core fields are checked by sendParcelForm). */
export function validateExtras(extras: BookingExtras, days: PickupDay[]): Partial<Record<'declaredValue' | 'note' | 'pickupDay', string>> {
  const errors: Partial<Record<'declaredValue' | 'note' | 'pickupDay', string>> = {};
  if (Number.isNaN(parseDeclaredValue(extras.declaredValue))) errors.declaredValue = 'Enter a value of 0 or more.';
  if (codePoints(extras.note.trim()) > noteRoom(extras, days)) errors.note = `Keep the note within ${Math.max(0, noteRoom(extras, days))} characters.`;
  if (!days.some((day) => day.value === extras.pickupDay)) errors.pickupDay = 'Choose a pickup date.';
  return errors;
}

/** The S2 booking request. Nothing about the price, status or tracking reference is sent. */
export function bookingRequest(form: SendParcelForm, extras: BookingExtras, days: PickupDay[]): CreateDeliveryRequest {
  return {
    sender: { name: form.senderName.trim(), phone: form.pickupPhone.trim(), address: form.pickupAddress.trim() },
    recipient: { name: form.recipientName.trim(), phone: form.recipientPhone.trim(), address: form.dropoffAddress.trim() },
    parcel: { category: extras.contents, weightKg: Number(form.weightKg), size: form.parcelSize },
    destinationType: form.destinationType,
    notes: buildNotes(extras, days),
  };
}

export function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The new parcel as the Track page shows it until S4 has indexed it (brief: S4 can lag behind S2). */
export function bookedParcel(booking: ParcelBookingResponse, destinationType: string): Parcel {
  return {
    id: booking.trackingRef,
    trackingRef: booking.trackingRef,
    status: 'Created',
    rawStatus: booking.status || 'CREATED',
    destinationType,
    sender: { ...booking.sender, city: booking.sender.city ?? '' },
    recipient: { ...booking.recipient, city: booking.recipient.city ?? '' },
    parcel: { description: booking.parcel.description ?? '', weightKg: booking.parcel.weightKg, category: booking.parcel.category, size: booking.parcel.size },
    fee: booking.fee,
    formattedFee: formatMoney(booking.fee, booking.currency),
    createdAt: booking.createdAt,
    formattedCreatedAt: '',
    timeline: [{ id: 'created', title: 'Created', timestamp: booking.createdAt, status: 'current', eventStatus: 'CREATED' }],
  };
}
