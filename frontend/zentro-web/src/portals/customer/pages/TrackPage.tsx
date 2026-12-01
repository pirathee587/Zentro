import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, CircleAlert, Package, Truck } from 'lucide-react';
import { useAuth } from '@/shared/auth/useAuth';
import { principalCacheScope } from '@/shared/api/queryKeys';
import { useTrackingStream } from '@/shared/domain/tracking/useTrackingStream';
import { getParcel, listParcels, type Parcel } from '../services/customerApi';
import { TRACKING_REF_INPUT, formatDateTime, isFailed, statusBadge } from '../services/parcelView';
import { ParcelFooter, ParcelSummary } from '../components/ParcelSummary';
import { Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Input, Loading, Skeleton, cn, iconProps } from '../ui';

/** Set by the booking flow: the new parcel may not be in S4's read model yet (Kafka lag). */
export type TrackLocationState = { justBooked?: boolean; parcel?: Parcel } | null;

class NotIndexedYet extends Error {}
const LAG_DELAYS = [1000, 2000, 4000];

function TrackingHistory({ parcel }: { parcel: Parcel }) {
  const events = [...(parcel.timeline ?? [])].reverse();
  const failed = isFailed(parcel);
  const delivered = statusBadge(parcel).label === 'Delivered';
  return (
    <Card className="sw-c4">
      <CardHeader title="Tracking history" description="Newest first" />
      {events.length === 0 ? (
        <EmptyState icon={<Package {...iconProps} />} title="No updates yet" description="Milestones appear here as your parcel moves." />
      ) : (
        <ul className="sw-tl">
          {events.map((event, index) => {
            const newest = index === 0;
            const Icon = newest ? (failed ? CircleAlert : delivered ? Check : Truck) : Check;
            return (
              <li key={event.id || `${event.title}-${event.timestamp}`} className="done">
                <span className={cn('sw-n-ic', newest && (failed ? 'err' : 'hot'))} aria-hidden="true"><Icon {...iconProps} /></span>
                <div>
                  <div className="t">{event.title}</div>
                  <div className="d"><time dateTime={event.timestamp}>{formatDateTime(event.timestamp)}</time>{event.description ? ` · ${event.description}` : ''}</div>
                </div>
                <span />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Your own most recent parcels, offered as quick links (the design's "Try:" line). */
function RecentRefs() {
  const { user } = useAuth();
  const recent = useQuery({
    queryKey: ['customer-parcels', principalCacheScope(user?.id), { page: 1, size: 2, status: 'ALL', q: '' }],
    queryFn: ({ signal }) => listParcels({ page: 1, limit: 2, status: 'ALL' }, signal),
    staleTime: 30000,
  });
  const refs = recent.data?.parcels.map((parcel) => parcel.trackingRef) ?? [];
  if (!refs.length) return null;
  return (
    <p className="sw-dim" style={{ fontSize: 12.5, margin: '-8px 0 20px 8px' }}>
      Your recent parcels:{' '}
      {refs.map((ref, index) => (
        <span key={ref}>{index > 0 && ' · '}<Link className="sw-mono" style={{ color: 'var(--sd-accent-600)' }} to={`/customer/track/${encodeURIComponent(ref)}`}>{ref}</Link></span>
      ))}
    </p>
  );
}

export function TrackPage() {
  const { trackingRef: param = '' } = useParams();
  const ref = decodeURIComponent(param).trim().toUpperCase();
  const location = useLocation();
  const state = location.state as TrackLocationState;
  const navigate = useNavigate();
  const { user } = useAuth();
  const [input, setInput] = useState(ref);
  const [formError, setFormError] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const valid = TRACKING_REF_INPUT.test(ref);
  const justBooked = !!state?.justBooked;

  useEffect(() => { setInput(ref); setFormError(''); }, [ref]);

  const query = useQuery({
    queryKey: ['customer-track', principalCacheScope(user?.id), ref],
    queryFn: async ({ signal }) => {
      const parcel = await getParcel(ref, false, signal);
      // Straight after booking, S4 may not have the parcel yet: retry with backoff instead of "not found".
      if (!parcel && justBooked) throw new NotIndexedYet('This parcel is still being set up.');
      return parcel;
    },
    enabled: valid,
    retry: (failures, error) => error instanceof NotIndexedYet && failures < LAG_DELAYS.length,
    retryDelay: (attempt) => LAG_DELAYS[Math.min(attempt, LAG_DELAYS.length - 1)],
    placeholderData: state?.parcel && state.parcel.trackingRef === ref ? state.parcel : undefined,
    refetchInterval: (current) => (current.state.data ? 30000 : false),
    staleTime: 10000,
  });

  // Live updates: the tracking event stream (S4) triggers an immediate refresh; polling is the fallback.
  const { refetch } = query;
  const refreshFromStream = useCallback(() => { void refetch(); }, [refetch]);
  useTrackingStream(valid && query.data ? ref : '', refreshFromStream);

  // Announce status and milestone changes to assistive technology.
  const previous = useRef<Parcel | null>(null);
  useEffect(() => {
    const current = query.data;
    const before = previous.current;
    if (current && before && before.trackingRef === current.trackingRef && !query.isPlaceholderData) {
      if (statusBadge(before).label !== statusBadge(current).label) setAnnouncement(`Shipment status updated to ${statusBadge(current).label}.`);
      else if ((before.timeline?.length ?? 0) !== (current.timeline?.length ?? 0)) {
        setAnnouncement(`New milestone added: ${current.timeline[current.timeline.length - 1]?.title ?? 'update'}.`);
      }
    }
    if (current && !query.isPlaceholderData) previous.current = current;
  }, [query.data, query.isPlaceholderData]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = input.trim().toUpperCase();
    if (!next) { setFormError('Enter a tracking number'); return; }
    if (!TRACKING_REF_INPUT.test(next)) { setFormError('Enter a valid tracking number, e.g. ZT-7K3QX9M2PA.'); return; }
    setFormError('');
    navigate(`/customer/track/${encodeURIComponent(next)}`);
  };

  const parcel = query.data;
  const stillSyncing = query.isError && query.error instanceof NotIndexedYet;

  return (
    <section className="sw-page" aria-labelledby="track-title">
      <div className="sw-head"><div>
        <p className="sw-crumb">Track</p>
        <h1 className="sw-h1" id="track-title">Where&apos;s my <em className="sw-serif">parcel?</em></h1>
        <p className="sw-sub">Enter a tracking number to see every update.</p>
      </div></div>

      <form className="sw-card sw-mb" role="search" aria-label="Track a parcel" onSubmit={submit}
        style={{ padding: 8, borderRadius: 999, display: 'flex', gap: 8, maxWidth: 720 }}>
        <div className="sw-search" style={{ flex: 1 }}>
          <Package {...iconProps} />
          <Input id="track-input" aria-label="Tracking number" value={input} onChange={(event) => setInput(event.target.value)}
            placeholder="Enter your tracking number, e.g. ZT-HEQ0XFH79H" autoComplete="off" spellCheck={false}
            invalid={!!formError} aria-describedby={formError ? 'track-input-error' : undefined}
            style={{ border: 0, boxShadow: 'none', height: 46 }} />
        </div>
        <Button type="submit" variant="dark" style={{ height: 46 }}>Track parcel <ArrowRight {...iconProps} /></Button>
      </form>
      {formError && <p className="sw-err-t" id="track-input-error" role="alert" style={{ margin: '-8px 0 16px 8px' }}>{formError}</p>}
      <RecentRefs />

      <div className="sw-sr" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>

      {!ref ? null : !valid ? (
        <Card><EmptyState tone="err" icon={<CircleAlert {...iconProps} />} title={`"${ref}" is not a tracking number`}
          description="Tracking numbers look like ZT-7K3QX9M2PA. Check it and try again." /></Card>
      ) : query.isPending ? (
        <div className="sw-grid">
          <Card className="sw-c8"><CardBody><Loading label="Loading tracking…">
            <Skeleton width={240} height={28} /><div style={{ height: 12 }} /><Skeleton width="40%" /><div style={{ height: 40 }} /><Skeleton height={64} />
          </Loading></CardBody></Card>
          <Card className="sw-c4"><CardBody><Skeleton height={160} /></CardBody></Card>
        </div>
      ) : stillSyncing ? (
        <Card><ErrorState title="Your parcel is still being set up" description="New bookings can take a few seconds to appear in tracking."
          onRetry={() => void query.refetch()} retrying={query.isFetching} /></Card>
      ) : query.isError ? (
        <Card><ErrorState title="We couldn't load this parcel" onRetry={() => void query.refetch()} retrying={query.isFetching} /></Card>
      ) : !parcel ? (
        <Card><EmptyState tone="err" icon={<CircleAlert {...iconProps} />} title={`No parcel found for "${ref}"`}
          description="Check the tracking number and try again." /></Card>
      ) : (
        <div className="sw-grid">
          <Card className="sw-c8" style={{ display: 'flex', flexDirection: 'column' }}>
            <CardBody style={{ flex: 1 }}><ParcelSummary parcel={parcel} variant="track" /></CardBody>
            <ParcelFooter parcel={parcel} variant="track" />
          </Card>
          <TrackingHistory parcel={parcel} />
        </div>
      )}
    </section>
  );
}

export default TrackPage;
