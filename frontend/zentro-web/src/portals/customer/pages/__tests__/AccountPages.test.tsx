import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/shared/testing/mocks/server';
import { setAccessToken } from '@/shared/api/apiClient';
import { NotificationsPage } from '../NotificationsPage';
import { ProfilePage } from '../ProfilePage';
import { TOKEN, auth, inboxItem, renderPage } from './fixtures';

afterEach(() => { setAccessToken(undefined); });

describe('Notifications page', () => {
  function mockInbox(pages: Record<number, { items: unknown[]; unread: number; total: number }> | 'unavailable') {
    const seen = { pages: [] as string[], read: [] as string[], readAll: 0 };
    server.use(
      http.get('*/api/v1/notifications', ({ request }) => {
        const url = new URL(request.url);
        seen.pages.push(url.searchParams.get('page') ?? '');
        if (pages === 'unavailable') return new HttpResponse(null, { status: 503 });
        const page = Number(url.searchParams.get('page'));
        return HttpResponse.json({ ...(pages[page] ?? { items: [], unread: 0, total: 0 }), page });
      }),
      http.post('*/api/v1/notifications/:id/read', ({ params }) => { seen.read.push(String(params.id)); return new HttpResponse(null, { status: 204 }); }),
      http.post('*/api/v1/notifications/read-all', () => { seen.readAll += 1; return new HttpResponse(null, { status: 204 }); }),
    );
    return seen;
  }
  const render = (path = '/customer/notifications') => renderPage(<NotificationsPage />, { path, route: '/customer/notifications' });

  it('lists the CUSTOMER inbox; opening an unread item marks it read and goes to its target', async () => {
    const seen = mockInbox({ 0: { items: [inboxItem(), inboxItem({ id: 'n2', title: 'Booking confirmed', readAt: '2026-11-30T08:00:00Z', target: 'https://evil.test' })], unread: 1, total: 2 } });
    render();
    const list = await screen.findByRole('list', { name: 'Notifications, 1 unread' });
    expect(within(list).getAllByRole('button')).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('All updates');
    await userEvent.click(within(list).getByRole('button', { name: /Parcel out for delivery/ }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/customer/track/ZT-7K3QX9M2PA'));
    expect(seen.read).toEqual(['n1']);
  });

  it('never follows a target outside the customer portal', async () => {
    mockInbox({ 0: { items: [inboxItem({ id: 'n2', readAt: '2026-11-30T08:00:00Z', target: 'https://evil.test' })], unread: 0, total: 1 } });
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Parcel out for delivery/ }));
    expect(screen.getByTestId('location')).toHaveTextContent('/customer/notifications');
  });

  it('marks everything as read', async () => {
    const seen = mockInbox({ 0: { items: [inboxItem()], unread: 1, total: 1 } });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(seen.readAll).toBe(1));
  });

  it('pages through the inbox 20 at a time with the page in the URL', async () => {
    const page0 = Array.from({ length: 20 }, (_, index) => inboxItem({ id: `a${index}`, readAt: '2026-11-30T08:00:00Z' }));
    const seen = mockInbox({ 0: { items: page0, unread: 0, total: 25 }, 1: { items: page0.slice(0, 5).map((item) => ({ ...item, id: `b${item.id}` })), unread: 0, total: 25 } });
    render();
    expect(await screen.findByText('Showing 1–20 of 25')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Newer' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Older' }));
    expect(await screen.findByText('Showing 21–25 of 25')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/customer/notifications?page=2');
    expect(seen.pages).toContain('1');
  });

  it('shows "all caught up" when empty and a calm message while the inbox is switched off (503)', async () => {
    mockInbox({ 0: { items: [], unread: 0, total: 0 } });
    const { unmount } = render();
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
    unmount();
    mockInbox('unavailable');
    render();
    expect(await screen.findByText('Notifications are unavailable right now')).toBeInTheDocument();
  });
});

describe('Profile page', () => {
  function mockProfile(profile: Record<string, unknown> = {}, patchStatus = 200) {
    const seen = { patches: [] as unknown[], auth: '' as string | null };
    server.use(
      http.get('*/api/v1/users/me', () => HttpResponse.json({ id: 'synthetic-customer', email: 'amara@example.test', name: 'Amara Fernando', phone: '0771234567', roles: ['CUSTOMER'], ...profile })),
      http.patch('*/api/v1/users/me', async ({ request }) => {
        seen.auth = request.headers.get('authorization');
        const body = await request.json() as Record<string, unknown>;
        seen.patches.push(body);
        return patchStatus === 200 ? HttpResponse.json({ id: 'synthetic-customer', email: 'amara@example.test', roles: ['CUSTOMER'], ...body }) : new HttpResponse(null, { status: patchStatus });
      }),
    );
    return seen;
  }

  it('loads name, phone and the read-only email; hides settings that have no backend', async () => {
    mockProfile();
    renderPage(<ProfilePage />);
    expect(await screen.findByLabelText('Full name')).toHaveValue('Amara Fernando');
    expect(screen.getByLabelText('Phone')).toHaveValue('0771234567');
    expect(screen.getByLabelText('Email')).toBeDisabled();
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Email is managed by your sign-in account.');
    expect(screen.queryByLabelText(/Default pickup address/)).not.toBeInTheDocument();
    expect(screen.queryByText('Notify me about')).not.toBeInTheDocument();
  });

  it('saves name and phone with PATCH /users/me and updates the signed-in name', async () => {
    const seen = mockProfile();
    const value = auth();
    renderPage(<ProfilePage />, { value });
    const name = await screen.findByLabelText('Full name');
    fireEvent.change(name, { target: { value: 'Amara N. Fernando' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '+94 77 123 4567' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Profile saved')).toBeInTheDocument();
    expect(seen.patches).toEqual([{ name: 'Amara N. Fernando', phone: '+94 77 123 4567' }]);
    expect(seen.auth).toBe(`Bearer ${TOKEN}`);
    expect(value.setUser).toHaveBeenCalledWith(expect.objectContaining({ name: 'Amara N. Fernando' }));
  });

  it('validates before saving and focuses the first problem', async () => {
    const seen = mockProfile();
    renderPage(<ProfilePage />);
    fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: ' ' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '12345' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('Enter your name.')).toBeInTheDocument();
    expect(screen.getByText(/Enter a Sri Lankan number/)).toBeInTheDocument();
    expect(screen.getByLabelText('Full name')).toHaveFocus();
    expect(seen.patches).toHaveLength(0);
  });

  it('shows an error when saving fails and an error with Retry when loading fails', async () => {
    mockProfile({}, 500);
    const { unmount } = renderPage(<ProfilePage />);
    await screen.findByLabelText('Full name');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText("We couldn't save your profile. Try again.")).toBeInTheDocument();
    unmount();
    server.use(http.get('*/api/v1/users/me', () => new HttpResponse(null, { status: 503 })));
    renderPage(<ProfilePage />);
    expect(await screen.findByText("We couldn't load your profile")).toBeInTheDocument();
  });
});
