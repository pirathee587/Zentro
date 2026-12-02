import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type Auth } from '@/shared/auth/authContext';
import { OrdersPage } from '../OrdersPage';
import { ApiKeysPage } from '../ApiKeysPage';
import { WebhooksPage } from '../WebhooksPage';
import { BillingPage } from '../BillingPage';
import { http, HttpResponse } from 'msw';
import { server } from '@/shared/testing/mocks/server';

const orderFixtures = [
  { id: 'a1', trackingRef: 'ZT-7K2M9QX4PA', externalOrderRef: 'LT-5521', merchantId: 'merchant-id', status: 'IN_TRANSIT', fee: 1072, currency: 'LKR', estimatedDays: 2, createdAt: '2026-11-03T10:00:00Z', sender: { name: 'Sender', phone: '0770000000', address: 'Colombo', city: 'Colombo' }, recipient: { name: 'Recipient', phone: '0770000001', address: 'Kandy', city: 'Kandy' }, parcel: { weightKg: 2, category: 'General', size: 'MEDIUM', description: null } },
  { id: 'a2', trackingRef: 'ZT-3HD8V1NC6R', externalOrderRef: 'LT-5520', merchantId: 'merchant-id', status: 'DELIVERED', fee: 656, currency: 'LKR', estimatedDays: 1, createdAt: '2026-11-02T10:00:00Z', sender: { name: 'Sender', phone: '0770000000', address: 'Colombo', city: 'Colombo' }, recipient: { name: 'Recipient', phone: '0770000001', address: 'Galle', city: 'Galle' }, parcel: { weightKg: 1, category: 'General', size: 'SMALL', description: null } },
  { id: 'a3', trackingRef: 'ZT-5RN2K8YD1V', externalOrderRef: 'LT-5518', merchantId: 'merchant-id', status: 'FAILED', fee: 1168, currency: 'LKR', estimatedDays: 3, createdAt: '2026-11-01T10:00:00Z', sender: { name: 'Sender', phone: '0770000000', address: 'Colombo', city: 'Colombo' }, recipient: { name: 'Recipient', phone: '0770000001', address: 'Jaffna', city: 'Jaffna' }, parcel: { weightKg: 3, category: 'General', size: 'MEDIUM', description: null } },
];

beforeEach(() => {
  server.use(
    http.get('*/api/v1/merchant/orders', () => HttpResponse.json(orderFixtures)),
    http.get('http://localhost:8080/api/v1/merchants/api-key', () => HttpResponse.json({ id: 'key-1', prefix: 'zn_live_', active: true, createdAt: '2026-10-12T00:00:00Z', rotatedAt: '2026-10-12T00:00:00Z', revokedAt: null })),
    http.get('*/api/v1/merchant/orders/billing', ({ request }) => {
      const month = new URL(request.url).searchParams.get('month') ?? '2026-11';
      return HttpResponse.json({ month, orderCount: 0, quotedFeeTotal: 0, currency: 'LKR', orders: [] });
    }),
    http.get('*/api/v1/merchant/webhooks', () => HttpResponse.json({ id: 'wh-1', url: 'https://hooks.lankathreads.lk/swiftdrop', active: true, secretPrefix: 'whsec_test', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' })),
    http.get('*/api/v1/merchant/webhooks/deliveries', () => HttpResponse.json({ items: [{ id: 'dlv_6f21', eventId: '6f1c2a0e-3b5d-4e8f-9a71-2c4d5e6f7a8b', eventType: 'parcel.status.updated', parcelId: 'a1', status: 'SUCCEEDED', attempts: 1, responseStatus: 200, lastError: null, nextAttemptAt: null, createdAt: '2026-11-04T10:00:00Z', updatedAt: '2026-11-04T10:00:00Z', trackingRef: 'ZT-7K2M9QX4PA', parcelStatus: 'IN_TRANSIT' },
      { id: 'dlv_7a10', eventId: '7a10c2a0-3b5d-4e8f-9a71-2c4d5e6f7a8b', eventType: 'parcel.created', parcelId: 'a3', status: 'FAILED', attempts: 8, responseStatus: 500, lastError: 'HTTP 500 (gave up after 8 attempts)', nextAttemptAt: null, createdAt: '2026-11-03T10:00:00Z', updatedAt: '2026-11-03T10:00:00Z', trackingRef: 'ZT-5RN2K8YD1V', parcelStatus: 'CREATED' }], page: 0, size: 20, total: 2 })),
  );
});

const mockAuth: Auth = {
  user: {
    id: 'merchant-id',
    name: 'Lanka Threads',
    roles: ['MERCHANT'],
    accessToken: 'test-token',
  },
  setUser: vi.fn(),
  login: vi.fn(async () => undefined),
  register: vi.fn(async () => undefined),
  logout: vi.fn(async () => undefined),
  loading: false,
};

function renderWithClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={mockAuth}>
        <MemoryRouter>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

describe('OrdersPage', () => {
  it('renders orders table and filters by status tab', async () => {
    renderWithClient(<OrdersPage />);

    expect(screen.getByRole('heading', { name: /^Orders$/i })).toBeInTheDocument();
    expect(await screen.findAllByText('LT-5521')).toHaveLength(1);
    expect(screen.getByText('LT-5518')).toBeInTheDocument();

    // Filter by Delivered
    const deliveredTab = screen.getByRole('tab', { name: /^Delivered$/i });
    fireEvent.click(deliveredTab);

    expect(screen.getByText('LT-5520')).toBeInTheDocument();
    expect(screen.queryByText('LT-5518')).not.toBeInTheDocument();

    // Filter by Failed
    const failedTab = screen.getByRole('tab', { name: /^Failed$/i });
    fireEvent.click(failedTab);

    expect(screen.getByText('LT-5518')).toBeInTheDocument();
    expect(screen.queryByText('LT-5520')).not.toBeInTheDocument();

    // Filter back to All
    const allTab = screen.getByRole('tab', { name: /^All$/i });
    fireEvent.click(allTab);

    expect(screen.getAllByText('LT-5521').length).toBeGreaterThanOrEqual(1);
  });

  it('marks only the selected status filter as active', async () => {
    renderWithClient(<OrdersPage />);
    await screen.findAllByText('LT-5521');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.filter(tab => tab.classList.contains('is-active')).map(tab => tab.textContent)).toEqual(['All']);
    fireEvent.click(screen.getByRole('tab', { name: /^Failed$/i }));
    expect(tabs.filter(tab => tab.classList.contains('is-active')).map(tab => tab.textContent)).toEqual(['Failed']);
    expect(tabs.filter(tab => tab.getAttribute('aria-selected') === 'true')).toHaveLength(1);
    // The shared Button's primary fill must not reach any filter.
    expect(tabs.some(tab => tab.className.includes('bg-primary'))).toBe(false);
  });

  it('selects order and shows details in right card', async () => {
    renderWithClient(<OrdersPage />);

    expect(await screen.findByRole('heading', { name: /Order detail/i })).toBeInTheDocument();
    expect(await screen.findByText(/ZT-7K2M9QX4PA/i)).toBeInTheDocument();

    // Select LT-5520
    const row = screen.getByText('LT-5520');
    fireEvent.click(row);

    expect(screen.getByText(/ZT-3HD8V1NC6R/i)).toBeInTheDocument();
  });
});

describe('ApiKeysPage', () => {
  it('renders the masked key, its real dates and the rotate/revoke actions without the removed guides', async () => {
    server.use(http.get('http://localhost:8080/api/v1/merchants/api-key', () => HttpResponse.json(
      { id: 'key-1', prefix: 'zn_live_', active: true, createdAt: '2026-11-23T08:00:00Z', rotatedAt: '2026-12-01T09:30:00Z', revokedAt: null })));
    renderWithClient(<ApiKeysPage />);

    expect(screen.getByRole('heading', { name: /^API keys$/i })).toBeInTheDocument();
    expect(await screen.findByText('zn_live_...')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    expect(screen.getByText(fmt('2026-11-23T08:00:00Z'))).toBeInTheDocument();
    expect(screen.getByText(fmt('2026-12-01T09:30:00Z'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rotate key' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Revoke key/i })).toBeInTheDocument();
    expect(screen.queryByText(/Keep your key safe/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Integration guide/i)).not.toBeInTheDocument();
  });

  it('shows the creation date of the current key and that it was never rotated', async () => {
    server.use(http.get('http://localhost:8080/api/v1/merchants/api-key', () => HttpResponse.json(
      { id: 'key-1', prefix: 'zn_live_', active: true, createdAt: '2026-12-02T10:00:00Z', rotatedAt: '2026-12-02T10:00:00Z', revokedAt: null })));
    renderWithClient(<ApiKeysPage />);

    expect(await screen.findByText(new Date('2026-12-02T10:00:00Z').toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))).toBeInTheDocument();
    expect(screen.getByText('Not rotated yet')).toBeInTheDocument();
  });

  it('asks for confirmation before rotating and shows the new key only once', async () => {
    let issued = 0;
    server.use(http.post('http://localhost:8080/api/v1/merchants/api-key', () => {
      issued += 1;
      return HttpResponse.json({ secret: 'zn_live_synthetic-one-time', credential: { id: 'key-2', prefix: 'zn_live_synth', active: true, createdAt: '2026-10-12T00:00:00Z', rotatedAt: '2026-12-01T00:00:00Z', revokedAt: null } });
    }));
    renderWithClient(<ApiKeysPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Rotate key' }));
    expect(screen.getByRole('heading', { name: 'Rotate API key?' })).toBeInTheDocument();
    expect(issued).toBe(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Rotate key' }).at(-1)!);

    expect(await screen.findByText('zn_live_synthetic-one-time')).toBeInTheDocument();
    expect(issued).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'I have saved it' }));
    expect(screen.queryByText('zn_live_synthetic-one-time')).not.toBeInTheDocument();
  });

  it('shows unavailable instead of claiming a key is not configured when metadata fails to load', async () => {
    server.use(http.get('http://localhost:8080/api/v1/merchants/api-key', () => HttpResponse.json({}, { status: 403 })));
    renderWithClient(<ApiKeysPage />);

    expect(await screen.findByText('Unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Not configured')).not.toBeInTheDocument();
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Retry API key' })).toBeInTheDocument();
  });
});

describe('WebhooksPage', () => {
  it('shows the endpoint as enabled but not verified until a real test succeeds', async () => {
    renderWithClient(<WebhooksPage />);

    expect(screen.getByRole('heading', { name: /^Webhooks$/i })).toBeInTheDocument();
    expect(await screen.findByText('https://hooks.lankathreads.lk/swiftdrop')).toBeInTheDocument();
    expect(screen.getByText('Enabled')).toBeInTheDocument();
    expect(screen.getByText('Not tested')).toBeInTheDocument();
    expect(screen.queryByText('Verified')).not.toBeInTheDocument();
  });

  it('lists real delivery attempts with order and tracking references', async () => {
    renderWithClient(<WebhooksPage />);

    expect(await screen.findByText('ZT-7K2M9QX4PA')).toBeInTheDocument();
    expect(await screen.findByText('LT-5521')).toBeInTheDocument();
    expect(screen.getByText('IN TRANSIT')).toBeInTheDocument();
    expect(screen.getAllByText('Delivered').length).toBeGreaterThan(0);
    expect(screen.getByText('HTTP 500 (gave up after 8 attempts)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry delivery 7a10c2a0/ })).toBeInTheDocument();
  });

  it('does not render the removed integration guide', async () => {
    renderWithClient(<WebhooksPage />);
    expect(await screen.findByText('https://hooks.lankathreads.lk/swiftdrop')).toBeInTheDocument();
    expect(screen.queryByText(/Integration guide/i)).not.toBeInTheDocument();
  });

  it('rejects non-HTTPS endpoints before calling the server', async () => {
    let registered = false;
    server.use(http.post('*/api/v1/merchant/webhooks', () => { registered = true; return HttpResponse.json({}); }));
    renderWithClient(<WebhooksPage />);

    fireEvent.change(await screen.findByLabelText(/endpoint URL/i), { target: { value: 'http://shop.example/hook' } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));

    expect(await screen.findByText('The endpoint must use HTTPS.')).toBeInTheDocument();
    expect(registered).toBe(false);
  });

  it('shows the server reason for a rejected endpoint and a clear message when webhooks are unavailable', async () => {
    server.use(
      http.post('*/api/v1/merchant/webhooks/test', () => HttpResponse.json({ status: 503, title: 'Service Unavailable' }, { status: 503 })),
    );
    renderWithClient(<WebhooksPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send test event' }));
    expect(await screen.findByText(/Webhook delivery is temporarily unavailable/)).toBeInTheDocument();

    server.use(http.post('*/api/v1/merchant/webhooks', () => HttpResponse.json(
      { status: 422, code: 'VALIDATION_FAILED', detail: 'One or more fields are invalid.', fieldErrors: { url: 'The host resolves to a private or reserved address.' } }, { status: 422 })));
    fireEvent.change(screen.getByLabelText(/endpoint URL/i), { target: { value: 'https://internal.example/hook' } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Replace endpoint' }));
    expect(await screen.findByText('The host resolves to a private or reserved address.')).toBeInTheDocument();
  });

  it('confirms before disabling the endpoint', async () => {
    let disabled = false;
    server.use(http.delete('*/api/v1/merchant/webhooks', () => { disabled = true; return new HttpResponse(null, { status: 204 }); }));
    renderWithClient(<WebhooksPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Disable' }));
    expect(screen.getByRole('heading', { name: 'Disable webhook endpoint?' })).toBeInTheDocument();
    expect(disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Disable endpoint' }));

    expect(await screen.findByText(/Endpoint disabled/)).toBeInTheDocument();
    expect(disabled).toBe(true);
  });
});

describe('BillingPage', () => {
  it('identifies unavailable invoice and payment history without fabricating records', () => {
    renderWithClient(<BillingPage />);

    expect(screen.getByRole('heading', { name: /^Billing$/i })).toBeInTheDocument();
    expect(screen.getByText(/Invoice and payment records are not available/i)).toBeInTheDocument();
  });

  it('offers a retry when monthly billing cannot be loaded', async () => {
    server.use(http.get('*/api/v1/merchant/orders/billing', () => HttpResponse.json({}, { status: 503 })));
    renderWithClient(<BillingPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Billing records could not be loaded.');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('formats singular order count and quoted fee total accurately', async () => {
    server.use(http.get('*/api/v1/merchant/orders/billing', ({ request }) => {
      const month = new URL(request.url).searchParams.get('month') ?? '2026-12';
      return HttpResponse.json({
        month,
        orderCount: 1,
        quotedFeeTotal: 650,
        currency: 'LKR',
        orders: [orderFixtures[1]],
      });
    }));
    renderWithClient(<BillingPage />);

    expect(await screen.findByText(/1 order in /i)).toBeInTheDocument();
    expect(screen.getByText(/Total quoted fees:/i)).toBeInTheDocument();
  });
});
