import { http, HttpResponse } from 'msw';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/shared/testing/mocks/server';
import { setAccessToken } from '@/shared/api/apiClient';
import { useTrackingStream } from '@/shared/domain/tracking/useTrackingStream';
import { TrackPage } from '../TrackPage';
import { delivery, ownParcel, renderPage } from './fixtures';

vi.mock('@/shared/domain/tracking/useTrackingStream', () => ({ useTrackingStream: vi.fn() }));

let lookups = 0;
/** S4 customerDelivery; `answers` are returned in order (the last one repeats). */
function mockDelivery(...answers: (Record<string, unknown> | null | 'error')[]) {
  lookups = 0;
  server.use(http.post('*/graphql', async ({ request }) => {
    const body = await request.json() as { query: string };
    if (!body.query.includes('customerDelivery')) return HttpResponse.json({ data: null, errors: [{ message: 'unexpected' }] });
    const answer = answers[Math.min(lookups++, answers.length - 1)];
    if (answer === 'error') return HttpResponse.json({ errors: [{ message: 'S4 unavailable' }] });
    // Not owned: answered as NOT_FOUND, then the public lookup confirms it does not exist.
    if (answer === null) return HttpResponse.json({ errors: [{ message: 'Not found', extensions: { classification: 'NOT_FOUND' } }] });
    return HttpResponse.json({ data: { customerDelivery: answer } });
  }));
}
const route = '/customer/track/:trackingRef';

beforeEach(() => {
  vi.mocked(useTrackingStream).mockClear();
  server.use(http.get('*/api/v1/parcels/mine', () => HttpResponse.json({ content: [ownParcel(), ownParcel({ id: 'p2', trackingRef: 'ZT-TSS9BHJ6AX' })], totalElements: 2 })));
});
afterEach(() => { setAccessToken(undefined); vi.useRealTimers(); });

describe('Track', () => {
  it('shows the parcel: summary, 5-step bar, facts, courier and the history newest first', async () => {
    mockDelivery(delivery());
    renderPage(<TrackPage />, { path: '/customer/track/zt-7k3qx9m2pa', route });
    expect(await screen.findByRole('heading', { level: 2, name: 'ZT-7K3QX9M2PA' })).toBeInTheDocument();
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Out for delivery');
    expect(screen.getByText('Estimated arrival')).toBeInTheDocument();
    expect(screen.getByText('Pushpanesan Pavithan')).toBeInTheDocument();
    // Design (Track page): "Your courier", Fee, booking date only, no Call courier button.
    expect(screen.getByText('Your courier')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Call courier/ })).not.toBeInTheDocument();
    expect(screen.getByText('Fee').parentElement).toHaveTextContent('FeeLKR 1,030');
    expect(screen.getByText('Booked').parentElement).toHaveTextContent('Booked29 Nov');
    expect(screen.getByRole('link', { name: /Report problem/ })).toHaveAttribute('href', '/customer/support/report?ref=ZT-7K3QX9M2PA');
    expect(screen.getByRole('link', { name: /Receipt/ })).toHaveAttribute('href', '/customer/receipts?ref=ZT-7K3QX9M2PA');
    const history = screen.getByRole('heading', { name: 'Tracking history' }).closest('article') as HTMLElement;
    expect(within(history).getAllByRole('listitem').map((item) => item.querySelector('.t')?.textContent))
      .toEqual(['Out for delivery', 'In transit', 'Picked up', 'Created']);
    expect(within(history).getByText(/Left Colombo hub/)).toBeInTheDocument();
  });

  it('uses the search form (upper-casing) and validates the format before asking the server', async () => {
    mockDelivery(delivery());
    renderPage(<TrackPage />, { path: '/customer/track', route: '/customer/track/:trackingRef?' });
    const input = screen.getByRole('textbox', { name: 'Tracking number' });
    await userEvent.click(screen.getByRole('button', { name: /Track parcel/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a tracking number');
    await userEvent.type(input, 'not a ref!');
    await userEvent.click(screen.getByRole('button', { name: /Track parcel/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid tracking number, e.g. ZT-7K3QX9M2PA.');
    expect(lookups).toBe(0);
    await userEvent.clear(input);
    await userEvent.type(input, 'zt-7k3qx9m2pa{Enter}');
    expect(screen.getByTestId('location')).toHaveTextContent('/customer/track/ZT-7K3QX9M2PA');
  });

  it('offers the customer\'s own recent parcels as quick links', async () => {
    renderPage(<TrackPage />, { path: '/customer/track', route: '/customer/track/:trackingRef?' });
    expect(await screen.findByRole('link', { name: 'ZT-TSS9BHJ6AX' })).toHaveAttribute('href', '/customer/track/ZT-TSS9BHJ6AX');
  });

  it('says when a parcel does not exist, only after S4 confirms it (404)', async () => {
    mockDelivery(null);
    server.use(
      http.get('*/api/v1/tracking/:ref', () => new HttpResponse(null, { status: 404 })),
    );
    server.use(http.post('*/graphql', async ({ request }) => {
      const body = await request.json() as { query: string };
      return body.query.includes('customerDelivery')
        ? HttpResponse.json({ errors: [{ message: 'Not found', extensions: { classification: 'NOT_FOUND' } }] })
        : HttpResponse.json({ errors: [{ message: 'Unknown reference' }] });
    }));
    renderPage(<TrackPage />, { path: '/customer/track/ZT-0000000000', route });
    expect(await screen.findByText('No parcel found for "ZT-0000000000"')).toBeInTheDocument();
  });

  it('shows an error with Retry when S4 fails', async () => {
    mockDelivery('error');
    server.use(http.get('*/api/v1/tracking/:ref', () => HttpResponse.json({ trackingRef: 'ZT-7K3QX9M2PA' })));
    renderPage(<TrackPage />, { path: '/customer/track/ZT-7K3QX9M2PA', route });
    expect(await screen.findByText("We couldn't load this parcel")).toBeInTheDocument();
    mockDelivery(delivery());
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'ZT-7K3QX9M2PA' })).toBeInTheDocument();
  });

  it('right after booking, waits for S4 (1 s, 2 s, 4 s backoff) instead of saying "not found"', async () => {
    mockDelivery(null, null, delivery({ rawStatus: 'CREATED', status: 'CREATED', events: [] }));
    server.use(http.get('*/api/v1/tracking/:ref', () => new HttpResponse(null, { status: 404 })));
    renderPage(<TrackPage />, { path: '/customer/track/ZT-7K3QX9M2PA', route, state: { justBooked: true } });
    expect(await screen.findByRole('heading', { level: 2, name: 'ZT-7K3QX9M2PA' }, { timeout: 6000 })).toBeInTheDocument();
    expect(lookups).toBe(3);
    expect(screen.queryByText(/No parcel found/)).not.toBeInTheDocument();
  }, 10000);

  it('refreshes immediately when the tracking stream signals an update and announces the change', async () => {
    mockDelivery(delivery(), delivery({ rawStatus: 'DELIVERED', status: 'DELIVERED', deliveredAt: '2026-12-01T05:00:00Z' }));
    renderPage(<TrackPage />, { path: '/customer/track/ZT-7K3QX9M2PA', route });
    await screen.findByRole('heading', { level: 2, name: 'ZT-7K3QX9M2PA' });
    await waitFor(() => expect(useTrackingStream).toHaveBeenLastCalledWith('ZT-7K3QX9M2PA', expect.any(Function)));
    const onUpdate = vi.mocked(useTrackingStream).mock.calls.at(-1)![1];
    await act(async () => { onUpdate(); });
    expect(await screen.findByText('Shipment status updated to Delivered.')).toBeInTheDocument();
    expect(lookups).toBe(2);
  });
});
