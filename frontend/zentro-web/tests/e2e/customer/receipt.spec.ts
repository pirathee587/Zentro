import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/auth.fixture';

/** Test-only S2 receipts and delivered parcels. */
const receipt = (trackingRef: string, amount: number, date: string) => ({
  id: `rc-${trackingRef}`, receiptNumber: `REC-${trackingRef.slice(-6)}`, parcelId: `11111111-1111-1111-1111-${trackingRef.slice(-12).replace(/\W/g, '0').padStart(12, '0')}`,
  trackingRef, amount, formattedAmount: '', currency: 'LKR', paymentStatus: 'Unknown', paymentMethod: 'Not recorded',
  downloadUrl: '', date, formattedDate: '', senderName: 'Zentro Customer', recipientName: 'Kasun Perera',
});
const RECEIPTS = [receipt('ZT-DELIVERED01', 1030, '2026-11-29T07:39:00Z'), receipt('ZT-DELIVERED02', 1630, '2026-11-28T04:32:00Z')];
const parcel = (trackingRef: string, city: string, fee: number) => ({
  id: trackingRef, trackingRef, status: 'DELIVERED', fee, currency: 'LKR', estimatedDays: 2, createdAt: '2026-11-29T07:39:00Z', destinationType: 'OTHER_DISTRICT', isExpress: false,
  sender: { name: 'Zentro Customer', phone: '0771234567', address: '42 Galle Road', city: 'Colombo 04' },
  recipient: { name: 'Kasun Perera', phone: '0719876543', address: 'x', city }, parcel: { weightKg: 5, category: 'Documents', size: 'MEDIUM', description: null },
});

async function mockReceipts(page: Page) {
  const seen = { pdf: [] as string[] };
  await page.route('**/api/v1/notifications**', (route) => route.fulfill({ json: { items: [], unread: 0, total: 0, page: 0 } }));
  await page.route('**/api/v1/parcels/mine**', (route) => route.fulfill({ json: { content: [parcel('ZT-DELIVERED01', 'Kandy', 1030), parcel('ZT-DELIVERED02', 'Jaffna', 1630)], totalElements: 2, page: 1, size: 50, hasNext: false, totalFees: [] } }));
  await page.route('**/api/v1/parcels/mine/receipts', (route) => route.fulfill({ json: RECEIPTS }));
  await page.route('**/api/v1/parcels/estimate', (route) => route.fulfill({ json: { fee: 1030, formattedFee: 'LKR 1,030', currency: 'LKR', estimatedDays: 2, breakdown: { baseFee: 450, weightFee: 290, distanceSurcharge: 290 } } }));
  await page.route('**/api/v1/parcels/*/receipt/pdf', (route) => {
    seen.pdf.push(route.request().headers().authorization ?? '');
    return route.fulfill({ body: Buffer.from('%PDF-1.4 e2e'), contentType: 'application/pdf' });
  });
  await page.route('**/api/v1/tracking/**', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/graphql', async (route) => {
    const { variables } = route.request().postDataJSON() as { variables?: { trackingRef?: string } };
    if (variables?.trackingRef === 'ZT-ONTHEWAY01') {
      return route.fulfill({ json: { data: { customerDelivery: { ...parcel('ZT-ONTHEWAY01', 'Galle', 900), status: 'IN_PROGRESS', rawStatus: 'IN_TRANSIT', category: 'Documents', size: 'MEDIUM', weightKg: 5, description: null,
        deliveredAt: null, estimatedDeliveryDate: null, failureReason: null, courier: null, events: [] } } } });
    }
    return route.fulfill({ json: { errors: [{ message: 'Not found', extensions: { classification: 'NOT_FOUND' } }] } });
  });
  return seen;
}
const paper = (page: Page) => page.getByRole('article', { name: /^Receipt REC-/ });

test.describe('Customer Receipts E2E', () => {
  test('Lists receipts and shows the receipt paper with its breakdown', async ({ authenticatedPage: page }) => {
    await mockReceipts(page);
    await page.goto('/customer/receipts');
    await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Total LKR 2,660 · 2 receipts')).toBeVisible();
    await expect(paper(page)).toContainText('SwiftDrop Parcel Delivery');
    await expect(paper(page)).toContainText('Base fee (Medium)');
    await expect(paper(page)).toContainText('Colombo 04');
    // No payment recorded by S2: no badge, and the amount is "Total", never "Total paid".
    await expect(paper(page)).not.toContainText('Payment not recorded');
    await expect(paper(page)).not.toContainText('Total paid');
    await expect(paper(page)).toContainText('TotalLKR 1,030');
  });

  test('Selecting another receipt updates the paper and the URL', async ({ authenticatedPage: page }) => {
    await mockReceipts(page);
    await page.goto('/customer/receipts');
    await page.getByRole('button', { name: /ZT-DELIVERED02/ }).click();
    await expect(paper(page)).toContainText('ZT-DELIVERED02');
    await expect(paper(page)).toContainText('Jaffna');
    await expect(page).toHaveURL(/ref=ZT-DELIVERED02/);
  });

  test('Downloads the official PDF with the customer token', async ({ authenticatedPage: page }) => {
    const seen = await mockReceipts(page);
    await page.goto('/customer/receipts?ref=ZT-DELIVERED01');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download PDF/ }).click()]);
    expect(download.suggestedFilename()).toBe('swiftdrop-receipt-ZT-DELIVERED01.pdf');
    expect(seen.pdf).toEqual(['Bearer mock-access-token-e2e']);
  });

  test('A parcel still on its way shows when its receipt will be ready, with a Track link', async ({ authenticatedPage: page }) => {
    await mockReceipts(page);
    await page.goto('/customer/receipts?ref=ZT-ONTHEWAY01');
    await expect(page.getByText("The receipt for ZT-ONTHEWAY01 isn't ready yet")).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('link', { name: 'Track parcel' })).toHaveAttribute('href', '/customer/track/ZT-ONTHEWAY01');
  });

  test('An unknown reference shows "no receipt" instead of another receipt', async ({ authenticatedPage: page }) => {
    await mockReceipts(page);
    await page.goto('/customer/receipts?ref=ZT-NONEXISTENT999');
    await expect(page.getByText('No receipt for "ZT-NONEXISTENT999"')).toBeVisible({ timeout: 15000 });
    await expect(paper(page)).toHaveCount(0);
  });
});
