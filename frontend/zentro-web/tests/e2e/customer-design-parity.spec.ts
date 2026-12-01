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
  // Pages are rebuilt in later phases; until then their requests get empty successful answers.
  await page.route('**/graphql', (route) => route.fulfill({ json: { data: null } }));
  await page.route('**/api/v1/parcels/**', (route) => route.fulfill({ json: { content: [], items: [], totalElements: 0, total: 0 } }));
}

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

async function openApp(page: Page, theme: 'light' | 'dark', route = '/customer') {
  await setTheme(page, theme);
  await mockApi(page);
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
