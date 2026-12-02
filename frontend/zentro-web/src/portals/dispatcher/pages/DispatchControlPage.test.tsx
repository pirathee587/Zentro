import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/shared/auth/authContext';
import { apiClient } from '@/shared/api/apiClient';
import { DispatchControlPage } from './DispatchControlPage';

const parcelId = '11111111-1111-4111-8111-111111111111';
const courierId = '22222222-2222-4222-8222-222222222222';
const parcel = {
  parcelId,
  trackingReference: 'LIVE-PARCEL',
  pickupSummary: 'Colombo',
  dropoffSummary: 'Kandy',
  createdAt: '2026-11-16T10:00:00Z',
};
const courier = {
  courierId,
  userId: parcelId,
  name: 'Live Courier',
  active: true,
  accountStatus: 'ACTIVE',
  assignmentCount: 12,
  availability: 'AVAILABLE',
};
let incomplete = false;
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider
        value={{ user: { id: 'dispatcher', accessToken: 'test' }, loading: false } as never}
      >
        <MemoryRouter>
          <DispatchControlPage />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.restoreAllMocks();
  incomplete = false;
  vi.spyOn(apiClient, 'get').mockImplementation(async (url) => {
    if (url === '/api/v1/dispatch/queue')
      return {
        data: {
          items: [parcel],
          total: incomplete ? null : 1,
          matchingTotal: incomplete ? null : 1,
          complete: !incomplete,
        },
      } as never;
    if (url === '/api/v1/dispatch/workload')
      return { data: { items: [courier], total: 1, overloadConfigured: false } } as never;
    if (url === '/api/v1/dispatch/eligible-couriers')
      return {
        data: [
          {
            id: courierId,
            userId: parcelId,
            name: 'Live Courier',
            active: true,
            accountStatus: 'ACTIVE',
          },
        ],
      } as never;
    return { data: [] } as never;
  });
});
describe('Dispatcher dashboard', () => {
  it('uses service totals and honest labels without invented capacity or activity', async () => {
    mount();
    expect(await screen.findByText('LIVE-PARCEL')).toBeInTheDocument();
    expect(
      within(screen.getByRole('article', { name: 'Recorded assignments' })).getByText('12'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('article', { name: 'Available couriers' })).getByText('1'),
    ).toBeInTheDocument();
    expect(screen.getByRole('table')).toHaveTextContent('Colombo');
    expect(screen.getByRole('table')).toHaveTextContent('Unavailable');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByText(/notification attempts failed/)).not.toBeInTheDocument();
  });
  it('keeps incomplete totals unavailable instead of treating them as zero', async () => {
    incomplete = true;
    mount();
    await screen.findByText('LIVE-PARCEL');
    expect(
      within(screen.getByRole('article', { name: 'Unassigned parcels' })).getByText('Unavailable'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Incomplete source snapshot/)).toBeInTheDocument();
  });
  it('shows loading and error states without sample data', async () => {
    vi.mocked(apiClient.get).mockRejectedValue(new Error('Offline'));
    mount();
    expect(screen.getAllByText('Loading…')).toHaveLength(3);
    expect(await screen.findAllByRole('alert')).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(3);
    expect(screen.queryByText('LIVE-PARCEL')).not.toBeInTheDocument();
  });
  it('uses the existing eligible-courier confirmation and assignment API', async () => {
    vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Assign LIVE-PARCEL' }));
    await screen.findByRole('option', { name: /Live Courier/ });
    fireEvent.change(screen.getByLabelText('Courier'), { target: { value: courierId } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm assignment' }));
    expect(await screen.findByText('Delivery assigned successfully.')).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledWith(
      '/api/v1/dispatch/assignments',
      { parcelId, courierId },
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test' }),
      }),
    );
  });
  it('renders empty sections and actual zero totals', async () => {
    vi.mocked(apiClient.get).mockImplementation(
      async (url) =>
        ({
          data:
            url === '/api/v1/dispatch/queue'
              ? { items: [], total: 0, matchingTotal: 0, complete: true }
              : url === '/api/v1/dispatch/workload'
                ? { items: [], total: 0, overloadConfigured: false }
                : [],
        }) as never,
    );
    mount();
    expect(await screen.findByText('All clear — no parcels waiting.')).toBeInTheDocument();
    expect(screen.getByText('No couriers to display.')).toBeInTheDocument();
    expect(
      within(screen.getByRole('article', { name: 'Unassigned parcels' })).getByText('0'),
    ).toBeInTheDocument();
  });
  it('displays eligible and disabled ineligible couriers without UUIDs and disambiguates identical names', async () => {
    const c1 = '22222222-2222-4222-8222-222222222221';
    const c2 = '22222222-2222-4222-8222-222222222222';
    const c3 = '22222222-2222-4222-8222-222222222223';
    vi.mocked(apiClient.get).mockImplementation(async (url) => {
      if (url === '/api/v1/dispatch/queue') {
        return { data: { items: [parcel], total: 1, matchingTotal: 1, complete: true } } as never;
      }
      if (url === '/api/v1/dispatch/workload') {
        return { data: { items: [courier], total: 1, overloadConfigured: false } } as never;
      }
      if (url === '/api/v1/dispatch/eligible-couriers') {
        return {
          data: [
            {
              id: c1,
              userId: parcelId,
              email: 'pavithan.active@example.com',
              name: 'Pushpanesan Pavithan',
              phone: '+94771111111',
              active: true,
              accountStatus: 'ACTIVE',
              assignedZone: 'Colombo Central',
              vehicleType: 'MOTORCYCLE',
              assignmentCount: 7,
              maxWorkload: 10,
              availability: 'AVAILABLE',
              eligible: true,
              ineligibilityReason: null,
            },
            {
              id: c2,
              userId: parcelId,
              email: 'pavithan.full@example.com',
              name: 'Pushpanesan Pavithan',
              phone: '+94772222222',
              active: true,
              accountStatus: 'ACTIVE',
              assignedZone: 'Colombo Central',
              vehicleType: 'VAN',
              assignmentCount: 10,
              maxWorkload: 10,
              availability: 'AVAILABLE',
              eligible: false,
              ineligibilityReason: 'Workload limit reached (10/10)',
            },
            {
              id: c3,
              userId: parcelId,
              email: 'inactive@example.com',
              name: 'Kirusigan',
              phone: '+94773333333',
              active: false,
              accountStatus: 'ACTIVE',
              assignedZone: 'Kandy',
              vehicleType: 'CAR',
              assignmentCount: 0,
              maxWorkload: 10,
              availability: 'UNAVAILABLE',
              eligible: false,
              ineligibilityReason: 'Courier profile inactive',
            },
          ],
        } as never;
      }
      return { data: [] } as never;
    });
    vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Assign LIVE-PARCEL' }));
    const optActive = (await screen.findByRole('option', {
      name: /pavithan\.active@example\.com/,
    })) as HTMLOptionElement;
    const optFull = screen.getByRole('option', {
      name: /pavithan\.full@example\.com/,
    }) as HTMLOptionElement;
    const optInactive = screen.getByRole('option', {
      name: /Kirusigan/,
    }) as HTMLOptionElement;

    expect(optActive.disabled).toBe(false);
    expect(optActive.textContent).toContain('Colombo Central');
    expect(optActive.textContent).toContain('7/10 assigned');
    expect(optActive.textContent).not.toContain(c1);

    expect(optFull.disabled).toBe(true);
    expect(optFull.textContent).toContain('Workload limit reached (10/10)');
    expect(optFull.textContent).not.toContain(c2);

    expect(optInactive.disabled).toBe(true);
    expect(optInactive.textContent).toContain('Courier profile inactive');
    expect(optInactive.textContent).not.toContain(c3);

    fireEvent.change(screen.getByLabelText('Courier'), { target: { value: c1 } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm assignment' }));
    expect(await screen.findByText('Delivery assigned successfully.')).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledWith(
      '/api/v1/dispatch/assignments',
      { parcelId, courierId: c1 },
      expect.any(Object),
    );
  });
});
