import { describe, expect, it } from 'vitest';
import { EMPTY_FORM, mapServerFieldErrors, validateField } from '../sendParcelForm';
import { availableSlots, bookingRequest, buildNotes, defaultExtras, noteRoom, pickupDays, validateExtras } from '../sendBooking';

// Sri Lanka is UTC+5:30.
const at = (colomboTime: string) => new Date(`${colomboTime}+05:30`);

describe('pickup dates and slots (Sri Lanka time)', () => {
  it('offers today, tomorrow and the next two days, labelled like the design', () => {
    expect(pickupDays(at('2026-12-01T09:00:00')).map((day) => day.label)).toEqual(['Today, 1 Dec', 'Tomorrow, 2 Dec', 'Thu, 3 Dec', 'Fri, 4 Dec']);
    expect(defaultExtras(at('2026-12-01T09:00:00')).pickupDay).toBe('2026-12-02');
  });

  it('uses the Sri Lankan date, not UTC, around midnight', () => {
    // 00:30 on 2 Dec in Colombo is still 1 Dec in UTC.
    expect(pickupDays(at('2026-12-02T00:30:00'))[0]!.label).toBe('Today, 2 Dec');
  });

  it('only offers today\'s slots that end at least an hour from now, and drops today when none are left', () => {
    const noon = at('2026-12-01T13:00:00');
    const [today] = pickupDays(noon);
    expect(availableSlots(today, noon)).toEqual(['Afternoon (12–4)', 'Evening (4–7)']);
    const evening = at('2026-12-01T18:30:00');
    expect(pickupDays(evening)[0]!.label).toBe('Tomorrow, 2 Dec');
    expect(availableSlots(pickupDays(evening)[0], evening)).toHaveLength(3);
  });
});

describe('notes packing (brief §2)', () => {
  const now = at('2026-12-01T09:00:00');
  const days = pickupDays(now);

  it('puts schedule, payment, value and handling on the first line and the courier note after it', () => {
    const extras = { ...defaultExtras(now), declaredValue: '25000', handling: ['Fragile'], note: '  Gate code 4512 ' };
    expect(buildNotes(extras, days)).toBe('Pickup: Wed 2 Dec, Morning (9–12) · Pay: Cash on pickup · Value: LKR 25,000 · Handling: Fragile\nGate code 4512');
  });

  it('leaves out an undeclared value and standard handling', () => {
    expect(buildNotes(defaultExtras(now), days)).toBe('Pickup: Wed 2 Dec, Morning (9–12) · Pay: Cash on pickup');
  });

  it('counts characters as S2 does (code points) and rejects notes over 500', () => {
    const extras = defaultExtras(now);
    const room = noteRoom(extras, days);
    expect(validateExtras({ ...extras, note: '😀'.repeat(room) }, days)).toEqual({});
    expect(validateExtras({ ...extras, note: '😀'.repeat(room + 1) }, days).note).toBe(`Keep the note within ${room} characters.`);
    expect([...buildNotes({ ...extras, note: '😀'.repeat(room) }, days)]).toHaveLength(500);
  });

  it('rejects a negative declared value', () => {
    expect(validateExtras({ ...defaultExtras(now), declaredValue: '-5' }, days).declaredValue).toBe('Enter a value of 0 or more.');
  });

  it('builds the S2 request with contents as the category and trimmed contacts', () => {
    const form = { ...EMPTY_FORM, senderName: ' Amara ', pickupAddress: ' 42 Galle Road ', pickupPhone: '0771234567', dropoffAddress: '15 Peradeniya Road',
      recipientName: 'Kasun', recipientPhone: '0719876543', weightKg: '2' };
    expect(bookingRequest(form, { ...defaultExtras(now), contents: 'Books' }, days)).toMatchObject({
      sender: { name: 'Amara', address: '42 Galle Road' }, parcel: { category: 'Books', weightKg: 2, size: 'MEDIUM' }, destinationType: 'OTHER_DISTRICT',
    });
  });
});

describe('contact name rule and server mapping', () => {
  it('requires the pickup contact name (max 100) and maps sender.name back to it', () => {
    expect(validateField('senderName', { ...EMPTY_FORM, senderName: '' })).toBe('Contact name is required.');
    expect(validateField('senderName', { ...EMPTY_FORM, senderName: 'A'.repeat(101) })).toBe('Contact name must be at most 100 characters.');
    expect(mapServerFieldErrors({ 'sender.name': 'Name is required.' }).fieldErrors).toEqual({ senderName: 'Name is required.' });
  });
});
