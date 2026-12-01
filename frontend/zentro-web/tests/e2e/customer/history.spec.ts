import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/auth.fixture';

/** Test-only S2 /api/v1/parcels/mine items (CustomerParcelView). */
const parcel = (n: number, status: string) => ({
  id: `p${n}`, trackingRef: `ZT-HIST${String(n).padStart(6, '0')}`, status, fee: 1000 + n, currency: 'LKR', estimatedDays: 2,
  createdAt: '2026-11-29T07:39:00Z', destinationType: 'OTHER_DISTRICT', isExpress: false,
  sender: { name: 'S', phone: '0771234567', address: '42 Galle Road', city: 'Colombo 04' },
  recipient: { name: 'R', phone: '0719876543', address: 'x', city: n % 2 ? 'Kandy' : 'Galle' },
  parcel: { weightKg: 2, category: 'Documents', size: 'MEDIUM', description: null },
});
const ALL = Array.from({ length: 12 }, (_, index) => parcel(index + 1, index % 3 === 0 ? 'DELIVERED' : 'CREATED'));

async function mockParcels(page: Page, seen: URLSearchParams[]) {
  await page.route('**/api/v1/notifications**', (route) => route.fulfill({ json: { items: [], unread: 0, total: 0, page: 0 } }));
  await page.route('**/api/v1/parcels/mine**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    seen.push(params);
    const status = params.get('status') ?? 'ALL';
    const q = (params.get('q') ?? '').toLowerCase();
    const page_ = Number(params.get('page') ?? 1); const size = Number(params.get('size') ?? 10);
    const rows = ALL.filter((row) => (status === 'ALL' || row.status === status) && (!q || `${row.trackingRef} ${row.recipient.city}`.toLowerCase().includes(q)));
    return route.fulfill({ json: { content: rows.slice((page_ - 1) * size, page_ * size), totalElements: rows.length, page: page_, size, hasNext: page_ * size < rows.length, totalFees: [] } });
  });
}

test.describe('Customer History E2E', () => {
  test('filters, searches, paginates and opens tracking', async ({ authenticatedPage: page }) => {
    const seen: URLSearchParams[] = [];
    await mockParcels(page, seen);
    await page.goto('/customer/history');
    await expect(page.getByText('Showing 1–10 of 12 parcels')).toBeVisible({ timeout: 15000 });

    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Showing 11–12 of 12 parcels')).toBeVisible();
    await expect(page).toHaveURL(/page=2/);

    await page.getByRole('radio', { name: 'Delivered' }).click();
    await expect(page.getByText('Showing 1–4 of 4 parcels')).toBeVisible();
    await expect(page).toHaveURL(/status=delivered/);
    expect(seen.at(-1)?.get('status')).toBe('DELIVERED');

    await page.getByRole('searchbox', { name: 'Search tracking number or place' }).fill('Kandy');
    await expect(page).toHaveURL(/q=Kandy/);
    expect(seen.at(-1)?.get('q')).toBe('Kandy');

    await page.locator('tbody tr').first().click();
    await expect(page).toHaveURL(/\/customer\/track\/ZT-HIST/);
  });

  test('exports the loaded rows as CSV', async ({ authenticatedPage: page }) => {
    await mockParcels(page, []);
    await page.goto('/customer/history');
    await expect(page.getByText('Showing 1–10 of 12 parcels')).toBeVisible({ timeout: 15000 });
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export CSV/ }).click()]);
    expect(download.suggestedFilename()).toMatch(/^swiftdrop-shipments-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'));
    expect(text.replace(/^\uFEFF/, '').split('\r\n')).toHaveLength(11);
  });

  test('shows an error with Retry when S2 is unavailable', async ({ authenticatedPage: page }) => {
    let fail = true;
    await page.route('**/api/v1/notifications**', (route) => route.fulfill({ json: { items: [], unread: 0, total: 0, page: 0 } }));
    await page.route('**/api/v1/parcels/mine**', (route) => (fail ? route.fulfill({ status: 503, body: '' })
      : route.fulfill({ json: { content: ALL.slice(0, 1), totalElements: 1, page: 1, size: 10, hasNext: false, totalFees: [] } })));
    await page.goto('/customer/history');
    await expect(page.getByText("We couldn't load your shipments")).toBeVisible({ timeout: 15000 });
    fail = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText('Showing 1–1 of 1 parcel')).toBeVisible();
  });
});
