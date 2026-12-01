import { http, HttpResponse, delay } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/shared/testing/mocks/server';
import { setAccessToken } from '@/shared/api/apiClient';
import { HistoryPage } from '../HistoryPage';
import { auth, ownParcel, renderPage } from './fixtures';

type Request = { page: string | null; size: string | null; status: string | null; q: string | null };
let requests: Request[] = [];

/** S2 /api/v1/parcels/mine: `content`, `totalElements` (1-based pages, up to 50 per page). */
function mockParcels(handler: (request: Request) => { content: unknown[]; totalElements: number } | Response | Promise<Response>) {
  server.use(http.get('*/api/v1/parcels/mine', async ({ request }) => {
    const url = new URL(request.url);
    const params: Request = { page: url.searchParams.get('page'), size: url.searchParams.get('size'), status: url.searchParams.get('status'), q: url.searchParams.get('q') };
    if (params.size !== '1') requests.push(params);
    const result = await handler(params);
    return result instanceof Response ? result : HttpResponse.json({ ...result, page: Number(params.page), size: Number(params.size), hasNext: false, totalFees: [] });
  }));
}
const two = [ownParcel(), ownParcel({ id: 'p2', trackingRef: 'ZT-TSS9BHJ6AX', status: 'FAILED', failureReason: 'Recipient unreachable', parcel: { weightKg: 8, category: 'Other', size: 'LARGE' } })];

beforeEach(() => { requests = []; });
afterEach(() => { setAccessToken(undefined); vi.restoreAllMocks(); });

describe('History', () => {
  it('lists the customer\'s S2 parcels with real counts, columns and page info', async () => {
    mockParcels(() => ({ content: two, totalElements: 2 }));
    renderPage(<HistoryPage />, { path: '/customer/history' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('All your shipments');
    const table = await screen.findByRole('table', { name: /Your shipments/ });
    expect(requests[0]).toEqual({ page: '1', size: '10', status: 'ALL', q: null });
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Tracking no.', 'Route', 'Booked', 'Size', 'Status', 'Fee', 'Receipt']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('ZT-7K3QX9M2PAColombo 04 → Kandy29 NovMedium · 5 kgOut for deliveryLKR 1,030');
    expect(within(rows[1]).getByText('Failed')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Recipient unreachable')).toBeInTheDocument();
    expect(screen.getByText('Showing 1–2 of 2 parcels')).toBeInTheDocument();
    expect(within(screen.getByRole('radio', { name: /^All/ })).getByText('2')).toBeInTheDocument();
  });

  it('maps the filter pills to S2 status values and keeps them in the URL', async () => {
    mockParcels(() => ({ content: two, totalElements: 2 }));
    renderPage(<HistoryPage />, { path: '/customer/history' });
    await screen.findByRole('table');
    for (const [label, status, param] of [['In progress', 'IN_PROGRESS', 'moving'], ['Created', 'CREATED', 'created'], ['Delivered', 'DELIVERED', 'delivered'], ['Failed', 'FAILED', 'failed']]) {
      await userEvent.click(screen.getByRole('radio', { name: label }));
      await waitFor(() => expect(requests.at(-1)?.status).toBe(status));
      expect(screen.getByTestId('location')).toHaveTextContent(`/customer/history?status=${param}`);
    }
    // Back to All: the earlier ALL result is still fresh in the cache, so it is shown without a new request.
    await userEvent.click(screen.getByRole('radio', { name: /^All/ }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/customer\/history$/);
    expect(await screen.findByText('ZT-TSS9BHJ6AX')).toBeInTheDocument();
  });

  it('debounces the search (300 ms) into the q parameter and resets to page 1', async () => {
    mockParcels(() => ({ content: two, totalElements: 30 }));
    renderPage(<HistoryPage />, { path: '/customer/history?page=2' });
    await screen.findByRole('table');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search tracking number or place' }), 'Kandy');
    expect(requests.some((request) => request.q === 'K')).toBe(false);
    await waitFor(() => expect(requests.at(-1)).toEqual({ page: '1', size: '10', status: 'ALL', q: 'Kandy' }));
    expect(requests.filter((request) => request.q?.startsWith('K'))).toHaveLength(1);
  });

  it('paginates with real page requests', async () => {
    mockParcels(({ page }) => ({ content: page === '1' ? two : [ownParcel({ id: 'p11', trackingRef: 'ZT-PAGE2XXXXX' })], totalElements: 11 }));
    renderPage(<HistoryPage />, { path: '/customer/history' });
    await screen.findByText('Showing 1–10 of 11 parcels');
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('ZT-PAGE2XXXXX')).toBeInTheDocument();
    expect(requests.at(-1)?.page).toBe('2');
    expect(screen.getByText('Showing 11–11 of 11 parcels')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByTestId('location')).toHaveTextContent('/customer/history?page=2');
  });

  it('never shows a stale response after the filter changed (race)', async () => {
    mockParcels(async ({ status }) => {
      if (status === 'ALL') { await delay(200); return HttpResponse.json({ content: [ownParcel({ trackingRef: 'ZT-STALEALLXX' })], totalElements: 1 }); }
      return HttpResponse.json({ content: [ownParcel({ trackingRef: 'ZT-DELIVEREDX', status: 'DELIVERED' })], totalElements: 1 });
    });
    renderPage(<HistoryPage />, { path: '/customer/history' });
    await userEvent.click(screen.getByRole('radio', { name: 'Delivered' }));
    expect(await screen.findByText('ZT-DELIVEREDX')).toBeInTheDocument();
    await delay(250);
    expect(screen.queryByText('ZT-STALEALLXX')).not.toBeInTheDocument();
  });

  it('opens tracking from a row and links each row to its receipt', async () => {
    mockParcels(() => ({ content: two, totalElements: 2 }));
    renderPage(<HistoryPage />, { path: '/customer/history' });
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('link', { name: 'Receipt for ZT-TSS9BHJ6AX' })).toHaveAttribute('href', '/customer/receipts?ref=ZT-TSS9BHJ6AX');
    await userEvent.click(within(table).getAllByText('Colombo 04 → Kandy', { selector: 'td' })[0]);
    expect(screen.getByTestId('location')).toHaveTextContent('/customer/track/ZT-7K3QX9M2PA');
  });

  it('shows an empty state that clears filters', async () => {
    mockParcels(({ status }) => ({ content: status === 'ALL' ? two : [], totalElements: status === 'ALL' ? 2 : 0 }));
    renderPage(<HistoryPage />, { path: '/customer/history?status=failed&q=nothing' });
    expect(await screen.findByText('No parcels match your filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/customer\/history$/);
  });

  it('shows skeletons while loading, then an error with Retry', async () => {
    mockParcels(async () => { await delay(30); return new HttpResponse(null, { status: 500 }); });
    renderPage(<HistoryPage />, { path: '/customer/history' });
    expect(screen.getByText('Loading your shipments…')).toBeInTheDocument();
    expect(await screen.findByText("We couldn't load your shipments")).toBeInTheDocument();
    mockParcels(() => ({ content: two, totalElements: 2 }));
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('asks to sign in again when the session expired (401)', async () => {
    mockParcels(() => new HttpResponse(null, { status: 401 }));
    const value = auth();
    renderPage(<HistoryPage />, { path: '/customer/history', value });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));
    expect(value.login).toHaveBeenCalledWith('/customer/history');
  });

  it('falls back gracefully when cities, sizes or dates are missing', async () => {
    mockParcels(() => ({ content: [ownParcel({ sender: { name: 'A', phone: '0', address: '7 Lake Road', city: null }, recipient: { name: 'B', phone: '0', address: '', city: null },
      createdAt: null, parcel: { weightKg: null, category: 'Other', size: null } })], totalElements: 1 }));
    renderPage(<HistoryPage />, { path: '/customer/history' });
    const row = (await screen.findAllByRole('row'))[1];
    expect(row).toHaveTextContent('7 Lake Road → —');
    expect(within(row).getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });

  it('exports the loaded rows as CSV with spreadsheet formulas neutralised', async () => {
    mockParcels(() => ({ content: [...two, ownParcel({ id: 'p3', trackingRef: 'ZT-FORMULAXXX', recipient: { name: 'x', phone: '0', address: 'x', city: '=HYPERLINK("x")' } })], totalElements: 3 }));
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => { blob = value as Blob; return 'blob:synthetic'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    renderPage(<HistoryPage />, { path: '/customer/history' });
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: /Export CSV/ }));
    expect(click).toHaveBeenCalled();
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader(); // jsdom's Blob is read through its own FileReader
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob!);
    });
    const lines = text.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[0]).toBe('"Tracking number","From","To","Booked","Size","Weight","Status","Fee"');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe('"ZT-7K3QX9M2PA","Colombo 04","Kandy","29 Nov","Medium","5 kg","Out for delivery","LKR 1,030"');
    expect(lines[3]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(await screen.findByText('Exported 3 parcels to CSV')).toBeInTheDocument();
  });
});
