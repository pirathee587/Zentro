import type { Page } from '@playwright/test';

/**
 * Test-only S2/S4/S5 mocks for the Send parcel specs. Prices follow a simple fixture formula (base 550 +
 * 50/kg, +40% for another district) so the specs can see the fee change; the app never computes prices.
 */
export interface SendBackend {
  estimates: Record<string, unknown>[];
  bookings: { body: Record<string, unknown>; key: string | null }[];
  /** Status codes for the next POST /parcels calls (then 201). */
  failNext: number[];
}

export function fixtureQuote(weightKg: number, destinationType: string) {
  const baseFee = 550;
  const weightFee = Math.round(weightKg * 50);
  const distanceSurcharge = destinationType === 'OTHER_DISTRICT' ? Math.round((baseFee + weightFee) * 0.4) : 0;
  const fee = baseFee + weightFee + distanceSurcharge;
  return { fee, formattedFee: `LKR ${fee.toLocaleString('en-US')}`, currency: 'LKR', estimatedDays: destinationType === 'OTHER_DISTRICT' ? 2 : 1,
    breakdown: { baseFee, weightFee, distanceSurcharge } };
}

export async function mockSendBackend(page: Page, ref = 'ZT-E2EBOOKED1'): Promise<SendBackend> {
  const state: SendBackend = { estimates: [], bookings: [], failNext: [] };
  let booked: Record<string, unknown> | null = null;
  let s4Lookups = 0;

  await page.route('**/api/v1/notifications**', (route) => route.fulfill({ json: { items: [], unread: 0, total: 0, page: 0 } }));
  await page.route('**/api/v1/parcels/estimate', async (route) => {
    const body = route.request().postDataJSON() as { weightKg: number; destinationType: string };
    state.estimates.push(body);
    await route.fulfill({ json: fixtureQuote(body.weightKg, body.destinationType) });
  });
  await page.route(/\/api\/v1\/parcels$/, async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown> & { parcel: { weightKg: number }; destinationType: string };
    state.bookings.push({ body, key: route.request().headers()['idempotency-key'] ?? null });
    const status = state.failNext.shift();
    if (status) return route.fulfill({ status, json: { message: 'Unavailable' } });
    const quote = fixtureQuote(body.parcel.weightKg, body.destinationType);
    booked = { trackingRef: ref, status: 'CREATED', fee: quote.fee, currency: 'LKR', estimatedDays: quote.estimatedDays, createdAt: new Date().toISOString(),
      sender: body.sender, recipient: body.recipient, parcel: body.parcel };
    return route.fulfill({ status: 201, json: booked });
  });
  // S2 History is immediately consistent: the new parcel is listed straight after booking.
  await page.route('**/api/v1/parcels/mine**', (route) => {
    const content = booked ? [{ id: 'p-new', ...booked, destinationType: 'SAME_CITY', isExpress: false }] : [];
    return route.fulfill({ json: { content, totalElements: content.length, page: 1, size: 10, hasNext: false, totalFees: [] } });
  });
  await page.route('**/api/v1/tracking/**', (route) => route.fulfill({ status: 404, body: '' }));
  // S4 lags behind S2: the first customerDelivery lookup does not find the new parcel yet.
  await page.route('**/graphql', async (route) => {
    const { query } = route.request().postDataJSON() as { query: string };
    if (query.includes('customerDelivery') && booked) {
      s4Lookups += 1;
      if (s4Lookups === 1) return route.fulfill({ json: { errors: [{ message: 'Not found', extensions: { classification: 'NOT_FOUND' } }] } });
      const b = booked as { trackingRef: string; fee: number; createdAt: string; sender: object; recipient: object; parcel: { weightKg: number; category: string; size: string } };
      return route.fulfill({ json: { data: { customerDelivery: {
        id: b.trackingRef, trackingRef: b.trackingRef, status: 'CREATED', rawStatus: 'CREATED', category: b.parcel.category, size: b.parcel.size, description: null,
        weightKg: b.parcel.weightKg, destinationType: 'SAME_CITY', isExpress: false, sender: b.sender, recipient: b.recipient, fee: b.fee, currency: 'LKR',
        createdAt: b.createdAt, deliveredAt: null, estimatedDeliveryDate: null, failureReason: null, courier: null,
        events: [{ id: 'e1', status: 'CREATED', title: 'Created', description: null, occurredAt: b.createdAt }],
      } } } });
    }
    return route.fulfill({ json: { data: null } });
  });
  return state;
}
