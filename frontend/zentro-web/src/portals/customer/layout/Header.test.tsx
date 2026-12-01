import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as testingRender, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthContext, type Auth } from '@/shared/auth/authContext';
import type { Role } from '@/shared/config/roles';
import type { NotificationItem } from '@/shared/domain/notifications/api';
import { Header } from './Header';

const api = vi.hoisted(() => ({ list: vi.fn(), read: vi.fn(), readAll: vi.fn() }));
vi.mock('@/shared/domain/notifications/api', () => ({ notificationApi: api }));
vi.mock('@/shared/domain/notifications/useInboxStream', () => ({ useInboxStream: vi.fn() }));

const item = (overrides: Partial<NotificationItem>): NotificationItem => ({
  id: 'n1', type: 'CUSTOMER_PARCEL_OUT_FOR_DELIVERY', title: 'Parcel out for delivery', message: 'ZT-HEQ0XFH79H is on its way',
  parcelId: 'p1', target: '/customer/track/ZT-HEQ0XFH79H', occurredAt: new Date().toISOString(), readAt: null, ...overrides,
});

const auth = (roles: Role[], logout = vi.fn(async () => undefined)): Auth => ({
  user: { id: 'user', name: 'Piratheepan Jeyakumaran', email: 'customer@example.test', roles, accessToken: 'token' },
  setUser: vi.fn(), login: vi.fn(async () => undefined), register: vi.fn(async () => undefined), logout, loading: false,
});

function Where() { const location = useLocation(); return <output data-testid="where">{location.pathname}</output>; }

const renderHeader = (roles: Role[] = ['CUSTOMER'], path = '/customer', value: Auth = auth(roles)) => testingRender(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={value}><Header /><Routes><Route path="*" element={<Where />} /></Routes></AuthContext.Provider>
    </MemoryRouter>
  </QueryClientProvider> as ReactElement,
);

beforeEach(() => {
  api.list.mockReset().mockResolvedValue({ items: [], unread: 0, total: 0, page: 0 });
  api.read.mockReset().mockResolvedValue(undefined);
  api.readAll.mockReset().mockResolvedValue(undefined);
});

describe('customer navigation', () => {
  it.each<[string, Role[]]>([
    ['CUSTOMER', ['CUSTOMER']],
    ['CUSTOMER + MERCHANT', ['CUSTOMER', 'MERCHANT']],
  ])('shows only the five customer links for a %s user', (_label, roles) => {
    renderHeader(roles);
    const nav = screen.getByRole('navigation', { name: 'Customer Navigation' });
    expect(within(nav).getAllByRole('link').map((link) => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['Dashboard', '/customer'],
      ['Send parcel', '/customer/send'],
      ['History', '/customer/history'],
      ['Receipts', '/customer/receipts'],
      ['Support', '/customer/support'],
    ]);
    for (const link of screen.getAllByRole('link', { hidden: true }).filter((entry) => entry.getAttribute('href')?.startsWith('/'))) {
      expect(link.getAttribute('href')).toMatch(/^\/customer(\/|$)/);
    }
  });

  it('never links to merchant, staff or administration pages', () => {
    renderHeader(['CUSTOMER', 'MERCHANT']);
    const hrefs = screen.getAllByRole('link', { hidden: true }).map((link) => link.getAttribute('href'));
    expect(hrefs.filter((href) => /^\/(merchant|courier|dispatcher|admin|staff)(\/|$)/.test(href ?? ''))).toEqual([]);
  });

  it('keeps History highlighted on tracking pages', () => {
    renderHeader(['CUSTOMER'], '/customer/track/ZT-HEQ0XFH79H');
    const nav = screen.getByRole('navigation', { name: 'Customer Navigation' });
    expect(within(nav).getByRole('link', { name: 'History' })).toHaveClass('active');
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).not.toHaveClass('active');
  });

  it('opens a tracking page from the navbar search, upper-casing the reference', async () => {
    renderHeader();
    const search = screen.getByRole('textbox', { name: 'Track a parcel' });
    await userEvent.type(search, ' zt-heq0xfh79h {Enter}');
    expect(screen.getByTestId('where')).toHaveTextContent('/customer/track/ZT-HEQ0XFH79H');
    expect(search).toHaveValue('');
  });

  it('focuses the navbar search with Ctrl+K', async () => {
    renderHeader();
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('textbox', { name: 'Track a parcel' })).toHaveFocus();
  });
});

describe('notifications dropdown', () => {
  it('shows the unread count, filters by tab and marks an item read before opening its target', async () => {
    api.list.mockResolvedValue({
      items: [item({}), item({ id: 'n2', title: 'Booking confirmed', type: 'CUSTOMER_PARCEL_CREATED', readAt: '2026-11-29T10:00:00Z' })],
      unread: 1, total: 2, page: 0,
    });
    renderHeader();
    const bell = await screen.findByRole('button', { name: 'Notifications (1 unread)' });
    expect(bell).toHaveAttribute('aria-haspopup', 'dialog');
    await userEvent.click(bell);
    expect(bell).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    expect(within(panel).getAllByRole('listitem')).toHaveLength(2);

    await userEvent.click(within(panel).getByRole('tab', { name: 'Unread' }));
    expect(within(panel).getAllByRole('listitem')).toHaveLength(1);
    await userEvent.click(within(panel).getByRole('tab', { name: 'Support' }));
    expect(within(panel).getByText("You're all caught up")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('tab', { name: 'All' }));

    await userEvent.click(within(panel).getByRole('button', { name: /Parcel out for delivery/ }));
    expect(api.read).toHaveBeenCalledWith('CUSTOMER', 'n1', 'token');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/customer/track/ZT-HEQ0XFH79H'));
    expect(bell).toHaveAttribute('aria-expanded', 'false');
  });

  it('marks everything as read and does not follow targets outside the customer portal', async () => {
    api.list.mockResolvedValue({ items: [item({ target: 'https://evil.example/' })], unread: 1, total: 1, page: 0 });
    renderHeader();
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications (1 unread)' }));
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    await userEvent.click(within(panel).getByRole('button', { name: 'Mark all as read' }));
    expect(api.readAll).toHaveBeenCalledWith('CUSTOMER', 'token');
    await userEvent.click(within(panel).getByRole('button', { name: /Parcel out for delivery/ }));
    await waitFor(() => expect(api.read).toHaveBeenCalled());
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/customer$/);
  });

  it('shows an error with Try again when the inbox cannot be loaded', async () => {
    api.list.mockRejectedValue(new Error('down'));
    renderHeader();
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load notifications.');
    api.list.mockResolvedValue({ items: [], unread: 0, total: 0, page: 0 });
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
  });

  it('closes on Escape and returns focus to the bell', async () => {
    renderHeader();
    const bell = screen.getByRole('button', { name: 'Notifications' });
    await userEvent.click(bell);
    await userEvent.click(screen.getByRole('tab', { name: 'Unread' }));
    await userEvent.keyboard('{Escape}');
    expect(bell).toHaveAttribute('aria-expanded', 'false');
    expect(bell).toHaveFocus();
  });
});

describe('account menu', () => {
  it('shows the user, the supported items only, and signs out', async () => {
    const logout = vi.fn(async () => undefined);
    renderHeader(['CUSTOMER'], '/customer', auth(['CUSTOMER'], logout));
    const avatar = screen.getByRole('button', { name: 'User profile options' });
    expect(avatar).toHaveTextContent('PJ');
    expect(avatar).toHaveAttribute('aria-haspopup', 'menu');
    await userEvent.click(avatar);
    const menu = screen.getByRole('menu', { name: 'Account' });
    expect(within(menu).getByText('Piratheepan Jeyakumaran')).toBeInTheDocument();
    expect(within(menu).getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual([
      'My profile', 'Receipts & payments', 'Report an issue', 'Ask SwiftDrop AI', 'Help centre', 'Sign out',
    ]);
    expect(within(menu).queryByText(/Saved addresses|Notification settings/)).not.toBeInTheDocument();
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));
    expect(logout).toHaveBeenCalled();
    expect(avatar).toHaveAttribute('aria-expanded', 'false');
  });

  it('asks the floating assistant to open', async () => {
    const opened = vi.fn();
    window.addEventListener('zentro:open-chatbot', opened);
    renderHeader();
    await userEvent.click(screen.getByRole('button', { name: 'User profile options' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Ask SwiftDrop AI' }));
    expect(opened).toHaveBeenCalledTimes(1);
    window.removeEventListener('zentro:open-chatbot', opened);
  });

  it('supports arrow keys and Escape', async () => {
    renderHeader();
    const avatar = screen.getByRole('button', { name: 'User profile options' });
    avatar.focus();
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'My profile' })).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Receipts & payments' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(avatar).toHaveAttribute('aria-expanded', 'false');
    expect(avatar).toHaveFocus();
  });
});

describe('theme and mobile menu', () => {
  it('toggles the theme on <html>', async () => {
    window.localStorage.removeItem('swiftdrop-theme');
    renderHeader();
    const button = screen.getByRole('button', { name: /Switch to (dark|light) mode/ });
    const before = document.documentElement.getAttribute('data-theme');
    await userEvent.click(button);
    expect(document.documentElement.getAttribute('data-theme')).not.toBe(before);
    expect(window.localStorage.getItem('swiftdrop-theme')).toBe(document.documentElement.getAttribute('data-theme'));
  });

  it('opens the hamburger menu and closes it on Escape', async () => {
    renderHeader();
    const toggle = screen.getByRole('button', { name: 'Open menu' });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('navigation', { name: 'Customer Navigation' })).toHaveClass('mobile');
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false');
  });
});
