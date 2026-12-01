/** Test-only fixtures and render helper for the redesigned customer pages (never imported by src code). */
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { AuthContext, type Auth } from '@/shared/auth/authContext';
import { setAccessToken } from '@/shared/api/apiClient';
import { ToastProvider } from '../../components/Toast';
import { LocationProbe } from './LocationProbe';

export const TOKEN = 'synthetic-customer-jwt';

export function auth(overrides: Partial<Auth> = {}): Auth {
  return {
    user: { id: 'synthetic-customer', name: 'Amara Fernando', email: 'amara@example.test', roles: ['CUSTOMER'], accessToken: TOKEN },
    setUser: vi.fn(), login: vi.fn(async () => undefined), register: vi.fn(async () => undefined), logout: vi.fn(async () => undefined),
    loading: false, ...overrides,
  };
}

/** Renders `ui` at `path` (matched by `route`) with Query, Auth, Toast and a location probe. */
export function renderPage(ui: ReactElement, { path = '/customer', route = '*', value = auth(), state }: {
  path?: string; route?: string; value?: Auth; state?: unknown;
} = {}) {
  setAccessToken(TOKEN);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={value}>
        <ToastProvider>
          <MemoryRouter initialEntries={[{ pathname: path.split('?')[0], search: path.includes('?') ? `?${path.split('?')[1]}` : '', state }]}>
            <Routes><Route path={route} element={ui} /><Route path="*" element={null} /></Routes>
            <LocationProbe />
          </MemoryRouter>
        </ToastProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

/** S4 GraphQL `Delivery` (customerLiveDelivery / myDeliveries / customerDelivery). */
export function delivery(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1', trackingRef: 'ZT-7K3QX9M2PA', status: 'IN_PROGRESS', rawStatus: 'OUT_FOR_DELIVERY', category: 'Documents',
    size: 'MEDIUM', description: null, weightKg: 5, destinationType: 'OTHER_DISTRICT', isExpress: false,
    sender: { name: 'Amara Fernando', phone: '0771234567', address: '42 Galle Road', city: 'Colombo 04' },
    recipient: { name: 'Kasun Perera', phone: '0719876543', address: '15 Peradeniya Road', city: 'Kandy' },
    fee: 1030, currency: 'LKR', createdAt: '2026-11-29T07:39:00Z', deliveredAt: null, estimatedDeliveryDate: '2026-12-01T00:00:00Z',
    failureReason: null,
    courier: { name: 'Pushpanesan Pavithan', phone: '+94 77 000 0000', vehicle: 'Motorcycle', zone: 'Colombo Central', assignmentStatus: 'ACCEPTED', assignedAt: null, respondedAt: null },
    events: [
      { id: 'e1', status: 'CREATED', title: 'Created', description: null, occurredAt: '2026-11-29T07:39:00Z' },
      { id: 'e2', status: 'PICKED_UP', title: 'Picked up', description: null, occurredAt: '2026-11-29T07:48:00Z' },
      { id: 'e3', status: 'IN_TRANSIT', title: 'In transit', description: 'Left Colombo hub', occurredAt: '2026-11-30T03:10:00Z' },
      { id: 'e4', status: 'OUT_FOR_DELIVERY', title: 'Out for delivery', description: null, occurredAt: '2026-11-30T07:49:00Z' },
    ],
    ...overrides,
  };
}

export const summary = (overrides: Record<string, unknown> = {}) => ({
  activeCount: 6, deliveredCount: 0, awaitingPickupCount: 4, failedCount: 0, inTransitCount: 2, totalParcels: 6,
  monthlyFees: [{ currency: 'LKR', amount: 8700 }], totalFees: [{ currency: 'LKR', amount: 8700 }], ...overrides,
});

/** S2 /api/v1/parcels/mine item (CustomerParcelView). */
export function ownParcel(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1', trackingRef: 'ZT-7K3QX9M2PA', status: 'OUT_FOR_DELIVERY', fee: 1030, currency: 'LKR', estimatedDays: 2,
    createdAt: '2026-11-29T07:39:00Z', destinationType: 'OTHER_DISTRICT', isExpress: false,
    sender: { name: 'Amara Fernando', phone: '0771234567', address: '42 Galle Road', city: 'Colombo 04' },
    recipient: { name: 'Kasun Perera', phone: '0719876543', address: '15 Peradeniya Road', city: 'Kandy' },
    parcel: { weightKg: 5, category: 'Documents', size: 'MEDIUM', description: null },
    ...overrides,
  };
}

export const inboxItem = (overrides: Record<string, unknown> = {}) => ({
  id: 'n1', type: 'CUSTOMER_PARCEL_OUT_FOR_DELIVERY', title: 'Parcel out for delivery', message: 'ZT-7K3QX9M2PA is on its way to Kandy',
  parcelId: 'p1', target: '/customer/track/ZT-7K3QX9M2PA', occurredAt: '2026-11-30T07:49:00Z', readAt: null, ...overrides,
});
