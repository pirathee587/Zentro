import axios, { AxiosError, type AxiosRequestConfig, type AxiosResponse } from 'axios';
import { env } from '@/shared/config/env';
let token: string | undefined;
export const setAccessToken=(value:string|undefined) => { token=value; };
export const getAccessToken=() => token;

export type TokenRefreshHandler = () => Promise<string | undefined>;
let tokenRefreshHandler: TokenRefreshHandler | undefined;

export const setTokenRefreshHandler = (handler: TokenRefreshHandler | undefined) => {
  tokenRefreshHandler = handler;
};

export const apiClient=axios.create({baseURL:env.VITE_API_BASE_URL,timeout:5000});

export type ApiProblem = {
  title?: string;
  detail?: string;
  fieldErrors?: Record<string, string>;
  invalidFields?: Record<string, string>;
  instance?: string;
};

export type ApiErrorCategory = 'http' | 'network' | 'timeout' | 'canceled';

/** Normalized transport error. It remains Axios-compatible for existing callers. */
export class ApiClientError extends AxiosError {
  readonly category: ApiErrorCategory;
  readonly problem: ApiProblem;
  readonly fieldErrors: Record<string, string>;

  constructor(error: AxiosError) {
    const status = error.response?.status;
    const raw = error.response?.data;
    const body = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const fieldErrors = stringMap(body.fieldErrors);
    const invalidFields = stringMap(body.invalidFields);
    super(error.message, error.code, error.config, error.request, error.response);
    this.name = 'ApiClientError';
    this.status = status;
    this.category = error.code === 'ERR_CANCELED' ? 'canceled'
      : error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' ? 'timeout'
      : status === undefined ? 'network' : 'http';
    this.problem = {
      ...(typeof body.title === 'string' ? { title: body.title } : {}),
      ...(typeof body.detail === 'string' ? { detail: body.detail } : {}),
      ...(Object.keys(fieldErrors).length ? { fieldErrors } : {}),
      ...(Object.keys(invalidFields).length ? { invalidFields } : {}),
      ...(typeof body.instance === 'string' ? { instance: body.instance } : {}),
    };
    this.fieldErrors = { ...fieldErrors, ...invalidFields };
  }
}

function stringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

apiClient.interceptors.request.use((config) => {
  // Keep a request-specific token (for example, a freshly renewed token) instead
  // of replacing it with the last token stored by the auth provider.
  if (token && !config.headers.Authorization) config.headers.Authorization=`Bearer ${token}`;
  return config;
});
interface RetriableRequestConfig extends AxiosRequestConfig {
  _retry?: boolean;
}

let refreshPromise: Promise<string | undefined> | null = null;

apiClient.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      const originalRequest = error.config as RetriableRequestConfig | undefined;
      // Do not attempt refresh for login requests or if already retried
      if (
        originalRequest &&
        !originalRequest._retry &&
        tokenRefreshHandler &&
        !originalRequest.url?.includes('/api/v1/auth/login')
      ) {
        originalRequest._retry = true;
        try {
          if (!refreshPromise) {
            refreshPromise = tokenRefreshHandler().finally(() => {
              refreshPromise = null;
            });
          }
          const newToken = await refreshPromise;
          if (newToken) {
            originalRequest.headers = originalRequest.headers || {};
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
            return apiClient(originalRequest);
          }
        } catch {
          // Token refresh failed; fall through to normal 401 error rejection
        }
      }
    }

    return Promise.reject(
      axios.isAxiosError(error) && !(error instanceof ApiClientError)
        ? new ApiClientError(error)
        : error,
    );
  },
);

export function withBearerToken<D = unknown, P = unknown>(
  tokenValue: string | undefined,
  config: AxiosRequestConfig<D, P> = {},
): AxiosRequestConfig<D, P> {
  if (!tokenValue) return config;
  return { ...config, headers: { ...config.headers, Authorization: `Bearer ${tokenValue}` } };
}
export function friendlyApiError(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback;
  if (error.response?.status === 401) return 'Your session has expired. Please sign in again.';
  if (error.response?.status === 403) return 'Your account does not have permission to do that.';
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'The request timed out. Please check your connection and try again.';
  if (!error.response) return 'We could not reach SwiftDrop. Check your connection and try again.';
  return fallback;
}

export async function terminateServerSession(refreshToken?: string, idToken?: string): Promise<void> {
  if (!refreshToken && !idToken) return;
  try {
    const authority = `${env.VITE_KEYCLOAK_URL}/realms/${env.VITE_KEYCLOAK_REALM}`;
    const body = new URLSearchParams();
    body.set('client_id', env.VITE_KEYCLOAK_CLIENT_ID);
    if (refreshToken) body.set('refresh_token', refreshToken);
    if (idToken) body.set('id_token_hint', idToken);

    await axios.post(`${authority}/protocol/openid-connect/logout`, body.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      withCredentials: true,
      timeout: 3000,
    });
  } catch {
    // ignore
  }
}
