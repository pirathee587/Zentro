import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse, delay } from 'msw';
import { AuthContext } from '@/shared/auth/authContext';
import type { Auth } from '@/shared/auth/authContext';
import { ProtectedRoute } from '@/shared/auth/ProtectedRoute';
import { server } from '@/shared/testing/mocks/server';
import { TodayDeliveriesPage } from '../TodayDeliveriesPage';
import { DeliveryDetailPage } from '../DeliveryDetailPage';
import { ProofOfDeliveryForm } from '../ProofOfDeliveryForm';
import type { ProofResponse } from '../../api/deliveryApi';
import { CourierLayout } from '../../layout/CourierLayout';
import { principalCacheScope, queryKeys } from '@/shared/api/queryKeys';
import { dashboardDelivery, dashboardEnvelope, dashboardFixture } from './dashboardFixtures';

// MSW uses Node's Request parser; use matching native multipart constructors
// instead of jsdom Blob/File objects, which Node cannot stream.
beforeAll(async () => {
  const form = await new Request('http://localhost', { method: 'POST', body: '', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }).formData();
  vi.stubGlobal('FormData', form.constructor);
  vi.stubGlobal('File', (await import('node:buffer')).File);
});
afterAll(() => vi.unstubAllGlobals());

const parcelId = '11111111-1111-4111-8111-111111111111';
const root = `*/api/v1/courier/deliveries`;
const summary = { parcelId, courierId: 'canonical-profile', assignedAt: '2026-11-04T10:00:00Z', proofId: null, completionState: null,
  assignmentStatus: 'ACCEPTED', parcelStatus: 'OUT_FOR_DELIVERY', trackingRef: 'ZT-7K3QX9M2PA' };
const savedProof: ProofResponse = { proofId: 'proof-1', parcelId, recipientName: 'Nimal', notes: null,
  proofReference: 'REF-1', submittedAt: '2026-11-04T11:00:00Z', completionState: 'PENDING', completedAt: null };
const auth = { user: { id: 'app-user', name: 'Courier', roles: ['COURIER'], accessToken: 'courier-test-token' },
  login: vi.fn(), logout: vi.fn(), register: vi.fn(), setUser: vi.fn(), loading: false };
let currentProof: ProofResponse | null;
let requests: number;
let submitted: unknown;

function renderPages(path = `/courier/deliveries/${parcelId}`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><AuthContext.Provider value={auth as never}>
    <MemoryRouter initialEntries={[path]}><Routes>
      <Route path="/courier" element={<TodayDeliveriesPage />} />
      <Route path="/courier/deliveries/:deliveryId" element={<DeliveryDetailPage />} />
      <Route path="/login" element={<p>Login Page</p>} />
    </Routes></MemoryRouter>
  </AuthContext.Provider></QueryClientProvider>);
  return { ...view, client };
}
function fillForm() {
  fireEvent.change(screen.getByLabelText(/Recipient Name/), { target: { value: ' Nimal ' } });
  fireEvent.change(screen.getByLabelText(/Proof Reference/), { target: { value: ' REF-1 ' } });
  fireEvent.change(screen.getByLabelText(/Delivery photo/), { target: { files: [new File([new Uint8Array([255, 216, 255, 0])], 'delivery.jpg', { type: 'image/jpeg' })] } });
}

// Keep the same router and query cache while changing the authenticated account.
function renderSession(path = '/courier') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const initial = auth as unknown as Auth;
  function tree(session: Auth) {
    return <QueryClientProvider client={client}><AuthContext.Provider value={session}>
      <MemoryRouter initialEntries={[path]}><Routes><Route element={<ProtectedRoute />}>
        <Route element={<CourierLayout />}>
          <Route path="/courier" element={<TodayDeliveriesPage />} />
          <Route path="/courier/deliveries/:deliveryId" element={<DeliveryDetailPage />} />
        </Route>
      </Route></Routes></MemoryRouter>
    </AuthContext.Provider></QueryClientProvider>;
  }
  const view = render(tree(initial));
  return { client, change: (user: Auth['user']) => view.rerender(tree({ ...initial, user })) };
}
beforeEach(() => {
  currentProof = null; requests = 0; submitted = undefined;
  URL.createObjectURL = vi.fn(() => 'blob:delivery-preview');
  URL.revokeObjectURL = vi.fn();
  server.use(
    http.post('*/graphql', () => HttpResponse.json(dashboardEnvelope())),
    http.get(root, () => HttpResponse.json([summary])),
    http.get(`${root}/${parcelId}`, () => HttpResponse.json(summary)),
    http.get(`${root}/${parcelId}/proof`, () => currentProof ? HttpResponse.json(currentProof)
      : HttpResponse.json({ code: 'PROOF_NOT_FOUND' }, { status: 404 })),
    http.post(`${root}/${parcelId}/proof-photo`, async ({ request }) => {
      requests++;
      const form = await request.formData();
      submitted = { recipientName: form.get('recipientName'), notes: form.get('notes'), proofReference: form.get('proofReference') };
      expect(form.get('photo')).toBeInstanceOf(File);
      expect(request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
      currentProof = savedProof;
      return HttpResponse.json(savedProof, { status: 201 });
    }),
  );
});
describe('courier delivery pages', () => {
  it('uses only the matching live dashboard parcel identity when S3 has no enrichment', async () => {
    server.use(
      http.post('*/graphql', () => HttpResponse.json(dashboardEnvelope([dashboardDelivery({ parcelId, trackingRef: 'ZT-MATCHED-42', status: 'OUT_FOR_DELIVERY' })]))),
      http.get(`${root}/${parcelId}`, () => HttpResponse.json({ ...summary, trackingRef: null, parcelStatus: null })),
    );
    renderPages();
    expect(await screen.findByRole('link', { name: 'ZT-MATCHED-42' })).toHaveAttribute('href', '/track/ZT-MATCHED-42');
    expect(await screen.findByText('OUT FOR DELIVERY', { exact: true })).toBeInTheDocument();
  });
  it('does not offer proof until the accepted shipment is out for delivery', async () => {
    server.use(http.get(`${root}/${parcelId}`, () => HttpResponse.json({ ...summary, parcelStatus: 'CREATED' })));
    renderPages();
    expect(await screen.findByText(/Proof of delivery becomes available/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit proof' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark PICKED UP' })).toBeInTheDocument();
  });
  it('shows the matching tracking reference and reloads persisted status after a courier action', async () => {
    let parcelStatus = 'CREATED';
    let dashboardRequests = 0;
    server.use(http.post('*/graphql', () => {
      dashboardRequests++;
      return HttpResponse.json(dashboardEnvelope());
    }));
    server.use(
      http.get(`${root}/${parcelId}`, () => HttpResponse.json({ ...summary, assignmentStatus: 'ACCEPTED', trackingRef: 'ZT-7K3QX9M2PA', parcelStatus })),
      http.patch(`${root}/${parcelId}/status`, async ({ request }) => {
        parcelStatus = ((await request.json()) as { status: string }).status;
        return HttpResponse.json({ parcelId, trackingRef: 'ZT-7K3QX9M2PA', status: parcelStatus, changed: true });
      }),
    );
    const { client } = renderPages();
    expect((await screen.findAllByRole('link', { name: 'ZT-7K3QX9M2PA' }))[0]).toHaveAttribute('href', '/track/ZT-7K3QX9M2PA');
    const dashboardKey = queryKeys.courier.dashboard(principalCacheScope(auth.user.id));
    client.setQueryData(dashboardKey, { marker: 'cached-before-action' });
    fireEvent.click(await screen.findByRole('button', { name: 'Mark PICKED UP' }));
    expect(await screen.findByText('Status updated to PICKED_UP.')).toBeInTheDocument();
    expect(screen.getByText('PICKED UP', { exact: true })).toBeInTheDocument();
    expect(dashboardRequests).toBe(0);
    await waitFor(() => expect(client.getQueryState(dashboardKey)?.isInvalidated).toBe(true));
  });
  it('does not show courier A delayed list response after switching to courier B', async () => {
    let release!: () => void;
    let started!: () => void;
    let finished!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const requested = new Promise<void>(resolve => { started = resolve; });
    const responded = new Promise<void>(resolve => { finished = resolve; });
    const otherId = '22222222-2222-4222-8222-222222222222';
    server.use(http.post('*/graphql', async ({ request }) => {
      if (request.headers.get('Authorization') === 'Bearer courier-test-token') {
        started(); await gate; finished(); return HttpResponse.json(dashboardEnvelope());
      }
      return HttpResponse.json(dashboardEnvelope([dashboardDelivery({ parcelId: otherId, trackingRef: 'ZT-OTHER-42' })]));
    }));
    const session = renderSession();
    await requested;
    session.change({ ...auth.user, id: 'courier-b', accessToken: 'token-b' } as Auth['user']);
    expect(await screen.findByText('ZT-OTHER-42')).toBeInTheDocument();
    await act(async () => { release(); await responded; });
    expect(screen.queryByText('Tracking reference unavailable')).not.toBeInTheDocument();
    expect(session.client.getQueryData(queryKeys.courier.deliveries(principalCacheScope(auth.user.id)))).toBeUndefined();
  });
  it('unmounts saved evidence and requests sign-in on logout', async () => {
    currentProof = { ...savedProof, completionState: 'COMPLETED' };
    const session = renderSession(`/courier/deliveries/${parcelId}`);
    await screen.findByText('Nimal');
    session.change(null);
    expect(await screen.findByText('Redirecting to sign in...')).toBeInTheDocument();
    expect(screen.queryByText('Nimal')).not.toBeInTheDocument();
    expect(session.client.getQueriesData({ queryKey: ['courier'] })).toEqual([]);
    expect(auth.login).toHaveBeenCalledWith(`/courier/deliveries/${parcelId}`, undefined, 'staff', undefined, { reauthenticate: false });
  });
  it('clears unsaved evidence when the account changes on the same delivery route', async () => {
    const session = renderSession(`/courier/deliveries/${parcelId}`);
    await screen.findByLabelText(/Recipient Name/); fillForm();
    session.change({ ...auth.user, id: 'courier-b', accessToken: 'token-b' } as Auth['user']);
    // The server will normally deny B. Even while it is pending, A's draft must disappear.
    await waitFor(() => expect(screen.queryByDisplayValue(' Nimal ')).not.toBeInTheDocument());
  });
  it.each(['COMPLETED', 'REJECTED', 'BLOCKED'] as const)('polls PENDING proof to %s', async state => {
    currentProof = savedProof;
    renderPages();
    await screen.findByText(/pending dispatcher review/);
    currentProof = { ...savedProof, completionState: state, completedAt: state === 'COMPLETED' ? '2026-11-04T11:01:00Z' : null };
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(
      state === 'COMPLETED' ? 'Delivery completed' : 'Contact dispatch'), { timeout: 4500 });
    expect(screen.getByText('Nimal')).toBeInTheDocument();
  });
  it('hides previously displayed proof when a refresh is denied', async () => {
    currentProof = savedProof;
    const { client } = renderPages(); await screen.findByText('Nimal');
    server.use(http.get(`${root}/${parcelId}/proof`, () => HttpResponse.json({}, { status: 403 })));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh completion state' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Delivery not available');
    expect(screen.queryByText('Nimal')).not.toBeInTheDocument();
    expect(JSON.stringify(client.getQueriesData({ queryKey: ['courier'] }))).not.toContain('Nimal');
  });
  it('lists authorized deliveries and navigates to details', async () => {
    renderPages('/courier');
    fireEvent.click(await screen.findByRole('link', { name: 'View delivery' }));
    expect(await screen.findByRole('heading', { name: 'ZT-7K3QX9M2PA' })).toBeInTheDocument();
    expect(await screen.findByLabelText(/Recipient Name/)).toBeInTheDocument();
  });
  it('shows a meaningful empty assignment state', async () => {
    server.use(http.post('*/graphql', () => HttpResponse.json(dashboardEnvelope([]))));
    renderPages('/courier');
    expect(await screen.findByText('No deliveries are assigned to you yet.')).toBeInTheDocument();
  });
  it('shows list loading and dependency errors', async () => {
    server.use(http.post('*/graphql', async () => { await delay(60); return HttpResponse.json({}, { status: 503 }); }));
    renderPages('/courier');
    expect(screen.getByRole('status')).toHaveTextContent('Loading deliveries');
    expect(await screen.findByRole('alert')).toHaveTextContent('unavailable');
  });
  it('validates required fields before any POST and focuses the first field', async () => {
    renderPages();
    fireEvent.click(await screen.findByRole('button', { name: 'Submit proof' }));
    expect(screen.getAllByText('This field is required.')).toHaveLength(2);
    expect(screen.getByLabelText(/Recipient Name/)).toHaveFocus(); expect(requests).toBe(0);
  });
  it('normalizes fields, permits optional notes and shows pending completion', async () => {
    renderPages(); await screen.findByLabelText(/Recipient Name/); fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    expect(await screen.findByRole('heading', { name: 'Saved proof' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('pending dispatcher review');
    expect(submitted).toEqual({ recipientName: 'Nimal', notes: null, proofReference: 'REF-1' });
    expect(screen.queryByRole('button', { name: 'Submit proof' })).not.toBeInTheDocument();
  });
  it('prevents duplicate clicks while the request is active', async () => {
    server.use(http.post(`${root}/${parcelId}/proof-photo`, async () => {
      requests++; await delay(100); currentProof = savedProof; return HttpResponse.json(savedProof);
    }));
    renderPages(); await screen.findByLabelText(/Recipient Name/); fillForm();
    const button = screen.getByRole('button', { name: 'Submit proof' });
    fireEvent.click(button); fireEvent.click(button);
    expect(button).toBeDisabled();
    await screen.findByRole('heading', { name: 'Saved proof' }); expect(requests).toBe(1);
  });
  it('retrieves immutable proof and reports confirmed completion', async () => {
    currentProof = { ...savedProof, completionState: 'COMPLETED', completedAt: '2026-11-04T11:01:00Z' };
    renderPages();
    expect(await screen.findByText('Nimal')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Delivery completed');
    expect(screen.queryByLabelText(/Recipient Name/)).not.toBeInTheDocument();
  });
  it.each(['REJECTED', 'BLOCKED'] as const)('retains saved evidence and explains %s completion', async state => {
    currentProof = { ...savedProof, completionState: state }; renderPages();
    expect(await screen.findByText('Nimal')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Contact dispatch');
  });
  it.each([401, 403] as const)('does not show evidence after access failure %s', async status => {
    server.use(http.get(`${root}/${parcelId}`, () => HttpResponse.json({}, { status })));
    renderPages();
    expect(await screen.findByRole('alert')).toHaveTextContent(status === 401 ? 'session has expired' : 'Delivery not available');
    expect(screen.queryByLabelText(/Recipient Name/)).not.toBeInTheDocument();
    expect(screen.queryByText('Nimal')).not.toBeInTheDocument();
  });
  it('preserves entries and displays backend validation errors', async () => {
    server.use(http.post(`${root}/${parcelId}/proof-photo`, () => HttpResponse.json({ fieldErrors: { proofReference: 'Reference is invalid.' } }, { status: 400 })));
    renderPages(); await screen.findByLabelText(/Recipient Name/); fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    expect(await screen.findByText('Check this field.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Recipient Name/)).toHaveValue(' Nimal ');
  });
  it('reconciles a lost POST response and never resubmits saved evidence', async () => {
    server.use(http.post(`${root}/${parcelId}/proof-photo`, () => { requests++; currentProof = savedProof; return HttpResponse.error(); }));
    renderPages(); await screen.findByLabelText(/Recipient Name/); fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    expect(await screen.findByRole('heading', { name: 'Saved proof' })).toBeInTheDocument(); expect(requests).toBe(1);
  });
  it('shows conflict guidance without overwriting entries', async () => {
    server.use(http.post(`${root}/${parcelId}/proof-photo`, () => HttpResponse.json({ code: 'PROOF_CONFLICT' }, { status: 409 })));
    renderPages(); await screen.findByLabelText(/Recipient Name/); fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('different evidence');
    expect(screen.getByLabelText(/Proof Reference/)).toHaveValue(' REF-1 ');
  });
});
describe('proof form limits', () => {
  it('rejects a null character before sending evidence', () => {
    const save = vi.fn();
    render(<ProofOfDeliveryForm save={save} reconcile={vi.fn()} saved={vi.fn()} />);
    fillForm();
    fireEvent.change(screen.getByLabelText(/Delivery Notes/), { target: { value: 'note\0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    expect(screen.getByText('The null character is not allowed.')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });
  it.each([['Recipient Name', 101], ['Delivery Notes', 501], ['Proof Reference', 201]] as const)('rejects oversize %s', (label, size) => {
    const save = vi.fn();
    render(<ProofOfDeliveryForm save={save} reconcile={vi.fn()} saved={vi.fn()} />);
    fillForm(); fireEvent.change(screen.getByLabelText(new RegExp(label)), { target: { value: 'x'.repeat(size) } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    expect(screen.getByText(`Use at most ${size - 1} characters.`)).toBeInTheDocument(); expect(save).not.toHaveBeenCalled();
  });
});

describe('assigned-delivery access and recovery', () => {
  it.each([403, 404])('uses the same neutral detail state for %s and clears cached evidence', async status => {
    currentProof = savedProof;
    const { client } = renderPages();
    await screen.findByText('Nimal');
    server.use(http.get(`${root}/${parcelId}/proof`, () => HttpResponse.json({}, { status })));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh completion state' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Delivery not available');
    expect(screen.queryByText('Nimal')).not.toBeInTheDocument();
    expect(screen.queryByText(parcelId)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument();
    const cached = client.getQueriesData({ queryKey: ['courier'] });
    expect(JSON.stringify(cached)).not.toContain('Nimal');
    expect(JSON.stringify(cached)).not.toContain('REF-1');
  });
  it.each([401, 403])('does not retry list access failure %s', async status => {
    let calls = 0;
    server.use(http.post('*/graphql', () => { calls++; return HttpResponse.json({}, { status }); }));
    renderPages('/courier');
    expect(await screen.findByRole('alert')).toHaveTextContent(status === 401 ? 'session has expired' : "You don't have access");
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(calls).toBe(1);
    if (status === 401) {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
      expect(await screen.findByText('Login Page')).toBeInTheDocument();
    }
  });
  it('retries a list dependency failure explicitly', async () => {
    server.use(http.post('*/graphql', () => HttpResponse.json({}, { status: 503 })));
    renderPages('/courier');
    await screen.findByRole('alert');
    server.use(http.post('*/graphql', () => HttpResponse.json(dashboardEnvelope([dashboardDelivery({ trackingRef: 'ZT-RETRY-42' })]))));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('ZT-RETRY-42')).toBeInTheDocument();
  });
  it.each([400, 422])('maps %s field errors without echoing server input', async status => {
    server.use(http.post(`${root}/${parcelId}/proof-photo`, () => HttpResponse.json({ fieldErrors: {
      recipientName: 'Rejected PRIVATE-VALUE', notes: 'PRIVATE-NOTE', unrelated: 'PRIVATE-OTHER',
    } }, { status })));
    renderPages(); await screen.findByLabelText(/Recipient Name/); fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    await waitFor(() => expect(screen.getByLabelText(/Recipient Name/)).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByLabelText(/Delivery Notes/)).toHaveAttribute('aria-invalid', 'true');
    expect(document.body.textContent).not.toContain('PRIVATE-');
  });
  it.each(['network', '503'])('never automatically repeats a POST after %s', async failure => {
    server.use(http.post(`${root}/${parcelId}/proof-photo`, () => {
      requests++;
      return failure === 'network' ? HttpResponse.error() : HttpResponse.json({}, { status: 503 });
    }));
    renderPages(); await screen.findByLabelText(/Recipient Name/); fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    await screen.findByRole('button', { name: 'Check and retry' });
    expect(requests).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Check and retry' }));
    await waitFor(() => expect(requests).toBe(2));
  });
  it('invalidates list and submitted delivery using a real QueryClient', async () => {
    const { client } = renderPages();
    await screen.findByLabelText(/Recipient Name/);
    const scope = principalCacheScope(auth.user.id);
    client.setQueryData(queryKeys.courier.deliveries(scope), [summary]);
    const dashboardPage = queryKeys.courier.dashboard(scope, { page: 1, size: 10 });
    const otherDashboard = queryKeys.courier.dashboard('other-account', { page: 1, size: 10 });
    client.setQueryData(dashboardPage, { dashboard: dashboardFixture(), partial: false });
    client.setQueryData(otherDashboard, { dashboard: dashboardFixture(), partial: false });
    client.setQueryData(queryKeys.courier.profile(scope), { name: 'Synthetic Courier' });
    client.setQueryData(queryKeys.courier.delivery('other-parcel', scope), { parcelId: 'other-parcel' });
    client.setQueryData(queryKeys.customer.dashboard(), { count: 1 });
    fillForm(); fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    await screen.findByRole('heading', { name: 'Saved proof' });
    expect(client.getQueryState(queryKeys.courier.deliveries(scope))?.isInvalidated).toBe(true);
    expect(client.getQueryState(dashboardPage)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherDashboard)?.isInvalidated).toBe(false);
    expect(client.getQueryState(queryKeys.courier.profile(scope))?.isInvalidated).toBe(false);
    expect(client.getQueryState(queryKeys.courier.delivery('other-parcel', scope))?.isInvalidated).toBe(false);
    expect(client.getQueryState(queryKeys.customer.dashboard())?.isInvalidated).toBe(false);
  });
  it('counts recipient Unicode code points rather than UTF-16 units', async () => {
    const save = vi.fn().mockResolvedValue(savedProof);
    render(<ProofOfDeliveryForm save={save} reconcile={vi.fn().mockResolvedValue(null)} saved={vi.fn()} />);
    fillForm();
    fireEvent.change(screen.getByLabelText(/Recipient Name/), { target: { value: '𐐀'.repeat(100) } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][0].recipientName).toBe('𐐀'.repeat(100));
  });
});

describe('proof ownership changes during submission', () => {
  it.each([403, 404])('removes the draft and caches when pre-submit reconciliation returns %s', async status => {
    const { client } = renderPages();
    await screen.findByLabelText(/Recipient Name/); fillForm();
    server.use(http.get(`${root}/${parcelId}/proof`, () => HttpResponse.json({}, { status })));
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Delivery not available');
    expect(screen.queryByDisplayValue(' Nimal ')).not.toBeInTheDocument();
    expect(screen.queryByText(parcelId)).not.toBeInTheDocument();
    expect(client.getQueryData(queryKeys.courier.delivery(parcelId, principalCacheScope(auth.user.id)))).toBeNull();
    expect(requests).toBe(0);
  });
  it('does not restore the previous account cache after a late POST response', async () => {
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const sending = new Promise<void>(resolve => { started = resolve; });
    server.use(http.post(`${root}/${parcelId}/proof-photo`, async () => {
      started(); await gate; return HttpResponse.json(savedProof, { status: 201 });
    }));
    const session = renderSession(`/courier/deliveries/${parcelId}`);
    await screen.findByLabelText(/Recipient Name/); fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Submit proof' }));
    await sending;
    server.use(http.get(`${root}/${parcelId}`, () => HttpResponse.json({}, { status: 403 })));
    session.change({ ...auth.user, id: 'courier-b', accessToken: 'token-b' } as Auth['user']);
    await screen.findByText('Delivery not available');
    await act(async () => { release(); await delay(30); });
    expect(screen.queryByText('Nimal')).not.toBeInTheDocument();
    expect(JSON.stringify(session.client.getQueriesData({ queryKey: ['courier'] }))).not.toContain('Nimal');
    expect(session.client.getQueryData(queryKeys.courier.proof(parcelId, principalCacheScope(auth.user.id)))).toBeUndefined();
  });
});

describe('delivery navigation', () => {
  it('can open an assigned delivery after visiting an unavailable delivery', async () => {
    const other = '22222222-2222-4222-8222-222222222222';
    server.use(
      http.get(`${root}/${parcelId}`, () => HttpResponse.json({}, { status: 403 })),
      http.post('*/graphql', () => HttpResponse.json(dashboardEnvelope([dashboardDelivery({ parcelId: other })]))),
      http.get(`${root}/${other}`, () => HttpResponse.json({ ...summary, parcelId: other })),
      http.get(`${root}/${other}/proof`, () => HttpResponse.json({ code: 'PROOF_NOT_FOUND' }, { status: 404 })),
    );
    renderPages();
    await screen.findByText('Delivery not available');
    fireEvent.click(screen.getByRole('link', { name: 'Back to my deliveries' }));
    fireEvent.click(await screen.findByRole('link', { name: 'View delivery' }));
    expect(await screen.findByLabelText(/Recipient Name/)).toBeInTheDocument();
    expect(screen.queryByText('Delivery not available')).not.toBeInTheDocument();
  });
});
