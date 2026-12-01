import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium, expect } from '@playwright/test';

const origin = 'http://localhost:5173';
const fixture = name => process.env['ZENTRO_BROWSER_' + name];
const gateway = fixture('GATEWAY');
const keycloak = fixture('KEYCLOAK');
const storage = fixture('STORAGE');
for (const endpoint of [gateway, keycloak, storage, fixture('RECEIVER')]) {
  assert.match(endpoint, /^http:\/\/(?:127\.0\.0\.1|localhost):\d+(?:\/.*)?$/);
}
const tracking = fixture('TRACKING');
const photo = {
  name: 'synthetic.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2L8AAAAASUVORK5CYII=', 'base64'),
};
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', 'localhost', '--port', '5173', '--strictPort'], {
  env: { ...process.env, VITE_API_BASE_URL: gateway, VITE_KEYCLOAK_URL: keycloak,
    VITE_KEYCLOAK_REALM: 'zentro', VITE_KEYCLOAK_CLIENT_ID: 'zentro-web' },
  stdio: 'ignore', windowsHide: true,
});
let browser;
let stage = 'frontend startup';
const check = (locator, options = {}) => expect(locator).toBeVisible({ timeout: 30000, ...options });
try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (vite.exitCode !== null) throw Error('isolated frontend port is unavailable');
    if (await fetch(origin + '/login').then(response => response.ok).catch(() => false)) {
      ready = true;
      break;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.ok(ready, 'isolated frontend started');
  browser = await chromium.launch({ channel: 'chrome' });
  async function signIn(role, path) {
    stage = role + ' sign-in';
    const context = await browser.newContext();
    const allowed = new Set([origin, gateway, keycloak, storage]);
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (!allowed.has(url.origin)) return route.abort();
      if (url.origin === keycloak && url.pathname.endsWith('/openid-connect/auth') && url.searchParams.has('kc_idp_hint')) {
        url.searchParams.delete('kc_idp_hint');
        return route.continue({ url: url.toString() });
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const login = new URL('/login', origin);
    login.searchParams.set('returnTo', path);
    if (role === 'MERCHANT') login.searchParams.set('mode', 'merchant');
    await page.goto(login.toString());
    await page.getByRole('button', { name: 'Continue with Google' }).click();
    await page.locator('#username').fill(fixture(role));
    await page.locator('#password').fill(fixture('PASSWORD'));
    await page.locator('#kc-login').click();
    await check(page.locator('.' + role.toLowerCase() + '-portal').first());
    await page.goto(origin + path);
    return page;
  }

  const customer = await signIn('CUSTOMER', '/customer/send');
  stage = 'customer parcel creation';
  await customer.locator('#pickupAddress').fill('No. 42, Flower Road, Colombo 07');
  await customer.locator('#pickupPhone').fill('077 123 4567');
  await customer.locator('#destinationType').selectOption('SAME_CITY');
  await customer.locator('#dropoffAddress').fill('No. 88, Havelock Road, Colombo 05');
  await customer.locator('#recipientName').fill('Browser Customer Recipient');
  await customer.locator('#recipientPhone').fill('071 987 6543');
  await customer.locator('#parcelSize').selectOption('MEDIUM');
  await customer.locator('#weightKg').fill('2');
  await check(customer.locator('.sd-fee-breakdown'));
  await customer.getByRole('button', { name: 'Review & see fee' }).click();
  await customer.getByRole('button', { name: 'Confirm delivery' }).click();
  await check(customer.locator('.sd-booked-ref-box'));
  const customerTracking = (await customer.locator('.sd-booked-ref-box').textContent())?.trim() ?? '';
  assert.match(customerTracking, /^ZT-/);
  await customer.context().close();

  const merchant = await signIn('MERCHANT', '/merchant/dashboard/webhooks');
  stage = 'merchant endpoint registration';
  await merchant.getByLabel('Endpoint URL').fill(fixture('RECEIVER'));
  await merchant.getByRole('button', { name: 'Register endpoint' }).click();
  await merchant.getByRole('button', { name: 'Hide signing secret' }).click();
  await merchant.getByRole('button', { name: 'Send test event' }).click();
  await check(merchant.getByText(/Verification:\s*Verified/));

  const courier = await signIn('COURIER', '/courier/profile');
  stage = 'courier profile';
  const initButton = courier.getByRole('button', { name: 'Initialize Courier Profile' });
  const detailsHeading = courier.getByRole('heading', { name: 'Your details' });
  await expect(initButton.or(detailsHeading)).toBeVisible({ timeout: 30000 });
  if (await initButton.isVisible()) await initButton.click();
  await check(detailsHeading);
  const dispatcher = await signIn('DISPATCHER', '/dispatcher/queue');
  stage = 'dispatcher assignment';
  await dispatcher.getByRole('button', { name: 'Assign ' + tracking }).click();
  const candidate = dispatcher.getByLabel('Courier');
  const option = candidate.locator('option').filter({ hasText: /Browser COURIER/i });
  await candidate.selectOption({ label: await option.textContent() });
  await dispatcher.getByRole('button', { name: 'Confirm assignment' }).click();
  await check(dispatcher.getByText('Delivery assigned successfully.'));

  stage = 'courier transitions';
  await courier.goto(origin + '/courier/deliveries/' + fixture('PARCEL'));
  await courier.getByRole('button', { name: 'Accept assignment', exact: true }).click();
  for (const status of ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY']) {
    await courier.getByRole('button', { name: 'Mark ' + status.replaceAll('_', ' '), exact: true }).click();
    await check(courier.getByText('Status updated to ' + status + '.', { exact: true }));
  }
  stage = 'proof upload';
  async function submitProof(recipient) {
    await courier.locator('[name="recipientName"]').fill(recipient);
    await courier.locator('[name="proofReference"]').fill('browser-proof');
    await courier.locator('[name="photo"]').setInputFiles(photo);
    await courier.getByRole('button', { name: 'Submit proof', exact: true }).click();
  }
  await submitProof('Uncorrected evidence');
  await courier.getByRole('button', { name: 'Check and retry' }).click();
  await check(courier.getByText(/pending dispatcher review/i).first());
  stage = 'dispatcher proof rejection';
  await dispatcher.goto(origin + '/dispatcher/proof-reviews');
  const review = dispatcher.locator('.proof-detail-card');
  await check(review.getByAltText('Delivery proof evidence'));
  await review.getByPlaceholder('Rejection reason (required if rejecting)').fill('Correct recipient');
  await review.getByRole('button', { name: 'Reject', exact: true }).click();
  await check(dispatcher.getByText('Proof rejected successfully.'));
  await courier.reload();
  await check(courier.getByText(/Proof rejected/).first());
  await submitProof('Corrected browser recipient');
  stage = 'dispatcher proof approval';
  await dispatcher.reload();
  await check(review.getByText('Corrected browser recipient'));
  await review.getByRole('button', { name: 'Approve', exact: true }).click();
  await check(dispatcher.getByText('Proof approved successfully.'));
  const publicPage = await browser.newPage();
  await publicPage.goto(origin + '/track/' + tracking);
  await check(publicPage.getByText(/Current status: delivered/i));

  stage = 'dispatcher payment';
  await dispatcher.goto(origin + '/dispatcher/reports/courier-earnings');
  await dispatcher.getByLabel('Rate in LKR').fill('125.50');
  await dispatcher.getByRole('button', { name: 'Save rate' }).click();
  await dispatcher.getByRole('checkbox', { name: 'Select ' + tracking, exact: true }).check();
  const reference = 'BROWSER-PAID-' + tracking;
  await dispatcher.getByLabel('Payment reference').fill(reference);
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Colombo' }).format(new Date());
  await dispatcher.getByLabel('Payment date').fill(date);
  await dispatcher.getByLabel('I confirm this payment has already been made.').check();
  await dispatcher.getByRole('button', { name: 'Record payout' }).click();
  await check(dispatcher.getByText('Manual payout recorded.'));
  await courier.goto(origin + '/courier/earnings');
  await check(courier.getByRole('row', { name: new RegExp('^' + tracking + '.*' + reference) }));
  await check(courier.getByRole('row', { name: new RegExp('^' + reference) }));
  let lastInboxJson = '';
  courier.on('response', async res => {
    if (res.url().includes('/api/v1/notifications?')) {
      lastInboxJson = `${res.status()} ${await res.text().catch(() => '')}`;
    }
  });
  await courier.goto(origin + '/courier/notifications');
  let payoutNoticeVisible = false;
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      await expect(courier.getByText('Courier payout recorded', { exact: true })).toBeVisible({ timeout: 5000 });
      payoutNoticeVisible = true;
      break;
    } catch {
      await courier.reload();
    }
  }
  if (!payoutNoticeVisible) {
    const historyText = await courier.locator('.zentro-inbox-history').textContent().catch(() => '');
    throw new Error(`Expected Courier payout recorded notification; page=${historyText} inbox=${lastInboxJson}`);
  }
  stage = 'merchant verification';
  await merchant.goto(origin + '/merchant/dashboard/orders');
  await check(merchant.getByText(tracking, { exact: true }));
  await check(merchant.getByText('Delivered', { exact: true }).last());
  await merchant.goto(origin + '/merchant/dashboard/webhooks');
  await merchant.getByRole('button', { name: 'Refresh history' }).click();
  await check(merchant.getByRole('row', { name: /parcel\.status\.updated.*SUCCEEDED/ }).first());
  async function timeRoute(page, path, label, marker) {
    const samples = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      let gatewayCalls = 0;
      const count = request => { if (new URL(request.url()).origin === gateway) gatewayCalls++; };
      page.on('request', count);
      try {
        const started = performance.now();
        await page.goto(origin + path, { waitUntil: 'commit' });
        await check(page.getByText(marker, { exact: true }).first());
        samples.push({ ms: Math.round(performance.now() - started), gatewayCalls });
      } finally {
        page.off('request', count);
      }
    }
    console.log(label + ' fixture route samples ' + JSON.stringify(samples));
  }
  stage = 'route timing';
  await timeRoute(courier, '/courier', 'Courier Today', tracking);
  await timeRoute(dispatcher, '/dispatcher/proof-reviews', 'Dispatcher proof reviews', 'Corrected browser recipient');
  await timeRoute(merchant, '/merchant/dashboard/orders', 'Merchant Orders', tracking);
  console.log('Browser verified assignment, proof review, delivery, tracking, earnings, payout, and merchant status.');
} catch (failure) {
  console.error('Browser delivery failed at ' + stage + ' (' + failure.name + '): ' + String(failure.message));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  vite.kill();
}
