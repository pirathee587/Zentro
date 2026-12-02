import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Search, ShieldCheck, Truck, Users } from 'lucide-react';
import { useAuth } from '@/shared/auth/useAuth';
import { friendlyApiError } from '@/shared/api/apiClient';
import { listCouriersAdmin, type CourierProfile } from '../api/courierAdminApi';
import { getCourierWorkload, workloadQueryKey, type CourierWorkload } from '../api/workloadApi';

type AvailabilityFilter = 'ALL' | 'AVAILABLE' | 'UNAVAILABLE';

function getInitials(name?: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return 'CR';
}

function formatVehicle(vehicleType?: string | null): string | null {
  if (!vehicleType?.trim()) return null;
  return vehicleType
    .trim()
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function accountStatusTone(status: string): string {
  const upper = status.toUpperCase();
  if (upper === 'ACTIVE') return 'is-active';
  if (upper === 'SUSPENDED') return 'is-warning';
  return 'is-inactive';
}

function WorkloadCard({
  courier,
  profile,
  overloadConfigured,
}: {
  courier: CourierWorkload;
  profile?: CourierProfile;
  overloadConfigured: boolean;
}) {
  const available = courier.availability === 'AVAILABLE';
  const displayName = courier.name?.trim() || profile?.email?.trim() || 'Unnamed Courier';
  const initials = getInitials(displayName);
  const zoneLabel = profile?.assignedZone?.trim() || (profile ? 'Unassigned' : null);
  const vehicleLabel = formatVehicle(profile?.vehicleType) || (profile ? 'Not assigned' : null);
  const subtitle = profile?.email?.trim() || profile?.phone?.trim() || null;

  return (
    <article className="staff-courier-card" data-testid="workload-card">
      <div className="staff-courier-header">
        <div className="staff-courier-identity">
          <span className="sd-workload-avatar" aria-hidden="true">
            {initials}
          </span>
          <div className="staff-courier-title-col">
            <h3>{displayName}</h3>
            {subtitle && <p className="staff-courier-sub">{subtitle}</p>}
          </div>
        </div>
        <span className={`courier-badge ${available ? 'is-active' : 'is-inactive'}`} role="status">
          {available ? 'Available' : 'Unavailable'}
        </span>
      </div>

      <div className="staff-courier-tags">
        <span className={`courier-badge ${accountStatusTone(courier.accountStatus)}`}>
          Account: {courier.accountStatus}
        </span>
        <span className={`courier-badge ${courier.active ? 'is-active' : 'is-inactive'}`}>
          Eligibility: {courier.active ? 'Active' : 'Inactive'}
        </span>
        {!overloadConfigured && (
          <span className="courier-badge is-status">Overload rule unavailable</span>
        )}
      </div>

      <div className="staff-courier-grid">
        <div className="staff-courier-cell">
          <span>Assigned deliveries</span>
          <strong>{courier.assignmentCount}</strong>
        </div>
        {zoneLabel && (
          <div className="staff-courier-cell">
            <span>Zone</span>
            <strong>{zoneLabel}</strong>
          </div>
        )}
        {vehicleLabel && (
          <div className="staff-courier-cell">
            <span>Vehicle</span>
            <strong>{vehicleLabel}</strong>
          </div>
        )}
      </div>
    </article>
  );
}

export function WorkloadPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [availability, setAvailability] = useState<AvailabilityFilter>('ALL');
  const params = {
    search: search.trim() || undefined,
    availability:
      availability === 'ALL'
        ? undefined
        : (availability.toLowerCase() as 'available' | 'unavailable'),
  };

  const workload = useQuery({
    queryKey: workloadQueryKey(params, user?.id),
    enabled: Boolean(user?.accessToken),
    queryFn: ({ signal }) => getCourierWorkload(params, user?.accessToken, signal),
  });

  const profilesQuery = useQuery({
    queryKey: ['dispatcher', 'couriers', 'workload-profiles', user?.id ?? 'anon'],
    enabled: Boolean(user?.accessToken),
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        return await listCouriersAdmin(undefined, user?.accessToken, signal);
      } catch {
        return [] as CourierProfile[];
      }
    },
  });

  const profileByCourierId = useMemo(() => {
    const map = new Map<string, CourierProfile>();
    for (const profile of profilesQuery.data ?? []) {
      map.set(profile.id, profile);
    }
    return map;
  }, [profilesQuery.data]);

  const items = useMemo(() => workload.data?.items ?? [], [workload.data?.items]);
  const totalCount = workload.data?.total ?? items.length;
  const availableCount = useMemo(
    () => items.filter((courier) => courier.availability === 'AVAILABLE').length,
    [items],
  );
  const unavailableCount = useMemo(
    () => items.filter((courier) => courier.availability !== 'AVAILABLE').length,
    [items],
  );
  const hasActiveFilters = Boolean(search.trim() || availability !== 'ALL');

  const handleRefresh = () => {
    void workload.refetch();
    void profilesQuery.refetch();
  };

  return (
    <main className="sd-page-container staff-workload-page" aria-labelledby="workload-title">
      <section className="staff-hero">
        <div>
          <span className="staff-eyebrow">FLEET &amp; DISPATCH OPERATIONS</span>
          <h1 id="workload-title">Courier workload</h1>
          <p>Review assignment counts and current dispatch availability from live service data.</p>
        </div>
        <span className="staff-hero-status">
          {workload.isPending ? 'Loading workload…' : `${totalCount} couriers`}
        </span>
      </section>

      <section className="sd-workload-summary" aria-label="Workload summary">
        <article className="sd-workload-stat">
          <div>
            <span>Total couriers</span>
            <Users size={18} aria-hidden="true" />
          </div>
          <strong>{workload.isPending ? '—' : totalCount}</strong>
        </article>
        <article className="sd-workload-stat is-available">
          <div>
            <span>Available</span>
            <ShieldCheck size={18} aria-hidden="true" />
          </div>
          <strong>{workload.isPending ? '—' : availableCount}</strong>
        </article>
        <article className="sd-workload-stat is-unavailable">
          <div>
            <span>Unavailable</span>
            <Truck size={18} aria-hidden="true" />
          </div>
          <strong>{workload.isPending ? '—' : unavailableCount}</strong>
        </article>
      </section>

      <section className="staff-section" aria-label="Workload filters">
        <div className="staff-filter-bar sd-workload-toolbar">
          <div className="staff-filter-group">
            <div className="sd-workload-search-wrap">
              <Search size={15} className="sd-workload-search-icon" aria-hidden="true" />
              <input
                type="search"
                className="staff-filter-input"
                placeholder="Search couriers…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search workload"
              />
            </div>
            <select
              className="staff-filter-select"
              value={availability}
              onChange={(event) => setAvailability(event.target.value as AvailabilityFilter)}
              aria-label="Filter by availability"
            >
              <option value="ALL">All availability</option>
              <option value="AVAILABLE">Available</option>
              <option value="UNAVAILABLE">Unavailable</option>
            </select>
          </div>
          <button
            type="button"
            className="staff-review-button sd-workload-refresh-btn"
            onClick={handleRefresh}
            disabled={workload.isFetching}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {workload.isFetching ? 'Refreshing…' : 'Refresh workload'}
          </button>
        </div>
      </section>

      <section className="staff-section" aria-label="Courier workload results">
        {workload.isPending ? (
          <div className="staff-panel staff-empty sd-workload-state" role="status">
            <strong>Loading courier workload…</strong>
            <p>Fetching assignment counts and courier availability from dispatch services.</p>
          </div>
        ) : workload.isError ? (
          <div className="staff-panel staff-error sd-workload-state" role="alert">
            <strong>Workload unavailable</strong>
            <p>{friendlyApiError(workload.error, 'Could not load courier workload. Please try again.')}</p>
            <button type="button" className="staff-review-button" onClick={handleRefresh}>
              Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="staff-panel staff-empty sd-workload-state">
            <strong>No couriers found</strong>
            <p>
              {hasActiveFilters
                ? 'No couriers found matching your filters.'
                : 'No courier profiles are registered yet.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                className="staff-review-button"
                onClick={() => {
                  setSearch('');
                  setAvailability('ALL');
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="staff-courier-list">
            {items.map((courier) => (
              <WorkloadCard
                key={courier.courierId}
                courier={courier}
                profile={profileByCourierId.get(courier.courierId)}
                overloadConfigured={Boolean(workload.data?.overloadConfigured)}
              />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
