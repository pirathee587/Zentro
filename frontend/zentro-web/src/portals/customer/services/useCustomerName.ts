import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/shared/auth/useAuth';
import { principalCacheScope } from '@/shared/api/queryKeys';
import type { CustomerProfile } from './types';

/**
 * The customer's display name: the profile saved on the Profile page (S1 /users/me, cached under
 * ['customer-profile', scope]) when known, else the name from sign-in. Reads the cache only; no request.
 */
export function useCustomerName(): string {
  const { user } = useAuth();
  const { data } = useQuery<CustomerProfile>({ queryKey: ['customer-profile', principalCacheScope(user?.id)], enabled: false });
  return data?.name?.trim() || user?.name?.trim() || '';
}
