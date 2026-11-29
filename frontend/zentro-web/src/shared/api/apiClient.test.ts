import { afterEach, describe, expect, it, vi } from 'vitest';
import axios, { AxiosError, type AxiosAdapter } from 'axios';
import { ApiClientError, apiClient, friendlyApiError, getAccessToken, setAccessToken, setTokenRefreshHandler, withBearerToken } from './apiClient';

const originalAdapter = apiClient.defaults.adapter;
afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
  setAccessToken(undefined);
  setTokenRefreshHandler(undefined);
  vi.restoreAllMocks();
});

describe('shared API client', () => {
  it('uses the configured base URL and existing timeout', () => {
    expect(apiClient.defaults.baseURL).toBeTruthy();
    expect(apiClient.defaults.timeout).toBe(5_000);
  });

  it('attaches the current bearer token and supports a request-specific token', async () => {
    let authorization = '';
    apiClient.defaults.adapter = (async (config) => {
      authorization = String(config.headers.Authorization ?? '');
      return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
    }) as AxiosAdapter;
    setAccessToken('shared-token');
    await apiClient.get('/test');
    expect(authorization).toBe('Bearer shared-token');
    expect(getAccessToken()).toBe('shared-token');
    expect(withBearerToken('fresh-token').headers).toMatchObject({ Authorization: 'Bearer fresh-token' });
  });

  it('maps network and timeout failures to normalized categories', async () => {
    apiClient.defaults.adapter = (async (config) => {
      throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    }) as AxiosAdapter;
    await expect(apiClient.get('/test')).rejects.toMatchObject({ category: 'network' });

    apiClient.defaults.adapter = (async (config) => {
      throw new AxiosError('timeout', 'ECONNABORTED', config);
    }) as AxiosAdapter;
    await expect(apiClient.get('/test')).rejects.toMatchObject({ category: 'timeout' });
  });

  it('maps problem details and remains Axios-compatible', async () => {
    apiClient.defaults.adapter = (async (config) => {
      const response = { data: { title: 'Invalid request', detail: 'Check the form', fieldErrors: { phone: 'Invalid' }, invalidFields: { address: 'Required' }, instance: '/api/test' }, status: 422, statusText: 'Unprocessable Entity', headers: {}, config };
      throw new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, undefined, response);
    }) as AxiosAdapter;
    const failure = await apiClient.get('/test').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiClientError);
    expect(axios.isAxiosError(failure)).toBe(true);
    expect(failure).toMatchObject({ category: 'http', status: 422, problem: { title: 'Invalid request', detail: 'Check the form', instance: '/api/test' }, fieldErrors: { phone: 'Invalid', address: 'Required' } });
  });

  it('passes AbortSignal through and exposes cancellation as a normalized error', async () => {
    apiClient.defaults.adapter = (config) => new Promise((_, reject) => {
      (config.signal as AbortSignal | undefined)?.addEventListener('abort', () => reject(new axios.CanceledError('canceled', config)));
    });
    const controller = new AbortController();
    const pending = apiClient.get('/test', { signal: controller.signal }).catch((error: unknown) => error);
    controller.abort();
    await expect(pending).resolves.toMatchObject({ category: 'canceled' });
  });

  it.each([
    [401, 'Unauthorized', /session has expired/i],
    [403, 'Forbidden', /does not have permission/i],
  ] as const)('turns a gateway %i problem response into a safe message without retrying or signing out', async (status, title, message) => {
    let calls = 0;
    setAccessToken('customer-token');
    apiClient.defaults.adapter = (async (config) => {
      calls += 1;
      const response = { data: { type: 'about:blank', title, status, detail: 'internal policy ROLE_DISPATCHER required', instance: '/api/v1/admin/users' }, status, statusText: title, headers: { 'content-type': 'application/problem+json' }, config };
      throw new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, undefined, response);
    }) as AxiosAdapter;

    const failure = await apiClient.get('/api/v1/admin/users').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiClientError);
    expect(failure).toMatchObject({ category: 'http', status, problem: { title } });
    const shown = friendlyApiError(failure, 'Fallback');
    expect(shown).toMatch(message);
    expect(shown).not.toMatch(/ROLE_DISPATCHER|policy|\/api\//);
    expect(calls).toBe(1);
    expect(getAccessToken()).toBe('customer-token');
  });

  it('preserves safe auth and connection messages without logging response data', () => {
    const log = vi.spyOn(console, 'log');
    const warn = vi.spyOn(console, 'warn');
    const error = vi.spyOn(console, 'error');
    const axiosFailure = (status?: number) => Object.assign(new Error('request failed'), {
      isAxiosError: true,
      ...(status === undefined ? {} : { response: { status } }),
    });
    expect(friendlyApiError(axiosFailure(401), 'Fallback')).toMatch(/session has expired/i);
    expect(friendlyApiError(axiosFailure(403), 'Fallback')).toMatch(/does not have permission/i);
    expect(friendlyApiError(axiosFailure(), 'Fallback')).toMatch(/could not reach SwiftDrop/i);
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('automatically refreshes token on 401 and retries original request', async () => {
    let calls = 0;
    const refreshHandler = vi.fn(async () => {
      setAccessToken('renewed-token');
      return 'renewed-token';
    });
    setTokenRefreshHandler(refreshHandler);
    setAccessToken('expired-token');

    apiClient.defaults.adapter = (async (config) => {
      calls += 1;
      if (calls === 1) {
        const response = { data: { message: 'Token expired' }, status: 401, statusText: 'Unauthorized', headers: {}, config };
        throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, response);
      }
      return { data: { success: true }, status: 200, statusText: 'OK', headers: {}, config };
    }) as AxiosAdapter;

    const res = await apiClient.get('/api/v1/parcels');
    expect(res.data).toEqual({ success: true });
    expect(calls).toBe(2);
    expect(refreshHandler).toHaveBeenCalledTimes(1);
  });

  it('coalesces multiple concurrent 401 requests into a single refresh operation', async () => {
    let calls = 0;
    let refreshCalls = 0;
    const refreshHandler = vi.fn(async () => {
      refreshCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      setAccessToken('renewed-token-concurrent');
      return 'renewed-token-concurrent';
    });
    setTokenRefreshHandler(refreshHandler);
    setAccessToken('expired-token');

    apiClient.defaults.adapter = (async (config) => {
      calls += 1;
      const isRetried = (config.headers?.Authorization as string)?.includes('renewed-token-concurrent');
      if (!isRetried) {
        const response = { data: { message: 'Token expired' }, status: 401, statusText: 'Unauthorized', headers: {}, config };
        throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, response);
      }
      return { data: { path: config.url }, status: 200, statusText: 'OK', headers: {}, config };
    }) as AxiosAdapter;

    const [res1, res2, res3] = await Promise.all([
      apiClient.get('/api/v1/parcels'),
      apiClient.get('/api/v1/couriers'),
      apiClient.get('/api/v1/notifications'),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res3.status).toBe(200);
    expect(refreshCalls).toBe(1);
    expect(calls).toBe(6); // 3 initial failures + 3 successful retries
  });

  it('rejects with 401 if token refresh returns undefined (genuine session expiration)', async () => {
    const refreshHandler = vi.fn(async () => undefined);
    setTokenRefreshHandler(refreshHandler);
    setAccessToken('expired-token');

    apiClient.defaults.adapter = (async (config) => {
      const response = { data: { message: 'Token expired' }, status: 401, statusText: 'Unauthorized', headers: {}, config };
      throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, response);
    }) as AxiosAdapter;

    await expect(apiClient.get('/api/v1/parcels')).rejects.toThrow();
    expect(refreshHandler).toHaveBeenCalledTimes(1);
  });
});
