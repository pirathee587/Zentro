import { describe, expect, it, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/shared/auth/authContext';
import { WorkloadPage } from '../WorkloadPage';
import * as workloadApi from '../../api/workloadApi';
import * as courierAdminApi from '../../api/courierAdminApi';

const response = {
  items: [{
    courierId: '11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    name: 'Kamal Silva',
    active: true,
    accountStatus: 'ACTIVE',
    assignmentCount: 4,
    availability: 'AVAILABLE' as const,
  }],
  total: 1,
  overloadConfigured: false as const,
};

const auth = {
  user: { id: 'dispatcher', name: 'Dispatcher', roles: ['DISPATCHER' as const], accessToken: 'token' },
  setUser: vi.fn(), login: vi.fn(), register: vi.fn(), logout: vi.fn(), loading: false,
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><AuthContext.Provider value={auth as never}>
    <MemoryRouter><WorkloadPage /></MemoryRouter>
  </AuthContext.Provider></QueryClientProvider>);
}

describe('WorkloadPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(courierAdminApi, 'listCouriersAdmin').mockResolvedValue([]);
  });

  it('renders live counts, avatar initials, badges and hides UUIDs', async () => {
    vi.spyOn(workloadApi, 'getCourierWorkload').mockResolvedValue(response);
    vi.spyOn(courierAdminApi, 'listCouriersAdmin').mockResolvedValue([
      {
        id: '11111111-1111-4111-8111-111111111111',
        userId: '22222222-2222-4222-8222-222222222222',
        email: 'kamal@swiftdrop.test',
        name: 'Kamal Silva',
        phone: '+94771234567',
        active: true,
        accountStatus: 'ACTIVE',
        assignedZone: 'Colombo Central',
        vehicleType: 'MOTORCYCLE',
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ]);
    renderPage();
    expect(await screen.findByText('Kamal Silva')).toBeInTheDocument();
    const card = screen.getByTestId('workload-card');
    expect(within(card).getByText('KS')).toBeInTheDocument();
    expect(within(card).getByText('4')).toBeInTheDocument();
    expect(within(card).getByText('Colombo Central')).toBeInTheDocument();
    expect(within(card).getByText('Motorcycle')).toBeInTheDocument();
    expect(within(card).getByText('Account: ACTIVE')).toBeInTheDocument();
    expect(within(card).getByText('Eligibility: Active')).toBeInTheDocument();
    expect(within(card).getByText('Overload rule unavailable')).toBeInTheDocument();
    expect(card.textContent).not.toContain('11111111-1111-4111-8111-111111111111');
  });

  it('renders summary counts for total, available and unavailable couriers', async () => {
    vi.spyOn(workloadApi, 'getCourierWorkload').mockResolvedValue({
      items: [
        ...response.items,
        {
          courierId: '33333333-3333-4333-8333-333333333333',
          userId: '44444444-4444-4444-8444-444444444444',
          name: 'Nimal Perera',
          active: false,
          accountStatus: 'ACTIVE',
          assignmentCount: 0,
          availability: 'UNAVAILABLE' as const,
        },
      ],
      total: 2,
      overloadConfigured: false as const,
    });
    renderPage();
    await screen.findByText('Kamal Silva');
    const summary = screen.getByRole('region', { name: 'Workload summary' });
    expect(summary).toHaveTextContent('Total couriers2');
    expect(summary).toHaveTextContent('Available1');
    expect(summary).toHaveTextContent('Unavailable1');
  });

  it('passes filters, clears empty filters and supports refresh', async () => {
    const fetch = vi.spyOn(workloadApi, 'getCourierWorkload').mockResolvedValue(response);
    renderPage();
    await screen.findByText('Kamal Silva');
    fireEvent.change(screen.getByLabelText('Search workload'), { target: { value: 'Kamal' } });
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      { search: 'Kamal', availability: undefined }, 'token', expect.anything(),
    ));
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh workload' }));
    await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(1));
  });

  it('shows dependency failures with retry and empty state', async () => {
    const spy = vi.spyOn(workloadApi, 'getCourierWorkload').mockRejectedValue(new Error('down'));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load courier workload');
    spy.mockResolvedValue({ items: [], total: 0, overloadConfigured: false });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No couriers found')).toBeInTheDocument();
  });
});
