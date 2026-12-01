import { http, HttpResponse, delay } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/shared/testing/mocks/server';
import { setAccessToken } from '@/shared/api/apiClient';
import { CustomerDashboard } from '../CustomerDashboard';
import { delivery, inboxItem, renderPage, summary, TOKEN } from './fixtures';

type GraphqlBody = { query: string; variables?: Record<string, unknown> };
let operations: GraphqlBody[] = [];

function mockGraphql(overview: Record<string, unknown> | 'error', fee: Record<string, unknown> | 'error' = {
  fee: 1072, formattedFee: 'LKR 1,072', currency: 'LKR', estimatedDays: 2, breakdown: { baseFee: 650, weightFee: 116, distanceSurcharge: 306, expressFee: 0 },
}) {
  server.use(http.post('*/graphql', async ({ request }) => {
    const body = await request.json() as GraphqlBody;
    operations.push(body);
    if (body.query.includes('dashboardFeeEstimate')) {
      return fee === 'error' ? HttpResponse.json({ errors: [{ message: 'Pricing unavailable' }] }) : HttpResponse.json({ data: { dashboardFeeEstimate: fee } });
    }
    if (overview === 'error') return HttpResponse.json({ errors: [{ message: 'S4 unavailable' }] });
    return HttpResponse.json({ data: overview });
  }));
}
const mockInbox = (items: unknown[] | 'error' | 503) => server.use(http.get('*/api/v1/notifications', () => (
  items === 'error' ? new HttpResponse(null, { status: 500 }) : items === 503 ? new HttpResponse(null, { status: 503 })
    : HttpResponse.json({ items, unread: items.length, total: items.length, page: 0 }))));
const overview = (extra: Record<string, unknown> = {}) => ({
  customerDashboardSummary: summary(), customerLiveDelivery: delivery(),
  myDeliveries: { items: [delivery(), delivery({ id: 'p2', trackingRef: 'ZT-TSS9BHJ6AX', rawStatus: 'CREATED', status: 'CREATED', fee: 1630, recipient: { name: 'R', phone: '0', address: 'x', city: 'Jaffna' } })] },
  ...extra,
});
const overviewOperations = () => operations.filter((operation) => operation.query.includes('customerDashboardSummary'));

beforeEach(() => { operations = []; window.localStorage.clear(); mockInbox([inboxItem()]); });
afterEach(() => setAccessToken(undefined));

describe('Customer dashboard', () => {
  it('loads stat cards, live tracking and recent shipments with ONE GraphQL request', async () => {
    mockGraphql(overview());
    renderPage(<CustomerDashboard />);
    expect(await screen.findByText('This month\'s spend')).toBeInTheDocument();
    expect(overviewOperations()).toHaveLength(1);
    const query = overviewOperations()[0].query;
    expect(query).toContain('customerLiveDelivery');
    expect(query).toMatch(/myDeliveries\(page: 1, size: 4, customerOnly: true\)/);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Welcome back, Amara');
    expect(screen.getByText('You have 6 active parcels. One is out for delivery today.')).toBeInTheDocument();
    expect(screen.getByText('8,700')).toBeInTheDocument();
    expect(screen.getByText('2 moving · 4 awaiting pickup')).toBeInTheDocument();
  });

  it('shows skeletons while loading and an error with Retry (never placeholder numbers) when S4 fails', async () => {
    server.use(http.post('*/graphql', async () => { await delay(50); return HttpResponse.json({ errors: [{ message: 'S4 unavailable' }] }); }));
    renderPage(<CustomerDashboard />);
    expect(screen.getByText('Loading your dashboard…')).toBeInTheDocument();
    const alert = await screen.findByText("We couldn't load your dashboard");
    expect(screen.queryByText('8,700')).not.toBeInTheDocument();
    mockGraphql(overview());
    await userEvent.click(within(alert.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('8,700')).toBeInTheDocument();
  });

  it('renders the live parcel: 5-step bar with real milestone times, facts, courier and actions', async () => {
    mockGraphql(overview());
    renderPage(<CustomerDashboard />);
    const steps = await screen.findByRole('list', { name: 'Delivery progress' });
    const items = within(steps).getAllByRole('listitem');
    expect(items.map((item) => item.className.replace('sw-step ', ''))).toEqual(['done', 'done', 'done', 'cur', 'todo']);
    expect(items[0]).toHaveTextContent('29 Nov, 13:09');
    expect(items[3]).toHaveAttribute('aria-current', 'step');
    expect(items[4]).toHaveTextContent('Expected');
    expect(screen.getAllByText('ZT-7K3QX9M2PA')[0]).toBeInTheDocument();
    expect(screen.getAllByText('Out for delivery').length).toBeGreaterThan(0);
    expect(screen.getByText('Pushpanesan Pavithan')).toBeInTheDocument();
    expect(screen.getByText('Motorcycle · Colombo Central')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call courier/ })).toHaveAttribute('href', 'tel:+94770000000');
    expect(screen.getByRole('link', { name: /Report problem/ })).toHaveAttribute('href', '/customer/support/report?ref=ZT-7K3QX9M2PA');
    expect(screen.getByRole('link', { name: /^Receipt$/ })).toHaveAttribute('href', '/customer/receipts?ref=ZT-7K3QX9M2PA');
  });

  it('hides the courier until the assignment is accepted (and never offers a call without a phone)', async () => {
    mockGraphql(overview({ customerLiveDelivery: delivery({ courier: { name: 'Pending Courier', phone: '0770000000', assignmentStatus: 'PENDING' } }) }));
    renderPage(<CustomerDashboard />);
    expect(await screen.findByText('Courier not assigned yet')).toBeInTheDocument();
    expect(screen.queryByText('Pending Courier')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Call courier/ })).not.toBeInTheDocument();
  });

  it('refreshes live tracking and reports a failed refresh with Retry', async () => {
    mockGraphql(overview());
    renderPage(<CustomerDashboard />);
    await screen.findByText('Pushpanesan Pavithan');
    mockGraphql('error');
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('Live tracking is unavailable')).toBeInTheDocument();
    expect(overviewOperations()).toHaveLength(2);
  });

  it('shows an empty live card and empty shipments for a new customer', async () => {
    mockGraphql({ customerDashboardSummary: summary({ activeCount: 0, awaitingPickupCount: 0, inTransitCount: 0, totalParcels: 0, monthlyFees: [], totalFees: [] }),
      customerLiveDelivery: null, myDeliveries: { items: [] } });
    renderPage(<CustomerDashboard />);
    expect(await screen.findByText('Nothing on the move right now')).toBeInTheDocument();
    expect(screen.getByText('No shipments yet')).toBeInTheDocument();
    expect(screen.getByText('No parcels on the move right now.')).toBeInTheDocument();
  });

  it('lists recent shipments; a row opens tracking and View all opens History', async () => {
    mockGraphql(overview());
    renderPage(<CustomerDashboard />);
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('Colombo 04 → Jaffna')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View all/ })).toHaveAttribute('href', '/customer/history');
    await userEvent.click(within(table).getByText('Colombo 04 → Jaffna'));
    expect(screen.getByTestId('location')).toHaveTextContent('/customer/track/ZT-TSS9BHJ6AX');
  });

  it('shows the latest S5 inbox entries as recent activity and keeps working when the inbox fails', async () => {
    mockGraphql(overview());
    const { unmount } = renderPage(<CustomerDashboard />);
    expect(await screen.findByText('ZT-7K3QX9M2PA is on its way to Kandy')).toBeInTheDocument();
    unmount();
    mockInbox('error');
    renderPage(<CustomerDashboard />);
    expect(await screen.findByText('Could not load updates')).toBeInTheDocument();
    expect(await screen.findByText('Pushpanesan Pavithan')).toBeInTheDocument();
  });

  it('estimates the fee through GraphQL (debounced) and carries the values to Send parcel', async () => {
    mockGraphql(overview());
    renderPage(<CustomerDashboard />);
    expect(await screen.findByText('LKR 1,072')).toBeInTheDocument();
    expect(screen.getByText('LKR 306')).toBeInTheDocument();
    const weight = screen.getByLabelText('Weight (kg)');
    await userEvent.clear(weight);
    await userEvent.type(weight, '3.5');
    await userEvent.selectOptions(screen.getByLabelText('Destination'), 'SAME_CITY');
    await userEvent.click(screen.getByRole('radio', { name: /Large/ }));
    await waitFor(() => expect(operations.some((op) => op.query.includes('dashboardFeeEstimate')
      && op.variables?.weightKg === 3.5 && op.variables?.destinationType === 'SAME_CITY')).toBe(true), { timeout: 3000 });
    await userEvent.click(screen.getByRole('button', { name: /Continue to send/ }));
    expect(screen.getByTestId('location')).toHaveTextContent('/customer/send?size=LARGE&weight=3.5&destination=SAME_CITY');
  });

  it('validates the quick-estimate weight and offers Retry when pricing fails', async () => {
    mockGraphql(overview(), 'error');
    renderPage(<CustomerDashboard />);
    expect(await screen.findByText('Could not calculate the fee.')).toBeInTheDocument();
    const weight = screen.getByLabelText('Weight (kg)');
    await userEvent.clear(weight);
    await userEvent.type(weight, '25');
    expect(screen.getByText('Weight must be between 0.1 and 20 kg.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue to send/ })).toBeDisabled();
  });

  it('counts open reports sent from this device, otherwise shows awaiting pickup', async () => {
    mockGraphql(overview());
    const { unmount } = renderPage(<CustomerDashboard />);
    expect(await screen.findByText('Awaiting pickup')).toBeInTheDocument();
    unmount();
    window.localStorage.setItem('swiftdrop-tickets:synthetic-customer', JSON.stringify(['t1', 't2']));
    server.use(http.get('*/api/v1/support/tickets/:id', ({ params }) => HttpResponse.json({
      id: params.id, ticketNumber: `ZT-SUP-${params.id}`, subject: 's', category: 'delivery', message: 'm',
      status: params.id === 't1' ? 'Open' : 'Resolved', createdAt: '2026-11-29T00:00:00Z', formattedCreatedAt: '' })));
    renderPage(<CustomerDashboard />);
    const card = (await screen.findByText('Open reports')).closest('article') as HTMLElement;
    await waitFor(() => expect(within(card).getByText('1')).toBeInTheDocument());
  });

  it('sends the customer JWT with every dashboard request', async () => {
    const auths: (string | null)[] = [];
    server.use(http.post('*/graphql', async ({ request }) => {
      auths.push(request.headers.get('Authorization'));
      const body = await request.json() as GraphqlBody;
      return HttpResponse.json({ data: body.query.includes('dashboardFeeEstimate') ? { dashboardFeeEstimate: null } : overview() });
    }));
    renderPage(<CustomerDashboard />);
    await screen.findByText('Pushpanesan Pavithan');
    expect(auths.length).toBeGreaterThan(0);
    expect(new Set(auths)).toEqual(new Set([`Bearer ${TOKEN}`]));
  });
});
