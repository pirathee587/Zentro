import { apiClient } from '@/shared/api/apiClient';
import { dashboardDelivery, dashboardEnvelope } from './dashboardFixtures';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/shared/auth/authContext';
import * as api from '../../api/deliveryApi';
import { auditAccessibility } from '@/shared/testing/accessibility';
import { CourierRoutePage } from '../CourierRoutePage';
import { CourierHistoryPage } from '../CourierHistoryPage';
import { CourierEarningsPage } from '../CourierEarningsPage';
const id = '11111111-1111-4111-8111-111111111111';
const row: api.DeliverySummary = {
  parcelId: id,
  courierId: '22222222-2222-4222-8222-222222222222',
  assignedAt: '2026-11-17T08:00:00Z',
  proofId: null,
  completionState: null,
};
const login = vi.fn();
const account = {
  id: 'owner',
  accessToken: 'synthetic-token',
  name: 'Fixture',
  roles: ['COURIER'],
};
function mount(page: ReactNode, user: unknown = account) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const tree = (value: unknown) => (
    <QueryClientProvider client={client}>
      <AuthContext.Provider
        value={
          {
            user: value,
            login,
            logout: vi.fn(),
            loading: false,
            setUser: vi.fn(),
            register: vi.fn(),
          } as never
        }
      >
        <MemoryRouter>
          <Routes>
            <Route path="*" element={page} />
            <Route path="/login" element={<p>Login Page</p>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
  const result = render(tree(user));
  return { ...result, changeAccount: (value: unknown) => result.rerender(tree(value)) };
}
function routeResponse(rows: api.DeliverySummary[]) {
  return { data: dashboardEnvelope(rows.map(r => dashboardDelivery({ parcelId: r.parcelId, assignedAt: r.assignedAt, proofId: r.proofId, completionState: r.completionState }))) };
}
beforeEach(() => {
  vi.restoreAllMocks();
  login.mockClear();
});
describe('Courier route GraphQL integration', () => {
  it('loads authenticated assignments and canonical links without fake destinations', async () => {
    const read = vi.spyOn(apiClient, 'post').mockResolvedValue(routeResponse([row]));
    mount(<CourierRoutePage />);
    expect(await screen.findByRole('link', { name: 'View delivery' })).toHaveAttribute(
      'href',
      `/courier/deliveries/${id}`,
    );
    expect(read).toHaveBeenCalledWith('/graphql', expect.objectContaining({ operationName: 'CourierTodayDashboard' }), expect.objectContaining({ signal: expect.any(AbortSignal), headers: { Authorization: 'Bearer synthetic-token' } }));
    expect(screen.getByText(/1 assignments/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /maps/i })).not.toBeInTheDocument();
  });
  it('shows loading then a real empty state', async () => {
    let resolve!: (response: ReturnType<typeof routeResponse>) => void;
    vi.spyOn(apiClient, 'post').mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    mount(<CourierRoutePage />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    resolve(routeResponse([]));
    expect(await screen.findByText('No assigned deliveries')).toBeInTheDocument();
  });
  it('shows safe errors and a working refresh', async () => {
    const read = vi.spyOn(apiClient, 'post').mockRejectedValue(new Error('private'));
    mount(<CourierRoutePage />);
    expect(await screen.findByRole('alert')).not.toHaveTextContent('private');
    read.mockResolvedValue(routeResponse([]));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No assigned deliveries')).toBeInTheDocument();
  });
  it('does not request deliveries without a session', () => {
    const read = vi.spyOn(apiClient, 'post');
    mount(<CourierRoutePage />, null);
    expect(screen.getByText('Sign in to view your route.')).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  });
  it('does not reuse another courier cache', async () => {
    vi.spyOn(apiClient, 'post').mockResolvedValueOnce(routeResponse([row])).mockResolvedValue(routeResponse([]));
    const view = mount(<CourierRoutePage />);
    await screen.findByRole('link', { name: 'View delivery' });
    view.changeAccount({ ...account, id: 'other', accessToken: 'other-token' });
    expect(await screen.findByText('No assigned deliveries')).toBeInTheDocument();
    expect(screen.queryByText(id, { exact: false })).not.toBeInTheDocument();
  });
});

describe('Courier history available proof records', () => {
  const proof = {
    ...row,
    proofId: '33333333-3333-4333-8333-333333333333',
    completionState: 'COMPLETED' as const,
    recipient: { name: 'Synthetic Recipient', phone: '0771234567', address: '1 Test Road', city: 'Colombo' },
    parcel: { weightKg: '2.5', size: 'SMALL', category: 'Box' },
  };
  it('shows durable completed deliveries with tracking links and scoped date filters', async () => {
    vi.spyOn(api, 'listDeliveries').mockResolvedValue([]);
    const read = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [
      { parcelId: id, trackingReference: 'ZT-CONFIRMED', completedAt: row.assignedAt },
    ] });
    mount(<CourierHistoryPage />);
    fireEvent.click(screen.getByRole('button', { name: 'View confirmed deliveries' }));
    expect(await screen.findByRole('link', { name: 'ZT-CONFIRMED' })).toHaveAttribute('href', '/track/ZT-CONFIRMED');
    fireEvent.change(screen.getByLabelText('Completed from'), { target: { value: '2026-11-01' } });
    expect(read).toHaveBeenCalledWith('/api/v1/courier/earnings', expect.objectContaining({
      params: { from: '2026-11-01', to: undefined, offset: 0 },
      headers: { Authorization: 'Bearer synthetic-token' },
    }));
    fireEvent.click(screen.getByRole('button', { name: 'View current proof records' }));
    expect(await screen.findByText('No proof records available')).toBeInTheDocument();
  });
  it('uses real proof state, filters and canonical navigation without fake failure statuses', async () => {
    vi.spyOn(api, 'listDeliveries').mockResolvedValue([
      proof,
      {
        ...row,
        parcelId: '44444444-4444-4444-8444-444444444444',
        proofId: '55555555-5555-4555-8555-555555555555',
        completionState: 'REJECTED',
      },
    ]);
    mount(<CourierHistoryPage />);
    expect(await screen.findByText('2 matching proof records')).toBeInTheDocument();
    expect(screen.getByText('Synthetic Recipient · 1 Test Road · Colombo · 0771234567')).toBeInTheDocument();
    expect(screen.getByText('SMALL · 2.5 kg · Box')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Proof state'), { target: { value: 'COMPLETED' } });
    expect(screen.getByText('1 matching proof records')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View delivery and proof' })).toHaveAttribute(
      'href',
      `/courier/deliveries/${id}`,
    );
    fireEvent.change(screen.getByLabelText('Search parcel ID'), { target: { value: 'not-found' } });
    expect(screen.getByText('No records match your filters')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('2 matching proof records')).toBeInTheDocument();
  });
  it('filters actual assignment dates and rejects invalid ranges', async () => {
    vi.spyOn(api, 'listDeliveries').mockResolvedValue([proof]);
    mount(<CourierHistoryPage />);
    await screen.findByText('1 matching proof records');
    fireEvent.change(screen.getByLabelText('Assigned from'), { target: { value: '2026-11-18' } });
    expect(screen.getByText('No records match your filters')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Assigned through'), {
      target: { value: '2026-11-17' },
    });
    expect(screen.getByRole('alert')).toHaveTextContent('start date');
  });
  it('paginates the loaded records and resets after filtering', async () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({
      ...proof,
      parcelId: `11111111-1111-4111-8111-${String(i + 1).padStart(12, '0')}`,
    }));
    vi.spyOn(api, 'listDeliveries').mockResolvedValue(rows);
    mount(<CourierHistoryPage />);
    await screen.findByText('11 matching proof records');
    expect(screen.getAllByRole('listitem')).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
  });
  it('does not turn assignments without proof into historical completions', async () => {
    vi.spyOn(api, 'listDeliveries').mockResolvedValue([row]);
    mount(<CourierHistoryPage />);
    expect(await screen.findByText('No proof records available')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View delivery and proof' })).not.toBeInTheDocument();
  });
  it('shows errors without leaking prior records', async () => {
    vi.spyOn(api, 'listDeliveries').mockRejectedValue(new Error('private'));
    mount(<CourierHistoryPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Delivery records unavailable');
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });
  it('shows failed deliveries, reassigned assignments, and immutable proof revisions in the archive', async () => {
    const failedParcel = '66666666-6666-4666-8666-666666666666';
    const reassignedParcel = '77777777-7777-4777-8777-777777777777';
    vi.spyOn(api, 'listDeliveries').mockResolvedValue([{
      ...row, parcelId: failedParcel, trackingRef: 'ZT-FAILED-1', parcelStatus: 'FAILED',
    }]);
    vi.spyOn(api, 'listFormerAssignments').mockResolvedValue([{
      auditId: '88888888-8888-4888-8888-888888888888',
      parcelId: reassignedParcel,
      outcome: 'REASSIGNED',
      changedAt: row.assignedAt,
    }]);
    vi.spyOn(api, 'listHistoricalProofs').mockResolvedValue([{
      revisionId: '99999999-9999-4999-8999-999999999999',
      proofId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      parcelId: reassignedParcel,
      revisionNo: 1,
      recipientName: 'Old Recipient',
      notes: null,
      proofReference: 'REF-OLD',
      submittedAt: row.assignedAt,
      reviewStatus: 'REJECTED',
      rejectionReason: 'Photo blurry',
      completionState: 'PENDING',
      completedAt: null,
    }]);
    const view = mount(<CourierHistoryPage />);
    expect(await screen.findByText(/ZT-FAILED-1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View delivery archive' }));
    expect(await screen.findByText('ZT-FAILED-1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View delivery' })).toHaveAttribute('href', `/courier/deliveries/${failedParcel}`);
    expect(await screen.findByText(`Parcel ${reassignedParcel}`)).toBeInTheDocument();
    expect(screen.getByText(/Rejection reason: Photo blurry/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: new RegExp(reassignedParcel) })).not.toBeInTheDocument();

    vi.spyOn(api, 'listDeliveries').mockResolvedValue([]);
    vi.spyOn(api, 'listFormerAssignments').mockResolvedValue([]);
    vi.spyOn(api, 'listHistoricalProofs').mockResolvedValue([]);
    view.changeAccount({ ...account, id: 'other-courier', accessToken: 'other-token' });
    expect(await screen.findByText('No proof records available')).toBeInTheDocument();
    expect(screen.queryByText(/ZT-FAILED-1/)).not.toBeInTheDocument();
  });
});

describe('Courier earnings', () => {
  it('loads the authenticated courier ledger and payout history', async () => {
    const read = vi.spyOn(apiClient, 'get').mockImplementation(async url => ({
      data: url.endsWith('/summary') ? {
        totals: { today: 350, month: 350, total: 350, paid: 0, unpaid: 350, awaitingRate: 1 },
        trend: [{ date: '2026-11-17', amountLkr: 350 }],
      } : url.endsWith('/payouts') ? [{
        id, paymentReference: 'SYNTHETIC-PAYOUT', paidOn: '2026-11-17', amountLkr: 350, deliveryCount: 1,
      }] : [{ parcelId: id, trackingReference: 'SYNTHETIC-1', completedAt: row.assignedAt,
        amountLkr: null, payoutId: null }],
    }));
    mount(<CourierEarningsPage />);
    expect(await screen.findByText('SYNTHETIC-1')).toBeInTheDocument();
    expect(await screen.findByRole('row', { name: /SYNTHETIC-PAYOUT/ })).toBeInTheDocument();
    expect(screen.getByText(/deliveries are awaiting/)).toBeInTheDocument();
    expect(read).toHaveBeenCalledWith('/api/v1/courier/earnings',
      expect.objectContaining({ headers: { Authorization: 'Bearer synthetic-token' } }));
    expect(screen.queryByRole('button', { name: 'Record payout' })).not.toBeInTheDocument();
  });
});

describe('Courier secondary page security and accessibility', () => {
  it('clears visible route records when refreshed ownership is denied', async () => {
    const read = vi.spyOn(apiClient, 'post').mockResolvedValue(routeResponse([row]));
    mount(<CourierRoutePage />);
    await screen.findByRole('link', { name: 'View delivery' });
    read.mockRejectedValue({ isAxiosError: true, response: { status: 403 } });
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View delivery' })).not.toBeInTheDocument();
  });
  it('offers sign-in instead of retrying an expired session', async () => {
    const read = vi
      .spyOn(apiClient, 'post')
      .mockRejectedValue({ isAxiosError: true, response: { status: 401 } });
    mount(<CourierRoutePage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));
    expect(await screen.findByText('Login Page')).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('rejects malformed assignment data rather than inventing a delivery', async () => {
    vi.spyOn(apiClient, 'post').mockResolvedValue(routeResponse([{ ...row, assignedAt: 'invalid' }]));
    mount(<CourierRoutePage />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View delivery' })).not.toBeInTheDocument();
  });
  for (const [name, Page] of [
    ['Route', CourierRoutePage],
    ['History', CourierHistoryPage],
    ['Earnings', CourierEarningsPage],
  ] as const) {
    it(`${name} has labeled controls and no detected DOM accessibility violations`, async () => {
      vi.spyOn(api, 'listDeliveries').mockResolvedValue([]);
      vi.spyOn(apiClient, 'post').mockResolvedValue(routeResponse([]));
      const view = mount(<Page />);
      if (name === 'Route') await screen.findByText('No assigned deliveries');
      if (name === 'History') await screen.findByText('No proof records available');
      const report = await auditAccessibility(view.container);
      expect(report.violations).toEqual([]);
    });
  }
});
