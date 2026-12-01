import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:28179';
const timestamp = '2026-11-30T08:00:00Z';
const courier = '22222222-2222-4222-8222-222222222222';
const parcel = '11111111-1111-4111-8111-111111111111';
const totals = { today: 251, month: 251, total: 251, paid: 125.5, unpaid: 125.5, awaitingRate: 0 };
const holding = { parcelId: parcel, courierProfileId: courier, trackingReference: 'ZT-EARNING',
  completedAt: timestamp, amountLkr: 125.5, payoutId: 'synthetic' };
const payout = { id: 'synthetic', courierProfileId: courier, paymentReference: 'PAYMENT-FIXTURE',
  paidOn: '2026-11-30', amountLkr: 125.5, deliveryCount: 1, recordedBy: 'Fixture dispatcher' };
const endpoint = 'https://fixture.example.test/swiftdrop/delivery/verylongintegrationendpointpath';
const scenarios = [
  ['CUSTOMER', '/customer/history', 'ZT-HISTORY'],
  ['CUSTOMER', '/customer/notifications', 'Synthetic delivery notice'],
  ['COURIER', '/courier/earnings', 'PAYMENT-FIXTURE'],
  ['COURIER', '/courier/profile', 'Fixture zone'],
  ['COURIER', '/courier/history', 'ZT-EARNING'],
  ['DISPATCHER', '/dispatcher/reports/courier-earnings', 'PAYMENT-FIXTURE'],
  ['DISPATCHER', '/dispatcher/users', 'Fixture staff record'],
  ['MERCHANT', '/merchant/dashboard/webhooks', 'fixture-event'],
  ['MERCHANT', '/merchant/dashboard/orders', 'ORDER-FIXTURE'],
];
const selected = process.argv.length > 2 ? scenarios.filter(([, path]) => process.argv.includes(path)) : scenarios;
assert.ok(selected.length, 'Select at least one known portal path');
const screenshots = process.env.ZENTRO_LAYOUT_SCREENSHOTS;
if (screenshots) mkdirSync(screenshots, { recursive: true });

function response(path, role) {
  if (path.endsWith('/users/me')) return { id: courier, name: 'Fixture User', accountStatus: 'ACTIVE', merchantStatus: 'APPROVED' };
  if (path.endsWith('/parcels/mine')) return { items: [{ id: parcel, trackingRef: 'ZT-HISTORY', status: 'DELIVERED',
    createdAt: timestamp, deliveredAt: timestamp, originCity: 'Colombo', destinationCity: 'Kandy', priceLkr: 500 }] };
  if (path.endsWith('/courier/profile')) return { id: courier, name: 'Fixture user', phone: '+94770000000',
    userId: courier, active: true, assignedZone: 'Fixture zone', vehicleType: 'BICYCLE' };
  if (path.endsWith('/courier/deliveries')) return [];
  if (path === '/api/v1/admin/users') return [{ id: parcel, name: 'Fixture staff record', email: 'synthetic@fixture.test',
    phone: '+94770000000', roles: ['CUSTOMER'], accountStatus: 'ACTIVE', createdAt: timestamp }];
  if (path.endsWith('/merchant/orders')) return [{ id: parcel, trackingRef: 'ZT-ORDER', externalOrderRef: 'ORDER-FIXTURE',
    status: 'IN_TRANSIT', fee: 500, currency: 'LKR', estimatedDays: 2, createdAt: timestamp,
    sender: { name: 'Synthetic sender', phone: '+94770000000', city: 'Colombo', address: 'Fixture street' },
    recipient: { name: 'Synthetic recipient', phone: '+94770000001', city: 'Kandy', address: 'Fixture road' },
    parcel: { weightKg: 2, category: 'GENERAL', size: 'MEDIUM' } }];
  if (path.endsWith('/earnings')) return [holding, { ...holding, parcelId: '33333333-3333-4333-8333-333333333333',
    trackingReference: 'ZT-UNPAID', payoutId: null }];
  if (path.endsWith('/earnings/summary')) return role === 'COURIER'
    ? { totals, trend: [{ date: '2026-11-30', amountLkr: 125.5 }] } : totals;
  if (path.endsWith('/earnings/payouts')) return [payout];
  if (path.endsWith('/earnings/rate')) return { rate: { amountLkr: 125.5, configuredBy: 'Fixture dispatcher', effectiveAt: timestamp } };
  if (path.endsWith('/webhooks')) return { id: 'fixture', active: true, url: endpoint, secretPrefix: 'whsec_fixture',
    verificationStatus: 'VERIFIED', verificationAttemptedAt: timestamp, verificationHttpStatus: 200 };
  if (path.endsWith('/webhooks/deliveries')) return { items: [{ id: 'fixture', eventId: 'fixture-event',
    eventType: 'parcel.status.updated', status: 'SUCCEEDED', attempts: 1, createdAt: timestamp, responseStatus: 200 }],
  page: 0, size: 20, total: 1 };
  if (path.endsWith('/notifications')) return { items: [{ id: parcel, type: 'DELIVERED', title: 'Synthetic delivery notice',
    message: 'Your synthetic parcel reached the recipient.', occurredAt: timestamp, target: '/customer/history',
    parcelId: parcel, readAt: null }], unread: 1, total: 1, page: 0 };
  return null;
}

const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '28179', '--strictPort'], {
  env: { ...process.env, VITE_API_BASE_URL: origin, VITE_KEYCLOAK_URL: origin,
    VITE_KEYCLOAK_REALM: 'layout-fixture', VITE_KEYCLOAK_CLIENT_ID: 'layout-fixture' },
  stdio: 'ignore', windowsHide: true,
});
let browser;
let passed = 0;
try {
  let listening = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await fetch(origin + '/login').then(result => result.ok).catch(() => false)) {
      listening = true;
      break;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.ok(listening, 'Local layout fixture is listening');
  browser = await chromium.launch({ channel: 'chrome' });
  for (const [role, path, populatedText] of selected) {
    const context = await browser.newContext();
    try {
      await context.addInitScript(({ role, courier }) => {
        window.__E2E__ = true;
        sessionStorage.setItem('zentro.e2e-user', JSON.stringify({ expired: false, access_token: 'synthetic',
          profile: { sub: courier, name: 'Fixture User', realm_access: { roles: [role] } } }));
      }, { role, courier });
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (!url.pathname.startsWith('/api/') && url.pathname !== '/graphql') return route.continue();
        const data = response(url.pathname, role);
        return data !== null ? route.fulfill({ json: data }) : route.fulfill({ status: 404, json: { code: 'FIXTURE' } });
      });
      const page = await context.newPage();
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: theme });
        await page.goto(origin + path, { waitUntil: 'commit' });
        if (path === '/courier/history') {
          await page.getByRole('button', { name: 'View confirmed deliveries' }).click();
        }
        await page.getByText(populatedText, { exact: true }).first().waitFor({ timeout: 45000 });
        await page.locator('html[data-theme="' + theme + '"]').waitFor({ timeout: 10000 });
        if (path.endsWith('/courier-earnings')) {
          await page.getByRole('row', { name: /ZT-UNPAID/ }).getByRole('checkbox').check();
          await page.getByRole('heading', { name: 'Record a manual payout' }).waitFor();
        }
        if (path.endsWith('/users')) {
          await page.getByRole('button', { name: 'Edit user Fixture staff record' }).click();
          await page.getByRole('dialog', { name: 'Edit user' }).waitFor();
        }
        if (path.endsWith('/webhooks')) {
          await page.getByRole('button', { name: 'Rotate secret' }).click();
          await page.getByRole('dialog', { name: 'Rotate signing secret?' }).waitFor();
        }
        for (const width of [1440, 768, 390]) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          assert.ok(overflow <= 1, path + ' ' + theme + ' ' + width + 'px overflow: ' + overflow);
          if (path.endsWith('/webhooks') || path.endsWith('/users')) {
            const dialog = await page.getByRole('dialog').boundingBox();
            assert.ok(dialog && dialog.x >= 0 && dialog.x + dialog.width <= width);
          }
          if (screenshots && width === 390) {
            const name = path.slice(1).replaceAll('/', '-') + '-' + theme + '.png';
            await page.screenshot({ path: join(screenshots, name) });
          }
          passed++;
        }
        if (path.endsWith('/webhooks') || path.endsWith('/users')) {
          await page.keyboard.press('Escape');
          await page.getByRole('dialog').waitFor({state:'hidden'});
        }
      }
      console.log(role + ' ' + path + ': populated view fits light and dark at 1440, 768 and 390 px');
    } finally {
      await context.close();
    }
  }
  console.log(passed + ' populated layout checks passed');
} finally {
  if (browser) await browser.close();
  vite.kill();
}
