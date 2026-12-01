import { test, expect } from '../fixtures/auth.fixture';

test.describe('Customer Notifications and Profile E2E', () => {
  test('Notifications page: open an update, mark all as read', async ({ authenticatedPage: page }) => {
    let readAll = 0;
    const items = [{ id: 'n1', type: 'CUSTOMER_PARCEL_PICKED_UP', title: 'Parcel picked up', message: 'ZT-7K3QX9M2PA collected', parcelId: 'p1',
      target: '/customer/history', occurredAt: new Date().toISOString(), readAt: null }];
    await page.route('**/api/v1/notifications/read-all**', (route) => { readAll += 1; return route.fulfill({ status: 204, body: '' }); });
    await page.route('**/api/v1/notifications/*/read**', (route) => route.fulfill({ status: 204, body: '' }));
    await page.route(/\/api\/v1\/notifications(\?.*)?$/, (route) => route.fulfill({ json: { items, unread: 1, total: 1, page: 0 } }));
    await page.route('**/api/v1/parcels/mine**', (route) => route.fulfill({ json: { content: [], totalElements: 0, page: 1, size: 10, hasNext: false, totalFees: [] } }));
    // The bell's "View all" goes to the page.
    await page.goto('/customer');
    await page.getByRole('button', { name: /Notifications \(1 unread\)/ }).click();
    await page.getByRole('link', { name: /View all notifications/ }).click();
    await expect(page).toHaveURL(/\/customer\/notifications$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('All updates');
    await page.getByRole('button', { name: 'Mark all as read' }).click();
    await expect.poll(() => readAll).toBe(1);
    await page.getByRole('list', { name: /Notifications,/ }).getByRole('button', { name: /Parcel picked up/ }).click();
    await expect(page).toHaveURL(/\/customer\/history$/);
  });

  test('Profile: change name and phone; the header avatar follows', async ({ authenticatedPage: page }) => {
    const patches: unknown[] = [];
    await page.route('**/api/v1/notifications**', (route) => route.fulfill({ json: { items: [], unread: 0, total: 0, page: 0 } }));
    await page.route('**/api/v1/users/me', async (route) => {
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        patches.push(body);
        return route.fulfill({ json: { id: 'customer-e2e-id', email: 'customer@zentro.test', roles: ['CUSTOMER'], accountStatus: 'ACTIVE', ...body } });
      }
      return route.fulfill({ json: { id: 'customer-e2e-id', email: 'customer@zentro.test', name: 'Zentro Customer', phone: null, roles: ['CUSTOMER'], accountStatus: 'ACTIVE' } });
    });
    await page.goto('/customer');
    await page.getByRole('button', { name: 'User profile options' }).click();
    await page.getByRole('menuitem', { name: 'My profile' }).click();
    await expect(page.getByLabel('Full name')).toHaveValue('Zentro Customer', { timeout: 15000 });
    await expect(page.getByLabel('Email')).toBeDisabled();
    await page.getByLabel('Phone').fill('12345');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText(/Enter a Sri Lankan number/)).toBeVisible();
    await expect(page.getByLabel('Phone')).toBeFocused();
    await page.getByLabel('Full name').fill('Nadia Perera');
    await page.getByLabel('Phone').fill('0771234567');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Profile saved')).toBeVisible();
    expect(patches).toEqual([{ name: 'Nadia Perera', phone: '0771234567' }]);
    await expect(page.getByRole('button', { name: 'User profile options' })).toHaveText('NP');
  });
});
