import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/auth.fixture';

/** Test-only S4 `Delivery` fixture (customerDelivery). */
const delivery = (trackingRef: string, rawStatus: string) => ({
  id: trackingRef, trackingRef, status: rawStatus === 'DELIVERED' ? 'DELIVERED' : 'IN_PROGRESS', rawStatus, category: 'Documents',
  size: 'MEDIUM', description: null, weightKg: 5, destinationType: 'OTHER_DISTRICT', isExpress: false,
  sender: { name: 'Synthetic Sender', phone: '0771234567', address: '42 Galle Road', city: 'Colombo 04' },
  recipient: { name: 'Synthetic Recipient', phone: '0719876543', address: '15 Peradeniya Road', city: 'Kandy' },
  fee: 1030, currency: 'LKR', createdAt: '2026-11-29T07:39:00Z', deliveredAt: rawStatus === 'DELIVERED' ? '2026-12-01T05:00:00Z' : null,
  estimatedDeliveryDate: '2026-12-01T00:00:00Z', failureReason: null, courier: null,
  events: [
    { id: 'e1', status: 'CREATED', title: 'Created', description: null, occurredAt: '2026-11-29T07:39:00Z' },
    { id: 'e2', status: 'PICKED_UP', title: 'Picked up', description: null, occurredAt: '2026-11-29T07:48:00Z' },
    { id: 'e3', status: 'IN_TRANSIT', title: 'In transit', description: null, occurredAt: '2026-11-30T03:10:00Z' },
    ...(rawStatus === 'DELIVERED' ? [{ id: 'e4', status: 'DELIVERED', title: 'Delivered', description: null, occurredAt: '2026-12-01T05:00:00Z' }] : []),
  ],
});
const PARCELS: Record<string, ReturnType<typeof delivery>> = {
  'ZT-7K3QX9M2PA': delivery('ZT-7K3QX9M2PA', 'IN_TRANSIT'),
  'ZT-DELIVERED1': delivery('ZT-DELIVERED1', 'DELIVERED'),
};

async function mockBackend(page: Page) {
  await page.route('**/api/v1/notifications**', (route) => route.fulfill({ json: { items: [], unread: 0, total: 0, page: 0 } }));
  await page.route('**/api/v1/tracking/**', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/api/v1/parcels/mine**', (route) => route.fulfill({ json: { content: [], totalElements: 0, page: 1, size: 2, hasNext: false, totalFees: [] } }));
  await page.route('**/graphql', async (route) => {
    const { query, variables } = route.request().postDataJSON() as { query: string; variables: { trackingRef?: string } };
    const parcel = variables?.trackingRef ? PARCELS[variables.trackingRef] : undefined;
    if (query.includes('customerDelivery')) {
      return route.fulfill({ json: parcel ? { data: { customerDelivery: parcel } }
        : { errors: [{ message: 'Not found', extensions: { classification: 'NOT_FOUND' } }] } });
    }
    return route.fulfill({ json: { errors: [{ message: 'Unknown reference' }] } });
  });
}

test.describe('Delivery Tracking E2E', () => {
  test.beforeEach(async ({ authenticatedPage }) => { await mockBackend(authenticatedPage); });

  test('Direct tracking view via URL loads parcel timeline and status', async ({ authenticatedPage: page }) => {
    await page.goto('/customer/track/ZT-7K3QX9M2PA');
    await expect(page.getByRole('heading', { level: 2, name: 'ZT-7K3QX9M2PA' })).toBeVisible({ timeout: 15000 });
    const steps = page.getByRole('list', { name: 'Delivery progress' }).getByRole('listitem');
    await expect(steps).toHaveCount(5);
    await expect(page.locator('[aria-current="step"]')).toContainText('In transit');
    await expect(page.locator('.sw-route')).toContainText('Colombo 04');
    await expect(page.getByRole('heading', { name: 'Tracking history' })).toBeVisible();
    // History stays highlighted in the navigation while tracking.
    await expect(page.getByRole('navigation', { name: 'Customer Navigation' }).getByRole('link', { name: 'History' })).toHaveClass(/active/);
  });

  test('Searching for a tracking number updates view with parcel details', async ({ authenticatedPage: page }) => {
    await page.goto('/customer/track');
    await page.getByRole('textbox', { name: 'Tracking number' }).fill('zt-delivered1');
    await page.getByRole('button', { name: /Track parcel/ }).click();
    await expect(page).toHaveURL(/\/customer\/track\/ZT-DELIVERED1$/);
    await expect(page.getByRole('heading', { level: 2, name: 'ZT-DELIVERED1' })).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.sw-ref .sw-badge')).toHaveText('Delivered');
  });

  test('Tracking details persist on page reload', async ({ authenticatedPage: page }) => {
    await page.goto('/customer/track/ZT-7K3QX9M2PA');
    await expect(page.getByRole('heading', { level: 2, name: 'ZT-7K3QX9M2PA' })).toBeVisible({ timeout: 15000 });
    await page.reload();
    await expect(page.getByRole('heading', { level: 2, name: 'ZT-7K3QX9M2PA' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('list', { name: 'Delivery progress' })).toBeVisible();
  });

  test('Navbar search opens tracking with Ctrl+K', async ({ authenticatedPage: page }) => {
    await page.goto('/customer');
    const search = page.getByRole('textbox', { name: 'Track a parcel' });
    await expect(search).toBeVisible({ timeout: 15000 });
    await page.keyboard.press('Control+k');
    await expect(search).toBeFocused();
    await page.keyboard.type('zt-7k3qx9m2pa');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/customer\/track\/ZT-7K3QX9M2PA$/);
  });

  test('Searching an invalid tracking number displays not found state', async ({ authenticatedPage: page }) => {
    await page.goto('/customer/track');
    await page.getByRole('textbox', { name: 'Tracking number' }).fill('ZT-NONEXISTENT9');
    await page.getByRole('button', { name: /Track parcel/ }).click();
    await expect(page.getByText('No parcel found for "ZT-NONEXISTENT9"')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Public tracking', () => {
  test('Public tracking route /track/:trackingNumber works without login', async ({ page }) => {
    await page.addInitScript(() => { (window as unknown as { __E2E__?: boolean }).__E2E__ = true; });
    // The public page queries S4 publicTracking over GraphQL (no customer token).
    await page.route('**/graphql', (route) => route.fulfill({ json: { data: { publicTracking: {
      trackingRef: 'ZTR-ABCDEFG234', status: 'IN_TRANSIT', category: 'Documents', size: 'SMALL', description: null,
      originCity: 'Colombo', destinationCity: 'Kandy', estimatedDays: 2, estimatedDeliveryDate: null, createdAt: '2026-11-29T07:39:00Z',
      deliveredAt: null, failureReason: null,
      events: [{ id: 'e1', title: 'Created', description: null, occurredAt: '2026-11-29T07:39:00Z', status: 'CREATED' },
        { id: 'e2', title: 'In transit', description: null, occurredAt: '2026-11-30T03:10:00Z', status: 'IN_TRANSIT' }],
    } } } }));
    await page.goto('/track/ZTR-ABCDEFG234');
    await expect(page.getByText('ZTR-ABCDEFG234').first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Kandy').first()).toBeVisible();
    // Public tracking never shows the customer portal navigation.
    await expect(page.getByRole('navigation', { name: 'Customer Navigation' })).toHaveCount(0);
  });
});
