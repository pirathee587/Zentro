import * as workloadApi from '../../api/workloadApi';
import * as adminApi from '../../api/adminApi';
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/shared/auth/authContext';
import { CouriersPage } from '../CouriersPage';
import * as courierAdminApi from '../../api/courierAdminApi';
import type { CourierProfile } from '@/portals/courier/api/courierApi';

const mockCouriers: CourierProfile[] = [
  {
    id: 'cp-1',
    userId: 'usr-1',
    email: 'kamal.courier@zentro.lk',
    name: 'Kamal Silva',
    phone: '+94711112222',
    active: true,
    accountStatus: 'ACTIVE',
    assignedZone: 'Colombo Central',
    vehicleType: 'VAN',
    createdAt: '2026-10-10T10:00:00Z',
    updatedAt: '2026-10-25T11:00:00Z',
  },
  {
    id: 'cp-2',
    userId: 'usr-2',
    email: 'nimal.courier@zentro.lk',
    name: 'Nimal Fernando',
    phone: '+94722223333',
    active: false,
    accountStatus: 'ACTIVE',
    assignedZone: 'Kandy Hub',
    vehicleType: 'MOTORCYCLE',
    createdAt: '2026-10-12T09:00:00Z',
    updatedAt: '2026-10-26T12:00:00Z',
  },
];

const mockDispatcherAuth = {
  user: {
    id: 'dispatcher-1',
    name: 'Dilshan Dispatcher',
    roles: ['DISPATCHER' as const],
    accessToken: 'mock-dispatcher-token',
  },
  setUser: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  loading: false,
};

function renderComponent() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={mockDispatcherAuth as never}>
        <MemoryRouter>
          <CouriersPage />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

describe('CouriersPage (Dispatcher Portal)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(workloadApi, 'getCourierWorkload').mockResolvedValue({
      items: mockCouriers.map((courier, index) => ({
        courierId: courier.id,
        userId: courier.userId,
        name: courier.name ?? null,
        active: courier.active,
        accountStatus: courier.accountStatus,
        assignmentCount: index === 0 ? 4 : 0,
        availability: 'AVAILABLE' as const,
      })),
      total: 2,
      overloadConfigured: false,
    });
  });

  it('renders registered courier directory with operational details', async () => {
    vi.spyOn(courierAdminApi, 'listCouriersAdmin').mockResolvedValue(mockCouriers);

    renderComponent();

    await waitFor(() => {
      expect(screen.queryByText('Loading courier directory…')).not.toBeInTheDocument();
    });

    expect(screen.getByText('Kamal Silva')).toBeInTheDocument();
    expect(screen.getByText('kamal.courier@zentro.lk • +94711112222')).toBeInTheDocument();
    expect(screen.getByText('Colombo Central')).toBeInTheDocument();
    expect(screen.getByText('VAN')).toBeInTheDocument();

    expect(screen.getByText('Nimal Fernando')).toBeInTheDocument();
    expect(screen.getByText('Kandy Hub')).toBeInTheDocument();
    expect(screen.getByText('MOTORCYCLE')).toBeInTheDocument();
  });

  it('opens edit modal and submits courier operational updates', async () => {
    vi.spyOn(courierAdminApi, 'listCouriersAdmin').mockResolvedValue(mockCouriers);
    const updateSpy = vi.spyOn(courierAdminApi, 'updateCourierAdmin').mockResolvedValue({
      ...mockCouriers[0],
      assignedZone: 'Galle Zone',
      vehicleType: 'TRUCK',
    });

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText('Kamal Silva')).toBeInTheDocument();
    });

    const editBtns = screen.getAllByRole('button', { name: /Edit profile for/i });
    fireEvent.click(editBtns[0]);

    // Modal should be open
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Edit Courier Profile' })).toBeInTheDocument();

    const zoneInput = screen.getByLabelText(/Assigned Delivery Zone/i);
    const vehicleSelect = screen.getByLabelText(/Vehicle Category/i);

    fireEvent.change(zoneInput, { target: { value: 'Galle Zone' } });
    fireEvent.change(vehicleSelect, { target: { value: 'TRUCK' } });

    const saveBtn = screen.getByRole('button', { name: 'Save Changes' });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'cp-1',
        {
          active: true,
          assignedZone: 'Galle Zone',
          vehicleType: 'TRUCK',
          name: 'Kamal Silva',
          phone: '+94711112222',
        },
        'mock-dispatcher-token',
      );
    });

    expect(await screen.findByText('Courier profile successfully updated.')).toBeInTheDocument();
  });

  it('filters couriers when search text or status is changed', async () => {
    const listSpy = vi
      .spyOn(courierAdminApi, 'listCouriersAdmin')
      .mockResolvedValue([mockCouriers[0]]);

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText('Kamal Silva')).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText(/Search by name, email, phone…/i);
    fireEvent.change(searchInput, { target: { value: 'Kamal' } });

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({ search: 'Kamal' }),
        'mock-dispatcher-token',
        expect.anything(),
      );
    });
  });
  it('shows recorded workload and performs activation through the existing API', async () => {
    vi.spyOn(courierAdminApi, 'listCouriersAdmin').mockResolvedValue(mockCouriers);
    const update = vi
      .spyOn(courierAdminApi, 'updateCourierAdmin')
      .mockResolvedValue({ ...mockCouriers[0], active: false });
    renderComponent();
    expect(await screen.findByText('4')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate Kamal Silva' }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('cp-1', { active: false }, 'mock-dispatcher-token'),
    );
  });
  it('shows an honest empty directory instead of sample people', async () => {
    vi.spyOn(courierAdminApi, 'listCouriersAdmin').mockResolvedValue([]);
    renderComponent();
    expect(await screen.findByText('No couriers match these filters')).toBeInTheDocument();
    expect(screen.queryByText('Saman Perera')).not.toBeInTheDocument();
  });
  it('supports keyboard tab navigation and embeds Users and Merchants without nested main landmarks', async () => {
    vi.spyOn(courierAdminApi, 'listCouriersAdmin').mockResolvedValue([]);
    vi.spyOn(adminApi, 'listUsers').mockResolvedValue([]);
    vi.spyOn(adminApi, 'listMerchantApplications').mockResolvedValue([]);
    renderComponent();
    const couriers = screen.getByRole('tab', { name: 'Couriers' });
    expect(screen.getByRole('button', { name: /\+ Add Courier/i })).toBeInTheDocument();
    fireEvent.keyDown(couriers, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Users' })).toHaveFocus();
    expect(
      await screen.findByRole('heading', { name: 'User management', level: 2 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /\+ Add Courier/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Users' }), {
      key: 'ArrowRight',
    });
    expect(
      await screen.findByRole('heading', { name: 'Merchant applications', level: 2 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /\+ Add Courier/i })).not.toBeInTheDocument();
    expect(await screen.findByText('No applications match these filters.')).toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('deletes a courier after confirmation, prevents duplicate submits and refreshes lists', async () => {
    vi.spyOn(courierAdminApi, 'listCouriersAdmin').mockResolvedValue(mockCouriers);
    let resolveDelete!: () => void;
    const deleteSpy = vi
      .spyOn(courierAdminApi, 'deleteCourierAdmin')
      .mockImplementation(() => new Promise<void>((resolve) => { resolveDelete = resolve; }));

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={mockDispatcherAuth as never}>
          <MemoryRouter>
            <CouriersPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Delete Nimal Fernando' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Nimal Fernando');

    const confirmBtn = screen.getByRole('button', { name: 'Delete Courier' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledTimes(1));
    expect(deleteSpy).toHaveBeenCalledWith('cp-2', 'mock-dispatcher-token');

    resolveDelete();

    expect(
      await screen.findByText('Courier Nimal Fernando has been removed from active dispatch.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['dispatcher', 'couriers'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['dispatcher', 'workload'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['dispatcher', 'eligible-couriers'] });
  });

  it('displays error and keeps modal open when deletion is blocked by active deliveries', async () => {
    vi.spyOn(courierAdminApi, 'listCouriersAdmin').mockResolvedValue(mockCouriers);
    vi.spyOn(courierAdminApi, 'deleteCourierAdmin').mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 409,
        data: {
          message:
            'Cannot delete courier Kamal Silva while they have 2 ongoing deliveries. Reassign or complete active deliveries first.',
        },
      },
    });

    renderComponent();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Kamal Silva' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Kamal Silva');

    fireEvent.click(screen.getByRole('button', { name: 'Delete Courier' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cannot delete courier Kamal Silva while they have 2 ongoing deliveries',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('closes Add Courier modal and shows creation success even if post-creation refresh fails', async () => {
    const listSpy = vi
      .spyOn(courierAdminApi, 'listCouriersAdmin')
      .mockResolvedValueOnce(mockCouriers);
    vi.spyOn(adminApi, 'createCourier').mockResolvedValue({
      id: 'cp-3',
      userId: 'usr-3',
      email: 'new.courier@gmail.com',
      name: 'New Courier',
      phone: null,
      active: true,
      accountStatus: 'ACTIVE',
      assignedZone: 'Colombo Central',
      vehicleType: 'MOTORCYCLE',
    });

    renderComponent();
    expect(await screen.findByText('Kamal Silva')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /\+ Add Courier/i }));
    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'New Courier' } });
    fireEvent.change(screen.getByLabelText(/Courier Real Gmail/i), {
      target: { value: 'new.courier@gmail.com' },
    });

    listSpy.mockRejectedValueOnce(new Error('Temporary refresh error'));
    fireEvent.click(screen.getByRole('button', { name: /Create Courier & Send Password/i }));

    expect(
      await screen.findByText(/Courier created! Temporary credentials sent to new\.courier@gmail\.com/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Add New Courier' })).not.toBeInTheDocument();
  });
});
