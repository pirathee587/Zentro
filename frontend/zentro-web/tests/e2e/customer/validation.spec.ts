import { test, expect } from '../fixtures/auth.fixture';
import { BookingPage } from '../pages/BookingPage';
import { mockSendBackend } from './sendMocks';

test.describe('Customer Form Validation & Error Handling E2E', () => {
  test('Validates fields on blur and per step', async ({ authenticatedPage: page }) => {
    await mockSendBackend(page);
    const booking = new BookingPage(page);
    await booking.goto();
    await booking.field('Pickup address').fill('Short');
    await booking.field('Pickup address').blur();
    await expect(page.getByText('Enter at least 8 characters.')).toBeVisible();
    await booking.field('Contact phone').fill('12345');
    await booking.field('Contact phone').blur();
    await expect(page.getByText('Enter a Sri Lankan number, e.g. 0771234567 or +94771234567.')).toBeVisible();
    // Continue validates only step 1 and focuses its first invalid field.
    await booking.continueButton.click();
    await expect(booking.field('Pickup address')).toBeFocused();
    await expect(booking.step(/Step 1: Addresses/)).toHaveAttribute('aria-current', 'step');

    // Step 2: weight bounds; a valid value clears the error.
    await booking.step(/Step 2: Parcel details/).click();
    await booking.weightInput.fill('25');
    await booking.weightInput.blur();
    await expect(page.getByText('Weight must be between 0.1 and 20 kg.')).toBeVisible();
    await booking.weightInput.fill('2.0');
    await expect(page.getByText('Weight must be between 0.1 and 20 kg.')).toHaveCount(0);

    // Confirm checks every step and jumps back to the first incomplete one.
    await booking.step(/Step 3: Review/).click();
    await expect(page.getByRole('region', { name: 'Route' }).getByText('Not filled').first()).toBeVisible();
    await booking.confirmButton.click();
    await expect(booking.step(/Step 1: Addresses/)).toHaveAttribute('aria-current', 'step');
    await expect(page.getByText('Some address details are missing')).toBeVisible();
  });

  test('A failed booking is retried with the same Idempotency-Key', async ({ authenticatedPage: page }) => {
    const backend = await mockSendBackend(page);
    backend.failNext.push(503);
    const booking = new BookingPage(page);
    await booking.goto();
    await booking.fillAddresses({ pickupAddress: 'No. 50, Galle Road, Colombo', pickupPhone: '077 123 4567', dropoffAddress: 'No. 100, Kandy Road, Colombo',
      recipientName: 'Ravi', recipientPhone: '071 987 6543' });
    await booking.fillParcel('1.5', 'LKR 875');
    await booking.review();
    await page.getByLabel(/no prohibited items/).check();
    await booking.confirmButton.click();
    await expect(page.getByRole('button', { name: /Retry booking/ })).toBeVisible();
    await page.getByRole('button', { name: /Retry booking/ }).click();
    await expect(page.getByRole('heading', { name: 'Pickup booked!' })).toBeVisible();
    expect(backend.bookings).toHaveLength(2);
    expect(backend.bookings[0]!.key).toBeTruthy();
    expect(backend.bookings[1]!.key).toBe(backend.bookings[0]!.key);
  });
});
