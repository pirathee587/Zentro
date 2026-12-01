import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/shared/testing/mocks/server';
import { setAccessToken } from '@/shared/api/apiClient';
import { ReceiptsPage } from '../ReceiptsPage';
import { TOKEN, delivery, ownParcel, renderPage } from './fixtures';

/** Test-only S2 receipt (ReceiptResponse). */
const receipt = (trackingRef: string, amount: number, date: string, overrides: Record<string, unknown> = {}) => ({
  id: `rc-${trackingRef}`, receiptNumber: `REC-${trackingRef.slice(-6)}`, parcelId: `parcel-${trackingRef}`, trackingRef, amount,
  formattedAmount: `LKR ${amount}`, currency: 'LKR', paymentStatus: 'Unknown', paymentMethod: 'Not recorded',
  downloadUrl: `/api/v1/parcels/parcel-${trackingRef}/receipt/pdf`, date, formattedDate: '', senderName: 'Amara Fernando', recipientName: 'Kasun Perera', ...overrides,
});
const RECEIPTS = [
  receipt('ZT-7K3QX9M2PA', 1030, '2026-11-29T07:39:00Z'),
  receipt('ZT-TSS9BHJ6AX', 1630, '2026-11-28T04:32:00Z'),
  receipt('ZT-OCTOBER001', 900, '2026-10-12T04:32:00Z'),
];
const PARCELS = [
  ownParcel({ status: 'DELIVERED', deliveredAt: '2026-12-01T05:00:00Z' }),
  ownParcel({ id: 'p2', trackingRef: 'ZT-TSS9BHJ6AX', status: 'DELIVERED', fee: 1630, recipient: { name: 'Nimal', phone: '0710000000', address: 'x', city: 'Jaffna' }, parcel: { weightKg: 8, category: 'Books', size: 'LARGE', description: null } }),
];
const QUOTE = { fee: 1030, formattedFee: 'LKR 1,030', currency: 'LKR', estimatedDays: 2, breakdown: { baseFee: 450, weightFee: 290, distanceSurcharge: 290 } };

function mockS2({ receipts = RECEIPTS as Record<string, unknown>[], receiptsStatus = 200, quote = QUOTE } = {}) {
  const seen = { estimates: [] as unknown[], pdfAuth: '' as string | null };
  server.use(
    http.get('*/api/v1/parcels/mine/receipts', () => (receiptsStatus === 200 ? HttpResponse.json(receipts) : new HttpResponse(null, { status: receiptsStatus }))),
    http.get('*/api/v1/parcels/mine', () => HttpResponse.json({ content: PARCELS, totalElements: PARCELS.length, page: 1, size: 50, hasNext: false, totalFees: [] })),
    http.post('*/api/v1/parcels/estimate', async ({ request }) => { seen.estimates.push(await request.json()); return HttpResponse.json(quote); }),
    http.get('*/api/v1/parcels/:id/receipt/pdf', ({ request }) => {
      seen.pdfAuth = request.headers.get('authorization');
      return new HttpResponse(new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), { headers: { 'Content-Type': 'application/pdf' } });
    }),
  );
  return seen;
}
const render = (path = '/customer/receipts') => renderPage(<ReceiptsPage />, { path, route: '/customer/receipts' });
const paper = () => screen.getByRole('article', { name: /^Receipt REC-/ });

beforeEach(() => { vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:receipt'), revokeObjectURL: vi.fn() })); });
afterEach(() => { setAccessToken(undefined); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Receipts', () => {
  it('shows the month list (total and count) next to the receipt paper', async () => {
    mockS2();
    render();
    expect(await screen.findByRole('heading', { name: 'November 2026' })).toBeInTheDocument();
    expect(screen.getByText('Total LKR 2,660 · 2 receipts')).toBeInTheDocument();
    expect(paper()).toHaveTextContent('SwiftDrop Parcel Delivery · Colombo, Sri Lanka');
    expect(paper()).toHaveTextContent('REC-X9M2PA');
  });

  it('lists each receipt with reference, date, route and amount; the newest is selected', async () => {
    mockS2();
    render();
    const list = await screen.findByRole('list', { name: 'Receipts, November 2026' });
    const rows = within(list).getAllByRole('button');
    expect(rows).toHaveLength(2);
    await waitFor(() => expect(rows[0]).toHaveTextContent('ZT-7K3QX9M2PA29 Nov · Colombo 04 → KandyLKR 1,030'));
    expect(rows[0]).toHaveAttribute('aria-current', 'true');
    expect(rows[1]).toHaveTextContent('Jaffna');
  });

  it('shows the receipt details, and the S2 breakdown only when it adds up to the stored fee', async () => {
    const seen = mockS2();
    render();
    await waitFor(() => expect(paper()).toHaveTextContent('Base fee (Medium)LKR 450'));
    expect(paper()).toHaveTextContent('Billed toAmara Fernando0771234567');
    expect(paper()).toHaveTextContent('ParcelZT-7K3QX9M2PAMedium · 5 kg');
    expect(paper()).toHaveTextContent('FromColombo 04');
    expect(paper()).toHaveTextContent('ToKandy');
    expect(paper()).toHaveTextContent('REC-X9M2PA');
    expect(paper()).toHaveTextContent('29 Nov 2026');
    expect(seen.estimates[0]).toEqual({ weightKg: 5, destinationType: 'OTHER_DISTRICT', parcelSize: 'MEDIUM' });
    // S2 records no payment yet: no payment badge, and the amount is "Total", never "Total paid".
    expect(within(paper()).queryByText('Paid')).not.toBeInTheDocument();
    expect(paper()).not.toHaveTextContent('Payment not recorded');
    expect(paper()).toHaveTextContent('TotalLKR 1,030');
    expect(paper()).not.toHaveTextContent('Total paid');
  });

  it('shows a green Paid badge and "Total paid" only when S2 recorded the payment', async () => {
    mockS2({ receipts: [receipt('ZT-7K3QX9M2PA', 1030, '2026-11-29T07:39:00Z', { paymentStatus: 'Paid', paymentMethod: 'Card' })] });
    render();
    const badge = await waitFor(() => within(paper()).getByText('Paid'));
    expect(badge.className).toMatch(/ok/);
    expect(paper()).toHaveTextContent('Total paidLKR 1,030');
  });

  it('falls back to the stored total when today\'s estimate differs (pricing changed since booking)', async () => {
    mockS2({ quote: { ...QUOTE, fee: 1100 } });
    render();
    await waitFor(() => expect(paper()).toHaveTextContent('Delivery fee (Medium · 5 kg)LKR 1,030'));
    expect(paper()).not.toHaveTextContent('Base fee');
  });

  it('shows the delivery date and who signed for it when known', async () => {
    PARCELS[0] = { ...PARCELS[0]!, proofOfDelivery: { signedBy: 'K. Perera' } } as never;
    mockS2();
    render();
    await waitFor(() => expect(paper()).toHaveTextContent('Delivered1 Dec 2026Signed by K. Perera'));
    PARCELS[0] = ownParcel({ status: 'DELIVERED', deliveredAt: '2026-12-01T05:00:00Z' });
  });

  it('downloads the real PDF with the customer token, prints, and links a billing report', async () => {
    const seen = mockS2();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Download PDF/ }));
    expect(await screen.findByText('Receipt PDF downloaded')).toBeInTheDocument();
    expect(seen.pdfAuth).toBe(`Bearer ${TOKEN}`);
    expect(click).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /Print/ }));
    expect(print).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /Report a billing issue/ })).toHaveAttribute('href', '/customer/support/report?ref=ZT-7K3QX9M2PA&cat=billing');
  });

  it('says so when the PDF download fails', async () => {
    mockS2();
    server.use(http.get('*/api/v1/parcels/:id/receipt/pdf', () => new HttpResponse(null, { status: 500 })));
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Download PDF/ }));
    expect(await screen.findByText("We couldn't download the PDF. Try again.")).toBeInTheDocument();
  });

  it('preselects ?ref= (and legacy ?trackingRef=) including its month', async () => {
    mockS2();
    render('/customer/receipts?trackingRef=zt-october001');
    expect(await screen.findByRole('heading', { name: 'October 2026' })).toBeInTheDocument();
    expect(paper()).toHaveTextContent('ZT-OCTOBER001');
    expect(screen.getByRole('combobox', { name: 'Month' })).toHaveValue('October 2026');
  });

  it('switches the receipt when another row is clicked and keeps it in the URL', async () => {
    mockS2();
    render();
    await userEvent.click(await screen.findByRole('button', { name: /ZT-TSS9BHJ6AX/ }));
    expect(paper()).toHaveTextContent('ZT-TSS9BHJ6AX');
    expect(screen.getByTestId('location')).toHaveTextContent('/customer/receipts?ref=ZT-TSS9BHJ6AX');
  });

  it('only lists S2 receipts (delivered parcels), never other parcels', async () => {
    mockS2({ receipts: [RECEIPTS[0]] });
    render();
    const list = await screen.findByRole('list', { name: /Receipts,/ });
    expect(within(list).getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByText('ZT-TSS9BHJ6AX')).not.toBeInTheDocument();
  });

  it('for a parcel still on its way, explains the receipt comes after delivery and links to Track', async () => {
    mockS2();
    server.use(http.post('*/graphql', () => HttpResponse.json({ data: { customerDelivery: delivery({ trackingRef: 'ZT-ONTHEWAY01' }) } })));
    render('/customer/receipts?ref=ZT-ONTHEWAY01');
    expect(await screen.findByText("The receipt for ZT-ONTHEWAY01 isn't ready yet")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Track parcel' })).toHaveAttribute('href', '/customer/track/ZT-ONTHEWAY01');
    expect(screen.queryByRole('article', { name: /^Receipt REC-/ })).not.toBeInTheDocument();
  });

  it('for an unknown reference, says there is no receipt instead of showing another one', async () => {
    mockS2();
    server.use(
      http.post('*/graphql', () => HttpResponse.json({ errors: [{ message: 'Not found', extensions: { classification: 'NOT_FOUND' } }] })),
      http.get('*/api/v1/tracking/:ref', () => new HttpResponse(null, { status: 404 })),
    );
    render('/customer/receipts?ref=ZT-NONEXISTENT9');
    expect(await screen.findByText('No receipt for "ZT-NONEXISTENT9"')).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: /^Receipt REC-/ })).not.toBeInTheDocument();
  });

  it('asks to sign in again on 401/403', async () => {
    mockS2({ receiptsStatus: 401 });
    const { container } = render();
    expect(await screen.findByText('Your session has expired')).toBeInTheDocument();
    expect(within(container).getByRole('button', { name: 'Sign in again' })).toBeInTheDocument();
  });

  it('shows an empty state when there are no receipts yet', async () => {
    mockS2({ receipts: [] });
    render();
    expect(await screen.findByText('No receipts yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Send a parcel' })).toHaveAttribute('href', '/customer/send');
  });

  it('shows an error with Retry when S2 fails', async () => {
    mockS2({ receiptsStatus: 503 });
    render();
    expect(await screen.findByText("We couldn't load your receipts")).toBeInTheDocument();
    mockS2();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: 'November 2026' })).toBeInTheDocument();
  });
});
