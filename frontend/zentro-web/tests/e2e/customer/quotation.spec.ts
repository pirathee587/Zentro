import { test, expect } from '../fixtures/auth.fixture';
import { BookingPage } from '../pages/BookingPage';
import { mockSendBackend } from './sendMocks';

test.describe('Customer Quotation & Pricing E2E', () => {
  test('The S2 fee updates as the weight changes', async ({ authenticatedPage: page }) => {
    const backend = await mockSendBackend(page);
    const booking = new BookingPage(page);
    await booking.goto();
    await booking.step(/Step 2: Parcel details/).click();
    await expect(booking.feeSummary).toContainText('—');
    await booking.weightInput.fill('1');
    await expect(booking.feeSummary).toContainText('LKR 840');
    await expect(booking.feeSummary).toContainText('Base fee');
    await booking.weightInput.fill('4');
    await expect(booking.feeSummary).toContainText('LKR 1,050');
    await expect(booking.feeSummary).toContainText('Weight charge');
    // Typing is debounced: no request per keystroke.
    expect(backend.estimates.map((body) => body.weightKg)).toEqual([1, 4]);
  });

  test('Same city drops the distance surcharge; another district adds it', async ({ authenticatedPage: page }) => {
    const backend = await mockSendBackend(page);
    const booking = new BookingPage(page);
    await booking.goto();
    await booking.step(/Step 2: Parcel details/).click();
    await booking.weightInput.fill('2');
    await expect(booking.feeSummary).toContainText('LKR 260');
    await expect(booking.feeSummary).toContainText('2 days');
    await booking.destinationSelect.selectOption('SAME_CITY');
    await expect(booking.feeSummary).toContainText('LKR 650');
    await expect(booking.feeSummary).toContainText('1 day');
    expect(backend.estimates.at(-1)).toMatchObject({ destinationType: 'SAME_CITY', weightKg: 2, parcelSize: 'MEDIUM' });
  });

  test('Booking waits for a valid weight and quote', async ({ authenticatedPage: page }) => {
    const backend = await mockSendBackend(page);
    const booking = new BookingPage(page);
    await booking.goto('?size=SMALL&weight=1.5&destination=SAME_CITY');
    await booking.step(/Step 2: Parcel details/).click();
    await expect(page.getByRole('radio', { name: /Small/ })).toHaveAttribute('aria-checked', 'true');
    await expect(booking.weightInput).toHaveValue('1.5');
    await expect(booking.feeSummary).toContainText('LKR 625');
    await booking.weightInput.fill('');
    await expect(booking.feeSummary).not.toContainText('LKR 625');
    await booking.reviewButton.click();
    await expect(page.getByText('Weight must be between 0.1 and 20 kg.')).toBeVisible();
    await expect(booking.weightInput).toBeFocused();
    expect(backend.bookings).toHaveLength(0);
  });
});
