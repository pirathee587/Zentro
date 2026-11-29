import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { sanitizeReturnTo } from '../authContext';
import { oidcManager } from '../oidcConfig';

describe('sanitizeReturnTo security', () => {
  it('rejects external URLs and schemes', () => {
    expect(sanitizeReturnTo('https://evil.com')).toBeUndefined();
    expect(sanitizeReturnTo('http://evil.com/phishing')).toBeUndefined();
    expect(sanitizeReturnTo('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeReturnTo('data:text/html,<script>alert(1)</script>')).toBeUndefined();
  });

  it('rejects protocol-relative and backslash bypass attempts', () => {
    expect(sanitizeReturnTo('//evil.com')).toBeUndefined();
    expect(sanitizeReturnTo('//evil.com/path')).toBeUndefined();
    expect(sanitizeReturnTo('/\\evil.com')).toBeUndefined();
    expect(sanitizeReturnTo('/\\evil.com/path')).toBeUndefined();
  });

  it('rejects authentication loop paths', () => {
    expect(sanitizeReturnTo('/login')).toBeUndefined();
    expect(sanitizeReturnTo('/register')).toBeUndefined();
    expect(sanitizeReturnTo('/callback')).toBeUndefined();
    expect(sanitizeReturnTo('/silent-callback')).toBeUndefined();
    expect(sanitizeReturnTo('/forgot-password')).toBeUndefined();
    expect(sanitizeReturnTo('/merchant/login')).toBeUndefined();
    expect(sanitizeReturnTo('/staff/login')).toBeUndefined();
  });

  it('preserves legitimate internal portal routes with parameters', () => {
    expect(sanitizeReturnTo('/customer')).toBe('/customer');
    expect(sanitizeReturnTo('/courier')).toBe('/courier');
    expect(sanitizeReturnTo('/courier/deliveries/123')).toBe('/courier/deliveries/123');
    expect(sanitizeReturnTo('/merchant/dashboard?tab=orders')).toBe('/merchant/dashboard?tab=orders');
    expect(sanitizeReturnTo('/dispatcher/parcels#unassigned')).toBe('/dispatcher/parcels#unassigned');
  });

  it('rejects empty, non-string, or root-only paths', () => {
    expect(sanitizeReturnTo('')).toBeUndefined();
    expect(sanitizeReturnTo(null)).toBeUndefined();
    expect(sanitizeReturnTo(undefined)).toBeUndefined();
    expect(sanitizeReturnTo('   ')).toBeUndefined();
  });
});

describe('signinRedirect interception', () => {
  const originalLocation = window.location;

  beforeEach(() => {
    Object.defineProperty(window, 'location', {
      writable: true,
      configurable: true,
      value: {
        ...originalLocation,
        origin: 'https://zentro.jeyakumaranpiratheepan120.workers.dev',
        replace: vi.fn(),
        assign: vi.fn(),
        pathname: '/',
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      writable: true,
      configurable: true,
      value: originalLocation,
    });
  });

  it('intercepts standard OIDC redirect and navigates safely to /login', async () => {
    await oidcManager.signinRedirect({
      state: { returnTo: '/courier', entryPoint: 'staff' },
      extraQueryParams: {},
    });

    expect(window.location.replace).toHaveBeenCalledWith(
      'https://zentro.jeyakumaranpiratheepan120.workers.dev/login?returnTo=%2Fcourier'
    );
  });

  it('sanitizes external returnTo URLs before redirecting to /login', async () => {
    await oidcManager.signinRedirect({
      state: { returnTo: 'https://evil.com/phish', entryPoint: 'customer' },
      extraQueryParams: {},
    });

    expect(window.location.replace).toHaveBeenCalledWith(
      'https://zentro.jeyakumaranpiratheepan120.workers.dev/login'
    );
  });
});
