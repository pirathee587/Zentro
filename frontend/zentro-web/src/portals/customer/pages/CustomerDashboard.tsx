import type { ReactNode } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bell, CircleCheck, Download, Flag, Package, Plus, RefreshCw, Search, Truck, Wallet } from 'lucide-react';
import { useAuth } from '@/shared/auth/useAuth';
import { useCustomerName } from '../services/useCustomerName';
import { principalCacheScope } from '@/shared/api/queryKeys';
import { getDashboardOverview, type DashboardOverview } from '../services/customerApi';
import { formatMoney } from '../services/formatters';
import { formatShortDate, place } from '../services/parcelView';
import { useNow } from '../services/useDebounced';
import { useStoredTickets } from '../services/supportTickets';
import { isInboxUnavailable, useCustomerInbox } from '../services/useCustomerInbox';
import { notificationKind, notificationTime } from '../services/notificationView';
import { ParcelFooter, ParcelSummary, StatusBadge } from '../components/ParcelSummary';
import { QuickEstimate } from '../components/QuickEstimate';
import {
  Button, ButtonLink, Card, CardBody, CardHeader, EmptyState, ErrorState, Loading, Skeleton, cn, iconProps,
} from '../ui';

const MONTH = () => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'Asia/Colombo' }).format(new Date());

function updatedLabel(updatedAt: number, now: number) {
  const minutes = Math.floor((now - updatedAt) / 60000);
  if (!updatedAt || minutes < 1) return 'Updated just now';
  return minutes < 60 ? `Updated ${minutes} min ago` : `Updated ${Math.floor(minutes / 60)} h ago`;
}

function Kpi({ title, icon, value, unit, footer, hero = false }: {
  title: string; icon: ReactNode; value: ReactNode; unit?: string; footer: ReactNode; hero?: boolean;
}) {
  return (
    <Card className={cn('sw-kpi sw-c3', hero && 'sw-hero')}>
      <div className="sw-kpi-top">{title}<span className="sw-kpi-ic" aria-hidden="true">{icon}</span></div>
      <div className="sw-kpi-v">{unit && <small>{unit}</small>}{value}</div>
      <div className="sw-kpi-f">{footer}</div>
    </Card>
  );
}

function KpiSkeleton() {
  return (
    <Loading label="Loading your dashboard…" className="sw-grid sw-mb">
      {[0, 1, 2, 3].map((index) => (
        <Card key={index} className={cn('sw-kpi sw-c3', index === 0 && 'sw-hero')}>
          <Skeleton width="55%" /><Skeleton width="40%" height={34} /><Skeleton width="70%" height={12} />
        </Card>
      ))}
    </Loading>
  );
}

/** Stat cards (design row 1). The fourth card counts open reports sent from this device, else awaiting pickup. */
function Kpis({ overview }: { overview: DashboardOverview }) {
  const s = overview.summary;
  const { ids, results } = useStoredTickets();
  const [first, ...others] = s.monthlyFees;
  const ticketsLoading = results.some((result) => result.isPending);
  const openReports = results.filter((result) => result.data && result.data.status !== 'Resolved').length;
  return (
    <div className="sw-grid sw-mb">
      <Kpi hero title="This month's spend" icon={<Wallet {...iconProps} />} unit={first?.currency ?? 'LKR'}
        value={new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(first?.amount ?? 0))}
        footer={others.length ? `Also ${others.map((fee) => formatMoney(fee.amount, fee.currency)).join(' · ')} in ${MONTH()}` : `Your bookings in ${MONTH()}`} />
      <Kpi title="Active parcels" icon={<Package {...iconProps} />} value={s.activeCount}
        footer={`${s.inTransitCount} moving · ${s.awaitingPickupCount} awaiting pickup`} />
      <Kpi title="Delivered" icon={<CircleCheck {...iconProps} />} value={s.deliveredCount}
        footer={s.failedCount ? `${s.failedCount} could not be delivered`
          : s.deliveredCount === 0 && overview.liveParcel?.estimatedDeliveryDate ? `First delivery expected ${formatShortDate(overview.liveParcel.estimatedDeliveryDate)}`
            : `Of ${s.totalParcels} parcel${s.totalParcels === 1 ? '' : 's'} sent`} />
      {ids.length ? (
        <Kpi title="Open reports" icon={<Flag {...iconProps} />} value={ticketsLoading ? <Skeleton width={40} height={34} /> : openReports}
          footer={<Link to="/customer/support/report">Report an issue →</Link>} />
      ) : (
        <Kpi title="Awaiting pickup" icon={<Flag {...iconProps} />} value={s.awaitingPickupCount}
          footer={<Link to="/customer/support/report">Report an issue →</Link>} />
      )}
    </div>
  );
}

/** Design "Live tracking": the customer's most relevant moving parcel (S4 customerLiveDelivery). */
function LiveTracking({ query, now }: { query: ReturnType<typeof useDashboard>; now: number }) {
  const parcel = query.data?.liveParcel;
  return (
    <Card className="sw-c8" style={{ display: 'flex', flexDirection: 'column' }}>
      <CardHeader title="Live tracking" description={query.isSuccess ? updatedLabel(query.dataUpdatedAt, now) : ' '}
        actions={<>
          <Button variant="ghost" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}>
            <RefreshCw {...iconProps} style={query.isFetching ? { animation: 'sw-spin .8s linear infinite' } : undefined} />Refresh
          </Button>
          {parcel && <ButtonLink size="sm" to={`/customer/receipts?ref=${encodeURIComponent(parcel.trackingRef)}`}><Download {...iconProps} />Receipt</ButtonLink>}
        </>} />
      <CardBody style={{ flex: 1 }}>
        {query.isPending ? (
          <Loading label="Loading live tracking…">
            <Skeleton width={220} height={28} /><div style={{ height: 12 }} /><Skeleton width="45%" /><div style={{ height: 40 }} /><Skeleton height={60} />
          </Loading>
        ) : query.isError ? (
          <ErrorState title="Live tracking is unavailable" onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : parcel ? (
          <ParcelSummary parcel={parcel} />
        ) : (
          <EmptyState icon={<Truck {...iconProps} />} title="Nothing on the move right now"
            description="Your next parcel shows up here as soon as it is booked."
            actions={<ButtonLink variant="accent" size="sm" to="/customer/send"><Plus {...iconProps} />Send a parcel</ButtonLink>} />
        )}
      </CardBody>
      {parcel && <ParcelFooter parcel={parcel} />}
    </Card>
  );
}

function RecentShipments({ query }: { query: ReturnType<typeof useDashboard> }) {
  const navigate = useNavigate();
  const rows = query.data?.recentParcels ?? [];
  return (
    <Card className="sw-c8">
      <CardHeader title="Recent shipments" description="Click a row to see its tracking" className="sw-pb14"
        actions={<ButtonLink size="sm" to="/customer/history">View all <ArrowRight {...iconProps} /></ButtonLink>} />
      {query.isPending ? (
        <Loading label="Loading recent shipments…" className="sw-card-b"><div style={{ display: 'grid', gap: 14 }}>{[0, 1, 2, 3].map((row) => <Skeleton key={row} height={18} />)}</div></Loading>
      ) : query.isError ? (
        <ErrorState title="Recent shipments are unavailable" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<Package {...iconProps} />} title="No shipments yet" description="Parcels you send appear here."
          actions={<ButtonLink variant="accent" size="sm" to="/customer/send"><Plus {...iconProps} />Send a parcel</ButtonLink>} />
      ) : (
        <div className="sw-tbl-wrap">
          <table className="sw-table">
            <thead><tr><th scope="col">Tracking no.</th><th scope="col">Route</th><th scope="col">Status</th><th scope="col" className="sw-r">Fee</th></tr></thead>
            <tbody>
              {rows.map((parcel) => {
                const to = `/customer/track/${encodeURIComponent(parcel.trackingRef)}`;
                return (
                  <tr key={parcel.id || parcel.trackingRef} className="sw-row" onClick={() => navigate(to)}>
                    <td className="sw-mono"><Link className="sw-row-link" to={to}>{parcel.trackingRef}</Link></td>
                    <td>{place(parcel.sender)} → {place(parcel.recipient)}</td>
                    <td><StatusBadge parcel={parcel} /></td>
                    <td className="sw-r">{parcel.formattedFee}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** Design "Recent activity": the newest four entries of the S5 inbox (same cache as the bell). */
function RecentActivity() {
  const { query } = useCustomerInbox(0);
  const items = (query.data?.items ?? []).slice(0, 4);
  return (
    <Card className="sw-c4">
      <CardHeader title="Recent activity" description="Latest updates on your parcels" />
      {query.isPending ? (
        <Loading label="Loading recent activity…" className="sw-card-b"><div style={{ display: 'grid', gap: 18 }}>{[0, 1, 2].map((row) => <Skeleton key={row} height={34} />)}</div></Loading>
      ) : query.isError ? (
        <ErrorState title={isInboxUnavailable(query.error) ? 'Updates are not available yet' : 'Could not load updates'}
          onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Bell {...iconProps} />} title="No updates yet" description="Parcel updates appear here." />
      ) : (
        <ul className="sw-tl">
          {items.map((item) => {
            const kind = notificationKind(item);
            const Icon = kind === 'delivered' || kind === 'booked' ? CircleCheck : kind === 'transit' ? Truck : Package;
            return (
              <li key={item.id} className={item.readAt ? undefined : 'done'}>
                <span className={cn('sw-n-ic', !item.readAt && 'hot', kind === 'failed' && 'err')} aria-hidden="true"><Icon {...iconProps} /></span>
                <div><div className="t">{item.title}</div><div className="d">{item.message}</div></div>
                <time className="sw-n-time" dateTime={item.occurredAt}>{notificationTime(item.occurredAt)}</time>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function useDashboard() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['customer-dashboard', principalCacheScope(user?.id)],
    queryFn: ({ signal }) => getDashboardOverview(signal),
    staleTime: 15000,
    refetchInterval: 60000,
  });
}

export function CustomerDashboard() {
  const query = useDashboard();
  const now = useNow();
  const displayName = useCustomerName();
  const firstName = displayName.split(/\s+/)[0] || 'there';
  const s = query.data?.summary;
  const outForDelivery = query.data?.liveParcel?.rawStatus === 'OUT_FOR_DELIVERY';

  return (
    <section className="sw-page" aria-labelledby="dashboard-title">
      <div className="sw-head">
        <div>
          <p className="sw-crumb">Customer dashboard</p>
          <h1 className="sw-h1" id="dashboard-title">Welcome back, <em className="sw-serif">{firstName}</em></h1>
          <p className="sw-sub">
            {!s ? 'Here is what is happening with your parcels.'
              : s.activeCount === 0 ? 'No parcels on the move right now.'
                : `You have ${s.activeCount} active parcel${s.activeCount === 1 ? '' : 's'}.${outForDelivery ? ' One is out for delivery today.' : ''}`}
          </p>
        </div>
        <div className="sw-actions">
          <ButtonLink to="/customer/track"><Search {...iconProps} />Track parcel</ButtonLink>
          <ButtonLink variant="accent" to="/customer/send"><Plus {...iconProps} />Send a parcel</ButtonLink>
        </div>
      </div>

      {query.isPending ? <KpiSkeleton /> : query.isError ? (
        <Card className="sw-mb"><ErrorState title="We couldn't load your dashboard" description="Your parcel numbers are unavailable right now. Try again in a moment."
          onRetry={() => void query.refetch()} retrying={query.isFetching} /></Card>
      ) : <Kpis overview={query.data} />}

      <div className="sw-grid sw-mb">
        <LiveTracking query={query} now={now} />
        <QuickEstimate />
      </div>
      <div className="sw-grid">
        <RecentShipments query={query} />
        <RecentActivity />
      </div>
    </section>
  );
}

export default CustomerDashboard;
