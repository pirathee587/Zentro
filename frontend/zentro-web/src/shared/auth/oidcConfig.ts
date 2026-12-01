import { InMemoryWebStorage, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { env } from '@/shared/config/env';
import { sanitizeReturnTo } from './authContext';
import { terminateServerSession } from '@/shared/api/apiClient';

const authority = `${env.VITE_KEYCLOAK_URL}/realms/${env.VITE_KEYCLOAK_REALM}`;
const isE2eTestBuild = import.meta.env.MODE === 'e2e-test';

/** OIDC user/token data stays in memory. Only short-lived authorization state uses sessionStorage. */
export const oidcConfig = {
  authority,
  client_id: env.VITE_KEYCLOAK_CLIENT_ID,
  redirect_uri: `${window.location.origin}/callback`,
  silent_redirect_uri: `${window.location.origin}/silent-callback`,
  post_logout_redirect_uri: `${window.location.origin}/`,
  response_type: 'code',
  scope: 'openid profile email roles',
  automaticSilentRenew: true,
  accessTokenExpiringNotificationTimeInSeconds: 120,
  silentRequestTimeoutInSeconds: 15,
  userStore: new WebStorageStateStore({
    store: typeof window !== 'undefined' ? window.sessionStorage : new InMemoryWebStorage(),
  }),
  stateStore: new WebStorageStateStore({
    store: typeof window !== 'undefined' ? window.sessionStorage : new InMemoryWebStorage(),
  }),
};

export const oidcManager = new UserManager(oidcConfig);

const originalGetUser = oidcManager.getUser.bind(oidcManager);
oidcManager.getUser = async function () {
  if (isE2eTestBuild && typeof window !== 'undefined'
      && (window as unknown as { __E2E__?: boolean }).__E2E__) {
    const e2eUser = window.sessionStorage.getItem('zentro.e2e-user');
    if (e2eUser) {
      try {
        return JSON.parse(e2eUser);
      } catch {
        // Fall back to normal user store
      }
    }
  }
  return originalGetUser();
};

const originalRemoveUser = oidcManager.removeUser.bind(oidcManager);
oidcManager.removeUser = async function () {
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem('zentro.e2e-user');
  }
  return originalRemoveUser();
};

const originalSigninSilent = oidcManager.signinSilent.bind(oidcManager);
oidcManager.signinSilent = async function (args) {
  if (isE2eTestBuild && typeof window !== 'undefined' && (window as unknown as { __E2E__?: boolean }).__E2E__) {
    return null;
  }
  return originalSigninSilent(args);
};

const originalSigninRedirect = oidcManager.signinRedirect.bind(oidcManager);
oidcManager.signinRedirect = async function (args) {
  // If an external identity provider (such as Google OAuth) is explicitly requested, proceed with Keycloak broker
  if (args?.extraQueryParams?.kc_idp_hint) {
    return originalSigninRedirect(args);
  }
  // For standard user authentication or session recovery, navigate to the official application /login page
  if (typeof window !== 'undefined' && window.location && window.location.origin) {
    const rawReturnTo = (args?.state as { returnTo?: string })?.returnTo;
    const cleanReturnTo = sanitizeReturnTo(rawReturnTo);
    const entryPoint = (args?.state as { entryPoint?: string })?.entryPoint;
    const target = new URL('/login', window.location.origin);
    if (cleanReturnTo && cleanReturnTo !== '/') target.searchParams.set('returnTo', cleanReturnTo);
    if (entryPoint === 'merchant') target.searchParams.set('mode', 'merchant');
    window.location.replace(target.toString());
    return;
  }
  return originalSigninRedirect(args);
};

oidcManager.signoutRedirect = async function (args) {
  const origin = window.location.origin;
  let target = new URL('/', origin);
  if (args?.post_logout_redirect_uri) {
    try {
      const requested = new URL(args.post_logout_redirect_uri, origin);
      if (requested.origin === origin) target = requested;
    } catch { /* Keep the landing page as fallback. */ }
  }

  const current = await oidcManager.getUser().catch(() => null);
  await oidcManager.removeUser().catch(() => undefined);
  const idToken = args?.id_token_hint ?? current?.id_token;
  if (idToken) {
    // End the browser's Keycloak SSO session, including its first-party cookies.
    const endSession = new URL(authority + '/protocol/openid-connect/logout');
    endSession.searchParams.set('id_token_hint', idToken);
    endSession.searchParams.set('post_logout_redirect_uri', target.toString());
    window.location.replace(endSession.toString());
    return;
  }
  if (current?.refresh_token) await terminateServerSession(current.refresh_token);
  window.location.replace(target.toString());
};

/** Remove tokens left by older builds that persisted OIDC users in localStorage. */
export function clearLegacyStoredTokens(): void {
  if (typeof window === 'undefined') return;
  for (const storage of [window.localStorage]) {
    const legacyKeys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((key): key is string => key?.startsWith('oidc.user:') === true);
    legacyKeys.forEach((key) => storage.removeItem(key));
  }
}
