import { test, expect } from '../fixtures/auth.fixture';
import { BookingPage } from '../pages/BookingPage';
import { mockSendBackend } from './sendMocks';

const ADDRESSES = {
  pickupAddress: 'No. 42, Flower Road, Colombo 07', pickupPhone: '077 123 4567',
  dropoffAddress: 'No. 88, Havelock Road, Colombo 05', recipientName: 'Kamal Perera', recipientPhone: '071 987 6543',
};

test.describe('Customer Booking E2E Journey', () => {
  test('Addresses → Parcel details → Review → Booked → Track → History', async ({ authenticatedPage: page }) => {
    const backend = await mockSendBackend(page);
    const booking = new BookingPage(page);
    await booking.goto();
    await expect(booking.field('Contact name')).toHaveValue('Zentro Customer');
    await booking.fillAddresses(ADDRESSES);
    await booking.fillParcel('2.5', 'LKR 945');
    await booking.destinationSelect.selectOption('SAME_CITY');
    await expect(booking.feeSummary).toContainText('LKR 675');
    await page.locator('.sw-chipset label', { hasText: 'Books' }).click();
    await expect(page.getByRole('radio', { name: 'Books' })).toBeChecked();
    await booking.review();

    const route = page.getByRole('region', { name: 'Route' });
    await expect(route).toContainText('Flower Road, Colombo 07');
    await expect(route).toContainText('Kamal Perera');
    await expect(route).toContainText('Havelock Road, Colombo 05');
    await expect(page.getByRole('region', { name: 'Parcel' })).toContainText('2.5 kg');
    await expect(page.getByRole('region', { name: 'Price' })).toContainText('LKR 675');

    const ref = await booking.confirm();
    expect(ref).toBe('ZT-E2EBOOKED1');
    expect(backend.bookings).toHaveLength(1);
    expect(backend.bookings[0]!.body).toMatchObject({
      sender: { name: 'Zentro Customer', phone: '077 123 4567', address: ADDRESSES.pickupAddress },
      parcel: { category: 'Books', weightKg: 2.5, size: 'MEDIUM' }, destinationType: 'SAME_CITY',
    });
    expect(String(backend.bookings[0]!.body.notes)).toMatch(/^Pickup: .+, Morning \(9–12\) · Pay: Cash on pickup$/);

    // Track shows the new parcel straight away, even though S4 has not indexed it on the first lookup.
    await page.getByRole('link', { name: 'Track this parcel' }).click();
    await expect(page).toHaveURL(new RegExp(`/customer/track/${ref}$`));
    await expect(page.getByRole('heading', { level: 2, name: ref })).toBeVisible();
    await expect(page.locator('.sw-ref .sw-badge')).toHaveText('Created');
    await expect(page.getByText(/No parcel found/)).toHaveCount(0);

    // History (S2) lists it without a manual reload.
    await page.getByRole('navigation', { name: 'Customer Navigation' }).getByRole('link', { name: 'History' }).click();
    await expect(page.getByRole('table', { name: /Your shipments/ })).toContainText(ref);
  });

  test('Send another starts again on step 1 and keeps the pickup details', async ({ authenticatedPage: page }) => {
    await mockSendBackend(page);
    const booking = new BookingPage(page);
    await booking.goto();
    await booking.fillAddresses(ADDRESSES);
    await booking.fillParcel('1', 'LKR 840');
    await booking.review();
    await booking.confirm();
    await page.getByRole('button', { name: 'Send another' }).click();
    await expect(booking.step(/Step 1: Addresses/)).toHaveAttribute('aria-current', 'step');
    await expect(booking.field('Pickup address')).toHaveValue(ADDRESSES.pickupAddress);
    await expect(booking.field('Drop-off address')).toHaveValue('');
    await expect(booking.field('Recipient name')).toHaveValue('');
    await expect(booking.continueButton).toBeVisible();
  });
});
