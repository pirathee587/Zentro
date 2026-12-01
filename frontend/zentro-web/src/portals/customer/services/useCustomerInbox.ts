import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useAuth } from '@/shared/auth/useAuth';
import { principalCacheScope } from '@/shared/api/queryKeys';
import { notificationApi } from '@/shared/domain/notifications/api';
import { useInboxStream } from '@/shared/domain/notifications/useInboxStream';

const PORTAL = 'CUSTOMER' as const;

/** S5 answers 503 while the inbox is disabled; polling stops then instead of hammering it. */
export const isInboxUnavailable = (error: unknown) => isAxiosError(error) && error.response?.status === 503;

/**
 * The customer's in-app inbox (S5 /api/v1/notifications, portal CUSTOMER).
 * Uses the same query keys, polling and SSE refresh as the shared NotificationBell, so the header bell,
 * the Notifications page and the dashboard activity feed share one cache. Only one caller should pass
 * `live: true` (the header bell) so a single event stream is opened.
 */
export function useCustomerInbox(page = 0, { live = false }: { live?: boolean } = {}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const scope = principalCacheScope(user?.id);
  const token = user?.accessToken;
  const allowed = !!token && !!user?.roles.includes(PORTAL);
  const query = useQuery({
    queryKey: ['notifications', scope, PORTAL, page],
    queryFn: ({ signal }) => notificationApi.list(PORTAL, page, token!, signal),
    enabled: allowed,
    staleTime: 10000,
    retry: false,
    retryOnMount: false,
    refetchInterval: (state) => (allowed && !isInboxUnavailable(state.state.error) ? 30000 : false),
    refetchOnMount: (state) => !isInboxUnavailable(state.state.error),
    refetchOnWindowFocus: (state) => !isInboxUnavailable(state.state.error),
  });
  const update = useCallback(() => {
    void client.invalidateQueries({ queryKey: ['notifications', scope, PORTAL] });
  }, [client, scope]);
  const read = useMutation({ mutationFn: (id: string) => notificationApi.read(PORTAL, id, token!), onSuccess: update });
  const readAll = useMutation({ mutationFn: () => notificationApi.readAll(PORTAL, token!), onSuccess: update });
  useInboxStream(PORTAL, live && allowed && query.isSuccess ? token : undefined, update);
  return { query, read, readAll, update };
}

/** Notification targets come from the server; only in-portal paths are followed. */
export function safeCustomerTarget(target: string | null | undefined): string | null {
  return typeof target === 'string' && target.startsWith('/customer/') ? target : null;
}
