/**
 * Design parity: the customer portal vs docs/design/swiftdrop-customer-portal.html (the approved design).
 *
 * For every theme (light/dark) and viewport (1440×900, 390×844) it
 *   1. screenshots the design and the app side by side and attaches both to the report, and
 *   2. asserts that key computed styles are identical, so parity is checked, not only eyeballed.
 * API responses are mocked with the test-only fixtures below; no backend is needed.
 *
 * Phase 1 covers the shell: header, notifications dropdown, account dropdown and the mobile menu.
 * Later phases add one block per page.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { setupCustomerAuth } from './fixtures/auth.fixture';

const DESIGN_HTML = readFileSync(path.resolve(process.cwd(), '../../docs/design/swiftdrop-customer-portal.html'));
/** Served from the app's origin so the design can load the project's bundled webfont (see openDesign). */
const DESIGN_PATH = '/__design/swiftdrop-customer-portal.html';
const FONT_WEIGHTS = ['400', '500', '600', '700'];

const USER = { id: 'parity-customer', name: 'Piratheepan Jeyakumaran', email: 'customer@swiftdrop.test', roles: ['CUSTOMER'] };

/** Mirrors the design's demo notifications (test fixture only). */
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const NOTIFICATIONS = {
  items: [
    { id: '1', type: 'CUSTOMER_PARCEL_OUT_FOR_DELIVERY', title: 'Parcel out for delivery', message: 'ZT-HEQ0XFH79H is on its way to Kandy', parcelId: 'p1', target: '/customer/track/ZT-HEQ0XFH79H', occurredAt: minutesAgo(5), readAt: null },
    { id: '2', type: 'CUSTOMER_PARCEL_PICKED_UP', title: 'Parcel picked up', message: 'ZT-HEQ0XFH79H collected by Pushpanesan P.', parcelId: 'p1', target: '/customer/track/ZT-HEQ0XFH79H', occurredAt: minutesAgo(6), readAt: null },
    { id: '3', type: 'CUSTOMER_PARCEL_IN_TRANSIT', title: 'Parcel in transit', message: 'ZT-TSS9BHJ6AX left Colombo hub', parcelId: 'p2', target: '/customer/track/ZT-TSS9BHJ6AX', occurredAt: minutesAgo(60 * 30), readAt: null },
    { id: '4', type: 'CUSTOMER_PARCEL_CREATED', title: 'Booking confirmed', message: 'ZT-HEQ0XFH79H · receipt ready', parcelId: 'p1', target: '/customer/receipts', occurredAt: minutesAgo(60 * 50), readAt: minutesAgo(60) },
    { id: '5', type: 'CUSTOMER_PARCEL_IN_TRANSIT', title: 'Parcel in transit', message: 'ZT-TSS9BHJ6AX left Colombo hub', parcelId: 'p2', target: '/customer/track/ZT-TSS9BHJ6AX', occurredAt: minutesAgo(60 * 52), readAt: minutesAgo(60) },
  ],
  unread: 3, total: 5, page: 0,
};

async function mockApi(page: Page) {
  await setupCustomerAuth(page, USER);
  await page.addInitScript(() => { (window as unknown as { __E2E__?: boolean }).__E2E__ = true; });
  await page.route('**/api/v1/notifications/events**', (route) => route.fulfill({ status: 503, body: '' }));
  await page.route(/\/api\/v1\/notifications(\?.*)?$/, (route) => route.fulfill({ json: NOTIFICATIONS }));
  await page.route('**/graphql', async (route) => {
    const query = (route.request().postDataJSON() as { query: string }).query;
    if (query.includes('dashboardFeeEstimate')) return route.fulfill({ json: { data: { dashboardFeeEstimate: FEE } } });
    if (query.includes('customerDelivery')) return route.fulfill({ json: { data: { customerDelivery: LIVE } } });
    if (query.includes('customerDashboardSummary')) {
      return route.fulfill({ json: { data: { customerDashboardSummary: SUMMARY, customerLiveDelivery: LIVE, myDeliveries: { items: DELIVERIES.slice(0, 4) } } } });
    }
    return route.fulfill({ json: { data: null } });
  });
  await page.route('**/api/v1/parcels/mine**', (route) => {
    const size = Number(new URL(route.request().url()).searchParams.get('size') ?? 10);
    return route.fulfill({ json: { content: MINE.slice(0, size), totalElements: MINE.length, page: 1, size, hasNext: false, totalFees: [] } });
  });
}

/* ---- Test fixtures mirroring the design's demo data (times are Asia/Colombo, i.e. UTC+5:30) ---- */
const party = (city: string) => ({ name: 'Recipient', phone: '0710000000', address: `${city} address`, city });
const SENDER = { name: 'Piratheepan Jeyakumaran', phone: '0771234567', address: '42 Galle Road', city: 'Colombo 04' };
const EVENTS = [
  { id: 'e1', status: 'CREATED', title: 'Created', description: null, occurredAt: '2026-11-29T07:39:00Z' },
  { id: 'e2', status: 'PICKED_UP', title: 'Picked up', description: null, occurredAt: '2026-11-29T07:48:00Z' },
  { id: 'e3', status: 'IN_TRANSIT', title: 'In transit', description: null, occurredAt: '2026-11-30T03:10:00Z' },
  { id: 'e4', status: 'OUT_FOR_DELIVERY', title: 'Out for delivery', description: null, occurredAt: '2026-11-30T07:49:00Z' },
];
const gql = (ref: string, city: string, rawStatus: string, fee: number, size = 'LARGE', kg = 6, events: unknown[] = []) => ({
  id: ref, trackingRef: ref, status: rawStatus === 'CREATED' ? 'CREATED' : 'IN_PROGRESS', rawStatus, category: 'Documents', size, description: null,
  weightKg: kg, destinationType: 'OTHER_DISTRICT', isExpress: false, sender: SENDER, recipient: party(city), fee, currency: 'LKR',
  createdAt: '2026-11-29T07:39:00Z', deliveredAt: null, estimatedDeliveryDate: '2026-12-01T00:00:00Z', failureReason: null, courier: null, events,
});
const LIVE = { ...gql('ZT-HEQ0XFH79H', 'Kandy', 'OUT_FOR_DELIVERY', 1030, 'MEDIUM', 5, EVENTS),
  courier: { name: 'Pushpanesan Pavithan', phone: '+94770000000', vehicle: 'Motorcycle', zone: 'Colombo Central', assignmentStatus: 'ACCEPTED', assignedAt: null, respondedAt: null } };
const DELIVERIES = [LIVE, gql('ZT-TSS9BHJ6AX', 'Jaffna', 'IN_TRANSIT', 1630, 'LARGE', 8), gql('ZT-CDVTPGEH1K', 'Galle', 'CREATED', 1630), gql('ZT-WF62C63W96', 'Matara', 'CREATED', 1630, 'LARGE', 7)];
const SUMMARY = { activeCount: 6, deliveredCount: 0, awaitingPickupCount: 4, failedCount: 0, inTransitCount: 2, totalParcels: 6,
  monthlyFees: [{ currency: 'LKR', amount: 8700 }], totalFees: [{ currency: 'LKR', amount: 8700 }] };
const FEE = { fee: 1072, formattedFee: 'LKR 1,072', currency: 'LKR', estimatedDays: 2, breakdown: { baseFee: 650, weightFee: 116, distanceSurcharge: 306, expressFee: 0 } };
const mine = (ref: string, city: string, status: string, fee: number, size: string, kg: number, createdAt: string) => ({
  id: ref, trackingRef: ref, status, fee, currency: 'LKR', estimatedDays: 2, createdAt, destinationType: 'OTHER_DISTRICT', isExpress: false,
  sender: SENDER, recipient: party(city), parcel: { weightKg: kg, category: 'Documents', size, description: null } });
const MINE = [
  mine('ZT-HEQ0XFH79H', 'Kandy', 'OUT_FOR_DELIVERY', 1030, 'MEDIUM', 5, '2026-11-29T07:39:00Z'),
  mine('ZT-TSS9BHJ6AX', 'Jaffna', 'IN_TRANSIT', 1630, 'LARGE', 8, '2026-11-28T04:32:00Z'),
  mine('ZT-CDVTPGEH1K', 'Galle', 'CREATED', 1630, 'LARGE', 6, '2026-11-28T04:00:00Z'),
  mine('ZT-WF62C63W96', 'Matara', 'CREATED', 1630, 'LARGE', 7, '2026-11-27T12:15:00Z'),
  mine('ZT-K7MA20QP4L', 'Dehiwala', 'CREATED', 1150, 'SMALL', 0.8, '2026-11-26T05:50:00Z'),
  mine('ZT-PQ81LZ3N0D', 'Negombo', 'CREATED', 1630, 'MEDIUM', 2, '2026-11-25T10:35:00Z'),
];

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => window.localStorage.setItem('swiftdrop-theme', value), theme);
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
}

const fontsReady = (page: Page) => page.evaluate(async (weights) => {
  await Promise.all(weights.map((weight) => document.fonts.load(`${weight} 16px "Plus Jakarta Sans"`)));
  await document.fonts.ready;
}, FONT_WEIGHTS);

/**
 * The design names "Plus Jakarta Sans" but ships no @font-face, so a browser would render whatever local copy
 * (or fallback) it has. Load the same @fontsource files the app bundles, so both sides render the project font.
 */
async function openDesign(page: Page, theme: 'light' | 'dark', hash = 'dashboard') {
  await setTheme(page, theme);
  await page.route(`**${DESIGN_PATH}`, (route) => route.fulfill({ body: DESIGN_HTML, contentType: 'text/html; charset=utf-8' }));
  await page.goto(`${DESIGN_PATH}#${hash}`);
  await page.addStyleTag({ content: FONT_WEIGHTS.map((weight) => `@import url('/node_modules/@fontsource/plus-jakarta-sans/${weight}.css');`).join('\n') });
  await expect(page.locator('.nav')).toBeVisible();
  await fontsReady(page);
}

async function openApp(page: Page, theme: 'light' | 'dark', route = '/customer', setup?: (page: Page) => Promise<void>) {
  await setTheme(page, theme);
  await mockApi(page);
  await setup?.(page);
  await page.goto(route);
  await expect(page.locator('.sw-nav')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Notifications (3 unread)' })).toBeVisible({ timeout: 15000 });
  await fontsReady(page);
}

/** Computed styles that must match between the design selector and the app selector. */
async function styles(page: Page, selector: string, props: string[]) {
  return page.locator(selector).first().evaluate((element, names) => {
    const computed = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return { ...Object.fromEntries(names.map((name) => [name, computed.getPropertyValue(name)])), width: Math.round(box.width), height: Math.round(box.height) };
  }, props);
}

/** Drops measured keys whose value legitimately depends on content (e.g. a longer name). */
const omit = <T extends Record<string, unknown>>(value: T, ...keys: string[]) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

/** Attached to the HTML report, and also written to test-results/design-parity/ for the PR. */
async function attach(testInfo: TestInfo, name: string, design: Buffer, app: Buffer) {
  await testInfo.attach(`${name} — design`, { body: design, contentType: 'image/png' });
  await testInfo.attach(`${name} — app`, { body: app, contentType: 'image/png' });
  const dir = path.resolve(process.cwd(), 'test-results/design-parity');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${name}-design.png`), design);
  writeFileSync(path.join(dir, `${name}-app.png`), app);
}

const VIEWPORTS = [{ name: 'desktop', width: 1440, height: 900 }, { name: 'mobile', width: 390, height: 844 }] as const;
const THEMES = ['light', 'dark'] as const;

const NAV_PROPS = ['background-color', 'border-bottom-color', 'border-bottom-width', 'position'];
const BRAND_PROPS = ['font-size', 'font-weight', 'letter-spacing', 'color'];
const LINK_PROPS = ['background-color', 'color', 'border-radius', 'padding-top', 'padding-left', 'font-size', 'font-weight', 'box-shadow'];
const BOX_PROPS = ['background-color', 'border-top-color', 'border-top-left-radius'];
const POP_PROPS = ['background-color', 'border-top-color', 'border-top-left-radius', 'box-shadow'];

for (const theme of THEMES) {
  for (const viewport of VIEWPORTS) {
    test.describe(`shell · ${theme} · ${viewport.name}`, () => {
      test.use({ viewport: { width: viewport.width, height: viewport.height } });

      test('header matches the design', async ({ browser }, testInfo) => {
        const design = await browser.newPage({ viewport });
        const app = await browser.newPage({ viewport });
        await openDesign(design, theme);
        await openApp(app, theme);

        expect(await styles(app, '.sw-nav', NAV_PROPS)).toEqual(await styles(design, '.nav', NAV_PROPS));
        expect(await styles(app, '.sw-brand', BRAND_PROPS)).toEqual(await styles(design, '.brand', BRAND_PROPS));
        expect(await styles(app, '.sw-avatar', BOX_PROPS)).toEqual(await styles(design, '#profBtn', BOX_PROPS));
        expect(await styles(app, '.sw-theme-btn', BOX_PROPS)).toEqual(await styles(design, '#themeBtn', BOX_PROPS));
        if (viewport.name === 'desktop') {
          expect(await styles(app, '.sw-links a.active', LINK_PROPS)).toEqual(await styles(design, '.links a.active', LINK_PROPS));
          expect(await styles(app, '.sw-cmd', BOX_PROPS)).toEqual(await styles(design, '.cmd', BOX_PROPS));
        }

        await attach(testInfo, `header-${theme}-${viewport.name}`,
          await design.locator('.nav').screenshot({ animations: 'disabled' }),
          await app.locator('.sw-nav').screenshot({ animations: 'disabled' }));
        await attach(testInfo, `shell-${theme}-${viewport.name}`,
          await design.screenshot({ animations: 'disabled' }),
          await app.screenshot({ animations: 'disabled' }));
        await design.close(); await app.close();
      });

      test('notifications dropdown matches the design', async ({ browser }, testInfo) => {
        const design = await browser.newPage({ viewport });
        const app = await browser.newPage({ viewport });
        await openDesign(design, theme);
        await openApp(app, theme);
        await design.locator('#bellBtn').click();
        await app.getByRole('button', { name: 'Notifications (3 unread)' }).click();
        await expect(design.locator('#notifPop.open')).toBeVisible();
        await expect(app.locator('.sw-notif-pop.open')).toBeVisible();
        await app.waitForTimeout(250); await design.waitForTimeout(250); // open transition

        // Height follows the number/length of messages, which differ from the design's demo text.
        expect(omit(await styles(app, '.sw-notif-pop', POP_PROPS), 'height')).toEqual(omit(await styles(design, '#notifPop', POP_PROPS), 'height'));
        expect(await app.locator('.sw-n-item').count()).toBe(5);
        const row = ['background-color', 'border-top-left-radius', 'padding-top', 'column-gap'];
        // The first row has the same title and message on both sides, so its size must match exactly too.
        expect(await styles(app, '.sw-n-item.unread', row)).toEqual(await styles(design, '#notifList li.unread', row));

        await attach(testInfo, `notifications-${theme}-${viewport.name}`,
          await design.screenshot({ animations: 'disabled' }), await app.screenshot({ animations: 'disabled' }));
        await design.close(); await app.close();
      });

      test('account dropdown matches the design', async ({ browser }, testInfo) => {
        const design = await browser.newPage({ viewport });
        const app = await browser.newPage({ viewport });
        await openDesign(design, theme);
        await openApp(app, theme);
        await design.locator('#profBtn').click();
        await app.getByRole('button', { name: 'User profile options' }).click();
        await expect(app.locator('.sw-prof-pop.open')).toBeVisible();
        await app.waitForTimeout(250); await design.waitForTimeout(250);

        // Height differs by design: Saved addresses / Notification settings are hidden (no backend endpoints).
        expect(omit(await styles(app, '.sw-prof-pop', POP_PROPS), 'height')).toEqual(omit(await styles(design, '#profPop', POP_PROPS), 'height'));
        expect(await styles(app, '.sw-prof-pop .sw-mi', ['font-size', 'font-weight', 'padding-top', 'border-top-left-radius', 'height']))
          .toEqual(await styles(design, '#profPop .mi', ['font-size', 'font-weight', 'padding-top', 'border-top-left-radius', 'height']));

        await attach(testInfo, `account-${theme}-${viewport.name}`,
          await design.screenshot({ animations: 'disabled' }), await app.screenshot({ animations: 'disabled' }));
        await design.close(); await app.close();
      });

      if (viewport.name === 'mobile') {
        test('hamburger menu matches the design', async ({ browser }, testInfo) => {
          const design = await browser.newPage({ viewport });
          const app = await browser.newPage({ viewport });
          await openDesign(design, theme);
          await openApp(app, theme);
          await design.locator('#menuBtn').click();
          await app.getByRole('button', { name: 'Open menu' }).click();
          await expect(app.locator('.sw-links.mobile')).toBeVisible();

          expect(await styles(app, '.sw-links.mobile', ['background-color', 'border-top-left-radius', 'flex-direction', 'box-shadow']))
            .toEqual(await styles(design, '.links.mobile', ['background-color', 'border-top-left-radius', 'flex-direction', 'box-shadow']));

          await attach(testInfo, `mobile-menu-${theme}`,
            await design.screenshot({ animations: 'disabled' }), await app.screenshot({ animations: 'disabled' }));
          await design.close(); await app.close();
        });
      }
    });
  }
}

/* ---------------- Phase 2: Dashboard, Track, History ---------------- */
const CARD = ['background-color', 'border-top-left-radius', 'border-top-color', 'box-shadow'];
const TEXT = ['font-size', 'font-weight', 'letter-spacing', 'color'];

/** Same computed styles for the app selector and the design selector. Size is compared only when `size` is set. */
async function expectSame(app: Page, appSelector: string, design: Page, designSelector: string, props: string[], size: 'both' | 'width' | 'none' = 'none') {
  const drop = size === 'both' ? [] : size === 'width' ? ['height'] : ['width', 'height'];
  expect(omit(await styles(app, appSelector, props), ...drop), `${appSelector} vs ${designSelector}`)
    .toEqual(omit(await styles(design, designSelector, props), ...drop));
}

async function pageShots(browser: import('@playwright/test').Browser, viewport: { width: number; height: number }, theme: 'light' | 'dark',
  hash: string, route: string, ready: (app: Page) => Promise<void>, setup?: (app: Page) => Promise<void>) {
  const design = await browser.newPage({ viewport });
  const app = await browser.newPage({ viewport });
  await openDesign(design, theme, hash);
  await openApp(app, theme, route, setup);
  await ready(app);
  await design.waitForTimeout(450); await app.waitForTimeout(450); // page entry animation
  return { design, app };
}

for (const theme of THEMES) {
  for (const viewport of VIEWPORTS) {
    test.describe(`pages · ${theme} · ${viewport.name}`, () => {
      test('dashboard matches the design', async ({ browser }, testInfo) => {
        const { design, app } = await pageShots(browser, viewport, theme, 'dashboard', '/customer',
          async (page) => { await expect(page.getByText('Pushpanesan Pavithan')).toBeVisible(); await expect(page.getByText('LKR 1,072')).toBeVisible(); });
        const d = '#p-dashboard', a = '.sw-page';
        await expectSame(app, `${a} .sw-h1`, design, `${d} h1`, TEXT, 'both');
        await expectSame(app, `${a} .sw-kpi.sw-hero`, design, `${d} .kpi.hero`, [...CARD, 'background-image', 'padding-top', 'padding-left'], 'both');
        await expectSame(app, `${a} .sw-kpi:not(.sw-hero)`, design, `${d} .kpi:not(.hero)`, CARD, 'both');
        await expectSame(app, `${a} .sw-kpi-v`, design, `${d} .kpi-v`, TEXT);
        await expectSame(app, `${a} .sw-c8`, design, `${d} .card.c8`, CARD, 'width');
        await expectSame(app, `${a} .sw-c4`, design, `${d} .card.c4`, CARD, 'width');
        await expectSame(app, `${a} .sw-ref h2`, design, `${d} .ref h2`, TEXT, 'both');
        await expectSame(app, `${a} .sw-steps`, design, `${d} .steps`, ['margin-top'], 'both');
        await expectSame(app, `${a} .sw-step.cur .sw-node`, design, `${d} .step.cur .node`, ['border-top-color', 'box-shadow', 'background-color'], 'both');
        await expectSame(app, `${a} .sw-foot`, design, `${d} .foot`, ['background-color', 'padding-top', 'border-top-color'], 'both');
        await expectSame(app, `${a} .sw-fee-row.total`, design, `${d} .fee-row.total`, TEXT, 'both');
        await expectSame(app, `${a} .sw-table th`, design, `${d} th`, [...TEXT, 'padding-left', 'text-transform'], 'both');
        await expectSame(app, `${a} .sw-table th.sw-r`, design, `${d} th.r`, ['text-align']);
        await attach(testInfo, `dashboard-${theme}-${viewport.name}`,
          await design.screenshot({ fullPage: true, animations: 'disabled' }), await app.screenshot({ fullPage: true, animations: 'disabled' }));
        await design.close(); await app.close();
      });

      test('history matches the design', async ({ browser }, testInfo) => {
        const { design, app } = await pageShots(browser, viewport, theme, 'history', '/customer/history',
          async (page) => { await expect(page.getByText('Showing 1–6 of 6 parcels')).toBeVisible(); });
        const d = '#p-history', a = '.sw-page';
        await expectSame(app, `${a} .sw-h1`, design, `${d} h1`, TEXT, 'both');
        await expectSame(app, `${a} .sw-pills`, design, `${d} .pills`, ['background-color', 'border-top-left-radius', 'padding-top']);
        await expectSame(app, `${a} .sw-pills [aria-checked="true"]`, design, `${d} .pills .on`, ['background-color', 'color', 'box-shadow', 'font-size']);
        await expectSame(app, `${a} .sw-table td`, design, `${d} td`, ['padding-top', 'padding-left', 'font-size', 'border-bottom-color']);
        await expectSame(app, `${a} .sw-tbl-foot`, design, `${d} .tbl-foot`, ['padding-top', 'font-size', 'border-top-color']);
        expect(await app.locator(`${a} tbody tr`).count()).toBe(6);
        await attach(testInfo, `history-${theme}-${viewport.name}`,
          await design.screenshot({ fullPage: true, animations: 'disabled' }), await app.screenshot({ fullPage: true, animations: 'disabled' }));
        await design.close(); await app.close();
      });

      test('track matches the design', async ({ browser }, testInfo) => {
        const { design, app } = await pageShots(browser, viewport, theme, 'track?ref=ZT-HEQ0XFH79H', '/customer/track/ZT-HEQ0XFH79H',
          async (page) => { await expect(page.getByRole('heading', { name: 'Tracking history' })).toBeVisible(); });
        const d = '#p-track', a = '.sw-page';
        await expectSame(app, `${a} .sw-h1`, design, `${d} h1`, TEXT, 'both');
        await expectSame(app, `${a} form[role="search"]`, design, '#trackForm', ['border-top-left-radius', 'padding-top', 'max-width'], 'both');
        await expectSame(app, `${a} .sw-ref h2`, design, `${d} .ref h2`, TEXT, 'both');
        await expectSame(app, `${a} .sw-tl li`, design, `${d} .tl li`, ['padding-top', 'column-gap']);
        expect(await app.locator(`${a} .sw-tl li`).count()).toBe(4);
        await attach(testInfo, `track-${theme}-${viewport.name}`,
          await design.screenshot({ fullPage: true, animations: 'disabled' }), await app.screenshot({ fullPage: true, animations: 'disabled' }));
        await design.close(); await app.close();
      });
    });
  }
}

/* ---------------- Phase 3: Send parcel ---------------- */
/** S2 booking response for the parity run (test fixture only). */
const BOOKED = { trackingRef: 'ZT-NEWPARCEL1', status: 'CREATED', fee: 1072, currency: 'LKR', estimatedDays: 2, createdAt: '2026-12-01T05:00:00Z',
  sender: { name: SENDER.name, phone: '077 123 4567', address: '42 Galle Road, Colombo 04' },
  recipient: { name: 'Kasun Perera', phone: '071 987 6543', address: '15 Peradeniya Road, Kandy' }, parcel: { weightKg: 2, category: 'Documents', size: 'MEDIUM' } };

async function openSend(browser: import('@playwright/test').Browser, viewport: { width: number; height: number }, theme: 'light' | 'dark') {
  const { design, app } = await pageShots(browser, viewport, theme, 'send', '/customer/send', async (page) => {
    await page.route('**/api/v1/parcels/estimate', (route) => route.fulfill({ json: FEE }));
    await page.route(/\/api\/v1\/parcels$/, (route) => route.fulfill({ status: 201, json: BOOKED }));
    await expect(page.getByRole('heading', { level: 1 })).toContainText('doorstep pickup');
  });
  // The design opens with demo pickup values; enter the same ones in the app (the contact name comes from the account).
  await app.getByLabel('Pickup address').fill('42 Galle Road, Colombo 04');
  await app.getByLabel('Contact phone').fill('077 123 4567');
  return { design, app };
}

/** Full-page shot from the top (moving focus between steps can scroll the window). */
async function shot(page: Page) {
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
  return page.screenshot({ fullPage: true, animations: 'disabled' });
}

for (const theme of THEMES) {
  for (const viewport of VIEWPORTS) {
    test.describe(`send · ${theme} · ${viewport.name}`, () => {
      test('wizard steps match the design', async ({ browser }, testInfo) => {
        const { design, app } = await openSend(browser, viewport, theme);
        const d = '#p-send', a = '.sw-page';
        await expectSame(app, `${a} .sw-h1`, design, `${d} h1`, TEXT, 'both');
        await expectSame(app, `${a} .sw-wstep.on`, design, '#wsteps .on', ['background-color', 'border-top-color', 'color', 'padding-left', 'border-top-left-radius'], 'both');
        await expectSame(app, `${a} .sw-wstep.on i`, design, '#wsteps .on i', ['background-color', 'color'], 'both');
        await expectSame(app, `${a} .sw-sub-h`, design, `${d} .sub-h`, [...TEXT, 'text-transform', 'margin-bottom'], 'both');
        await expectSame(app, `${a} .sw-c8 .sw-card`, design, `${d} .c8 .card`, CARD, 'width');
        await expectSame(app, `${a} .sw-c4 .sw-card`, design, `${d} .c4 .card`, [...CARD, 'position', 'top'], 'width');
        await expectSame(app, `${a} .sw-btn-accent`, design, '#wNext', ['background-color', 'color', 'border-top-left-radius', 'font-size'], 'none');
        // Same fee-summary promises on both sides (no insurance wording).
        expect((await app.locator(`${a} .sw-c4 .sw-flow`).allInnerTexts()).slice(1)).toEqual((await design.locator(`${d} .c4 .flow`).allInnerTexts()).slice(1));
        await expect(app.locator(a)).not.toContainText(/insur|claim/i);
        await attach(testInfo, `send-addresses-${theme}-${viewport.name}`, await shot(design), await shot(app));

        // Step 2: Parcel details (weight 2 kg as in the design).
        await app.getByRole('button', { name: /Step 2: Parcel details/ }).click();
        await app.getByLabel('Weight (kg)').fill('2');
        await design.locator('#wsteps [data-step="2"]').click();
        await expect(app.getByText('LKR 1,072')).toBeVisible();
        await app.waitForTimeout(350); await design.waitForTimeout(350);
        await expectSame(app, `${a} .sw-chipset label:has(input:checked)`, design, '#sType label:has(input:checked)', ['background-color', 'border-top-color', 'color', 'padding-left', 'font-size'], 'both');
        await expectSame(app, `${a} .sw-chipset label:not(:has(input:checked))`, design, '#sType label:not(:has(input:checked))', ['background-color', 'border-top-color', 'color'], 'both');
        await expectSame(app, `${a} .sw-seg`, design, `${d} .seg`, ['background-color', 'border-top-left-radius', 'padding-top']);
        await expectSame(app, `${a} .sw-money > span`, design, `${d} .money span`, TEXT);
        await expectSame(app, `${a} .sw-label small`, design, `${d} .label small`, TEXT);
        // Step 1 still lacks the drop-off details, so both mark it with the red "!".
        await expectSame(app, `${a} .sw-wstep.warn i`, design, '#wsteps .warn i', ['background-color', 'color'], 'both');
        await attach(testInfo, `send-parcel-${theme}-${viewport.name}`, await shot(design), await shot(app));

        // Step 3: Review straight from the chips, so the empty drop-off shows "Not filled" on both sides.
        await app.getByRole('button', { name: /Step 3: Review/ }).click();
        await design.locator('#wsteps [data-step="3"]').click();
        await app.waitForTimeout(350); await design.waitForTimeout(350);
        await expectSame(app, `${a} .sw-rv`, design, `${d} .rv`, ['background-color', 'border-top-color', 'border-top-left-radius', 'padding-top', 'padding-left'], 'width');
        await expectSame(app, `${a} .sw-rv-h h3`, design, `${d} .rv-h b`, ['font-size', 'font-weight', 'color']);
        await expectSame(app, `${a} .sw-kv > div`, design, '#rvParcel div', ['background-color', 'border-top-left-radius', 'padding-top', 'font-size', 'color'], 'width');
        await expectSame(app, `${a} .sw-kv dd`, design, '#rvParcel b', ['font-size', 'font-weight', 'color']);
        await expectSame(app, `${a} .sw-pay label:has(input:checked)`, design, `${d} .pay label:has(input:checked)`, ['background-color', 'border-top-color', 'box-shadow', 'padding-top'], 'both');
        await expectSame(app, `${a} .sw-missing`, design, `${d} .missing`, [...TEXT, 'font-style']);
        await expectSame(app, `${a} .sw-agree`, design, `${d} .agree`, ['background-color', 'border-top-left-radius', 'padding-top', 'font-size', 'color']);
        await expectSame(app, `${a} .sw-wstep.warn`, design, '#wsteps .warn', ['color', 'border-top-color'], 'both');
        expect(await app.locator(`${a} .sw-missing`).count()).toBe(await design.locator(`${d} .missing`).count());
        await attach(testInfo, `send-review-${theme}-${viewport.name}`, await shot(design), await shot(app));
        await design.close(); await app.close();
      });

      test('booked state matches the design', async ({ browser }, testInfo) => {
        const { design, app } = await openSend(browser, viewport, theme);
        for (const [label, value] of [['Drop-off address', '15 Peradeniya Road, Kandy'], ['Recipient name', 'Kasun Perera'], ['Recipient phone', '071 987 6543']]) {
          await app.getByLabel(label).fill(value);
        }
        await app.getByRole('button', { name: /Continue to parcel details/ }).click();
        await app.getByLabel('Weight (kg)').fill('2');
        await expect(app.getByText('LKR 1,072')).toBeVisible();
        await app.getByRole('button', { name: /Review booking/ }).click();
        await app.getByLabel(/no prohibited items/).check();
        await app.getByRole('button', { name: /Confirm & book pickup/ }).click();
        await expect(app.getByRole('heading', { name: 'Pickup booked!' })).toBeFocused();

        await design.locator('#sDA').fill('15 Peradeniya Road, Kandy'); await design.locator('#sRN').fill('Kasun Perera'); await design.locator('#sRP').fill('071 987 6543');
        await design.locator('#wsteps [data-step="3"]').click();
        await design.locator('#sAgree').check();
        await design.locator('#wNext').click();
        await expect(design.locator('#newRef')).not.toHaveText('ZT-…');
        await app.waitForTimeout(350); await design.waitForTimeout(350);
        await expectSame(app, `.sw-success .big`, design, '.success .big', ['background-color', 'color'], 'both');
        await expectSame(app, `.sw-refbox`, design, '.refbox', ['background-color', 'border-top-style', 'border-top-color', 'font-size', 'padding-left'], 'none');
        await expectSame(app, `.sw-success h2`, design, '.success .card-t', TEXT, 'none');
        await attach(testInfo, `send-booked-${theme}-${viewport.name}`, await shot(design), await shot(app));
        await design.close(); await app.close();
      });
    });
  }
}

/* ---------------- Phase 4: Receipts, Notifications, Profile ---------------- */
/** S2 receipts mirroring the design's six parcels (test fixture only). */
const RECEIPTS = MINE.map((parcel, index) => ({
  id: `rc-${index}`, receiptNumber: `REC-${parcel.trackingRef.slice(-6)}`, parcelId: `00000000-0000-0000-0000-00000000000${index}`, trackingRef: parcel.trackingRef,
  amount: parcel.fee, formattedAmount: `LKR ${parcel.fee.toLocaleString('en-US')}`, currency: 'LKR', paymentStatus: 'Unknown', paymentMethod: 'Not recorded',
  downloadUrl: `/api/v1/parcels/00000000-0000-0000-0000-00000000000${index}/receipt/pdf`, date: parcel.createdAt, formattedDate: '', senderName: SENDER.name, recipientName: 'Recipient',
}));
/** A breakdown that adds up to the first receipt's stored fee, so the receipt shows the three rows like the design. */
const RECEIPT_QUOTE = { fee: 1030, formattedFee: 'LKR 1,030', currency: 'LKR', estimatedDays: 2, breakdown: { baseFee: 450, weightFee: 290, distanceSurcharge: 290 } };

for (const theme of THEMES) {
  for (const viewport of VIEWPORTS) {
    test.describe(`account pages · ${theme} · ${viewport.name}`, () => {
      test('receipts match the design', async ({ browser }, testInfo) => {
        const { design, app } = await pageShots(browser, viewport, theme, 'receipts', '/customer/receipts', async (page) => {
          await expect(page.locator('.sw-fee-row.total')).toContainText('Total', { timeout: 15000 });
          await expect(page.getByText('Base fee (Medium)')).toBeVisible();
        }, async (page) => {
          await page.route('**/api/v1/parcels/mine/receipts', (route) => route.fulfill({ json: RECEIPTS }));
          await page.route('**/api/v1/parcels/estimate', (route) => route.fulfill({ json: RECEIPT_QUOTE }));
        });
        const d = '#p-receipts', a = '.sw-page';
        await expectSame(app, `${a} .sw-h1`, design, `${d} h1`, TEXT, 'both');
        await expectSame(app, `${a} .sw-c4`, design, `${d} .card.c4`, CARD, 'width');
        await expectSame(app, `${a} .sw-receipt`, design, '#rcView', [...CARD, 'padding-top', 'padding-left'], 'width');
        await expectSame(app, `${a} .sw-rc-item.on`, design, '#rcList li.on', ['background-color', 'border-top-color', 'border-top-left-radius', 'padding-top', 'padding-left'], 'width');
        await expectSame(app, `${a} .sw-rc-head`, design, '.rc-head', ['border-bottom-style', 'border-bottom-color', 'padding-bottom']);
        await expectSame(app, `${a} .sw-rc-head img`, design, '.rc-head img', ['height']);
        await expectSame(app, `${a} .sw-rc-grid`, design, '.rc-grid', ['font-size', 'padding-top', 'border-bottom-style', 'grid-template-columns'], 'width');
        await expectSame(app, `${a} .sw-rc-grid dt`, design, '.rc-grid span', TEXT);
        await expectSame(app, `${a} .sw-fee-row.total`, design, '#rcView .fee-row.total', TEXT, 'width');
        expect(await app.locator(`${a} .sw-rc-item`).count()).toBe(6);
        await attach(testInfo, `receipts-${theme}-${viewport.name}`, await shot(design), await shot(app));
        await design.close(); await app.close();
      });

      test('notifications page matches the design', async ({ browser }, testInfo) => {
        const { design, app } = await pageShots(browser, viewport, theme, 'notifications', '/customer/notifications',
          async (page) => { await expect(page.locator('.sw-n-all .sw-n-item')).toHaveCount(5); });
        const d = '#p-notifications', a = '.sw-page';
        await expectSame(app, `${a} .sw-h1`, design, `${d} h1`, TEXT, 'both');
        await expectSame(app, `${a} > .sw-card`, design, `${d} .card`, [...CARD, 'max-width'], 'width');
        await expectSame(app, `${a} .sw-n-all`, design, '#notifAll', ['padding-top', 'max-height']);
        await expectSame(app, `${a} .sw-n-all .sw-n-item.unread`, design, '#notifAll li.unread', ['background-color', 'padding-top', 'column-gap', 'border-top-left-radius'], 'both');
        await expectSame(app, `${a} .sw-head .sw-btn`, design, '#markAll2', ['background-color', 'border-top-color', 'border-top-left-radius', 'font-size'], 'none');
        await attach(testInfo, `notifications-page-${theme}-${viewport.name}`, await shot(design), await shot(app));
        await design.close(); await app.close();
      });

      test('profile matches the design', async ({ browser }, testInfo) => {
        const { design, app } = await pageShots(browser, viewport, theme, 'profile', '/customer/profile', async (page) => {
          await expect(page.getByLabel('Phone')).toHaveValue('077 123 4567', { timeout: 15000 });
        }, async (page) => {
          await page.route('**/api/v1/users/me', (route) => route.fulfill({ json: { ...USER, phone: '077 123 4567', enabled: true, accountStatus: 'ACTIVE' } }));
        });
        const d = '#p-profile', a = '.sw-page';
        await expectSame(app, `${a} .sw-h1`, design, `${d} h1`, TEXT, 'both');
        await expectSame(app, `${a} .sw-c7`, design, `${d} .card.c7`, CARD, 'width');
        await expectSame(app, `${a} .sw-avatar-lg`, design, `${d} .avatar`, ['width', 'height', 'font-size', 'background-image', 'color'], 'both');
        await expectSame(app, `${a} .sw-p-n`, design, `${d} .p-n`, TEXT);
        await expectSame(app, `${a} .sw-btn-dark`, design, `${d} .btn-dark`, ['background-color', 'color', 'border-top-left-radius', 'font-size', 'height'], 'none');
        await expectSame(app, `${a} .sw-hint`, design, `${d} .hint`, TEXT);
        await attach(testInfo, `profile-${theme}-${viewport.name}`, await shot(design), await shot(app));
        await design.close(); await app.close();
      });
    });
  }
}

/* ---------------- Phase 5: Support (inline assistant) and Report an issue ---------------- */
/** S5 tickets mirroring the design's two demo reports (test fixture only). */
const TICKETS: Record<string, unknown> = {
  't-1042': { id: 't-1042', ticketNumber: 'ZT-SUP-1042', subject: "Courier didn't arrive for pickup", category: 'delivery', trackingRef: 'ZT-CDVTPGEH1K', message: '[Courier didn\'t arrive] …', status: 'In progress', createdAt: '2026-11-28T04:00:00Z', formattedCreatedAt: '' },
  't-0987': { id: 't-0987', ticketNumber: 'ZT-SUP-0987', subject: 'Receipt shows wrong weight', category: 'billing', trackingRef: 'ZT-K7MA20QP4L', message: '[Other] …', status: 'Resolved', createdAt: '2026-11-26T04:00:00Z', formattedCreatedAt: '' },
};

for (const theme of THEMES) {
  for (const viewport of VIEWPORTS) {
    test.describe(`support pages · ${theme} · ${viewport.name}`, () => {
      test('support matches the design', async ({ browser }, testInfo) => {
        const { design, app } = await pageShots(browser, viewport, theme, 'support', '/customer/support', async (page) => {
          await expect(page.locator('.sw-zcb-panel')).toBeVisible();
        });
        const d = '#p-support', a = '.sw-page';
        await expectSame(app, `${a} .sw-h1`, design, `${d} h1`, TEXT, 'both');
        await expectSame(app, `${a} .sw-zcb-panel`, design, `${d} .zcb-inline`, ['background-color', 'border-top-left-radius', 'border-top-color', 'height'], 'none');
        // Width is not compared: below 640px the design's floating-panel width rule also hits the inline panel (8px overflow).
        await expectSame(app, `${a} .sw-zcb-header h2`, design, `${d} .zcb-header h2`, TEXT);
        await expectSame(app, `${a} .sw-zcb-messages`, design, `${d} .zcb-messages`, ['background-color', 'padding-top', 'row-gap']);
        await expectSame(app, `${a} .sw-zcb-bubble-assistant`, design, `${d} .zcb-bubble-assistant`, ['background-color', 'color', 'border-top-left-radius', 'border-bottom-left-radius', 'font-size', 'padding-top']);
        await expectSame(app, `${a} .sw-zcb-chip`, design, `${d} .zcb-chip`, ['background-color', 'border-top-color', 'border-top-left-radius', 'font-size', 'padding-top'], 'both');
        await expectSame(app, `${a} .sw-zcb-input-row`, design, `${d} .zcb-input-row`, ['background-color', 'border-top-color', 'border-top-left-radius'], 'none');
        await expectSame(app, `${a} .sw-report-cta`, design, `${d} .c5 .card:first-child`, CARD, 'width');
        await expectSame(app, `${a} .sw-faq summary`, design, `${d} .faq summary`, TEXT);
        expect(await app.locator('.zcb-root, [aria-label="Open SwiftDrop Assistant"]').count()).toBe(0); // floating bubble hidden here
        await attach(testInfo, `support-${theme}-${viewport.name}`, await shot(design), await shot(app));
        await design.close(); await app.close();
      });

      test('report an issue matches the design', async ({ browser }, testInfo) => {
        const { design, app } = await pageShots(browser, viewport, theme, 'report', '/customer/support/report', async (page) => {
          await expect(page.getByText('ZT-SUP-0987')).toBeVisible({ timeout: 15000 });
          await expect(page.getByLabel(/Tracking number/).locator('option')).toHaveCount(MINE.length + 1);
        }, async (page) => {
          await page.addInitScript((id) => window.localStorage.setItem(`swiftdrop-tickets:${id}`, JSON.stringify(['t-1042', 't-0987'])), USER.id);
          await page.route('**/api/v1/support/tickets/*', (route) => route.fulfill({ json: TICKETS[route.request().url().split('/').pop()!] }));
        });
        const d = '#p-report', a = '.sw-page';
        await expectSame(app, `${a} .sw-h1`, design, `${d} h1`, TEXT, 'both');
        await expectSame(app, `${a} .sw-c7`, design, `${d} .card.c7`, CARD, 'width');
        await expectSame(app, `${a} .sw-cat label:has(input:checked)`, design, '#repCat label:has(input:checked)',
          ['background-color', 'border-top-color', 'border-top-left-radius', 'padding-top', 'box-shadow'], 'width');
        await expectSame(app, `${a} .sw-cat b`, design, '#repCat b', TEXT);
        // Border colour is not compared: the shared accessibility.css darkens form-control borders for 3:1 contrast.
        await expectSame(app, `${a} #report-subject`, design, '#rSub', ['height', 'border-top-left-radius', 'border-top-width', 'background-color', 'font-size'], 'none');
        await expectSame(app, `${a} #report-message`, design, '#rMsg', ['min-height', 'border-top-left-radius', 'background-color'], 'none');
        await expectSame(app, `${a} .sw-btn-accent[type="submit"]`, design, '#repForm .btn-accent', ['background-color', 'color', 'border-top-left-radius', 'font-size', 'height'], 'none');
        expect(await app.locator(`${a} .sw-report-list li`).count()).toBe(2);
        await attach(testInfo, `report-${theme}-${viewport.name}`, await shot(design), await shot(app));
        await design.close(); await app.close();
      });
    });
  }
}
