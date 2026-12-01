import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext, type Auth } from '@/shared/auth/authContext';
import { CustomerLayout } from './CustomerLayout';

vi.mock('@/shared/domain/notifications/api', () => ({
  notificationApi: { list: vi.fn(async () => ({ items: [], unread: 0, total: 0, page: 0 })), read: vi.fn(), readAll: vi.fn() },
}));
vi.mock('@/shared/domain/notifications/useInboxStream', () => ({ useInboxStream: vi.fn() }));
vi.mock('@/components/ui/ZentroChatbot', () => ({ ZentroChatbot: () => <div data-testid="floating-chatbot" /> }));

const auth: Auth = {
  user: { id: 'user', name: 'Test User', roles: ['CUSTOMER'], accessToken: 'token' },
  setUser: vi.fn(), login: vi.fn(async () => undefined), register: vi.fn(async () => undefined), logout: vi.fn(async () => undefined), loading: false,
};

const renderAt = (path: string) => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={auth}>
        <Routes><Route path="/customer" element={<CustomerLayout />}><Route path="*" element={<p>page</p>} /><Route index element={<p>page</p>} /></Route></Routes>
      </AuthContext.Provider>
    </MemoryRouter>
  </QueryClientProvider>,
);

describe('CustomerLayout', () => {
  it('scopes the design system to the portal and draws the background once', () => {
    const { container } = renderAt('/customer');
    const root = container.querySelector('.customer-portal');
    expect(root).toHaveClass('sw-root');
    expect(root?.querySelectorAll('.sw-bg-paths svg path')).toHaveLength(36);
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
  });

  it.each(['/customer', '/customer/send', '/customer/support/report'])('shows the floating assistant on %s', (path) => {
    renderAt(path);
    expect(screen.getByTestId('floating-chatbot')).toBeInTheDocument();
  });

  it.each(['/customer/support', '/customer/support/'])('hides the floating assistant on the Support page (%s)', (path) => {
    renderAt(path);
    expect(screen.queryByTestId('floating-chatbot')).not.toBeInTheDocument();
  });
});
