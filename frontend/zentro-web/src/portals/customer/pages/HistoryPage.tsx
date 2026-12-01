import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Download, Package, Receipt, Search } from 'lucide-react';
import { useAuth } from '@/shared/auth/useAuth';
import { principalCacheScope } from '@/shared/api/queryKeys';
import { listParcels } from '../services/customerApi';
import { formatShortDate, place, sizeLabel, statusBadge, toCsv, weightLabel } from '../services/parcelView';
import { useDebounced } from '../services/useDebounced';
import { StatusBadge } from '../components/ParcelSummary';
import { useToast } from '../components/Toast';
import { Button, ButtonLink, Card, EmptyState, ErrorState, Input, Loading, Segmented, Skeleton, iconProps } from '../ui';

const PAGE_SIZE = 10;
type Filter = 'all' | 'moving' | 'created' | 'delivered' | 'failed';
/** History tabs → S2 /parcels/mine `status` values (IN_PROGRESS = picked up, in transit or out for delivery). */
const STATUS: Record<Filter, string> = { all: 'ALL', moving: 'IN_PROGRESS', created: 'CREATED', delivered: 'DELIVERED', failed: 'FAILED' };
const FILTERS: Filter[] = ['all', 'moving', 'created', 'delivered', 'failed'];
const isFilter = (value: string | null): value is Filter => !!value && (FILTERS as string[]).includes(value);

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function HistoryPage() {
  const { user, login } = useAuth();
  const scope = principalCacheScope(user?.id);
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const filter: Filter = isFilter(params.get('status')) ? (params.get('status') as Filter) : 'all';
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const [search, setSearch] = useState(q);
  const debouncedSearch = useDebounced(search.trim(), 300);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '' || (key === 'status' && value === 'all') || (key === 'page' && value === '1')) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  useEffect(() => { setSearch(q); }, [q]);
  useEffect(() => {
    if (debouncedSearch !== q) update({ q: debouncedSearch || null, page: null });
    // update() reads the latest params; only the debounced text should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);

  const key = { page, size: PAGE_SIZE, status: STATUS[filter], q };
  const query = useQuery({
    queryKey: ['customer-parcels', scope, key],
    queryFn: ({ signal }) => listParcels({ page, limit: PAGE_SIZE, status: STATUS[filter], q: q || undefined }, signal),
    placeholderData: keepPreviousData,
    staleTime: 10000,
  });
  const allCount = useQuery({
    queryKey: ['customer-parcels', scope, { page: 1, size: 1, status: 'ALL', q: '' }],
    queryFn: ({ signal }) => listParcels({ page: 1, limit: 1, status: 'ALL' }, signal),
    staleTime: 30000,
  });

  const rows = query.data?.parcels ?? [];
  const total = query.data?.total ?? 0;
  const first = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const last = Math.min(page * PAGE_SIZE, total);
  const expired = query.isError && isAxiosError(query.error) && query.error.response?.status === 401;

  const exportCsv = () => {
    const header = ['Tracking number', 'From', 'To', 'Booked', 'Size', 'Weight', 'Status', 'Fee'];
    const body = rows.map((parcel) => [parcel.trackingRef, place(parcel.sender), place(parcel.recipient), formatShortDate(parcel.createdAt),
      sizeLabel(parcel.parcel?.size), weightLabel(parcel.parcel?.weightKg), statusBadge(parcel).label, parcel.formattedFee]);
    download(`swiftdrop-shipments-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([header, ...body]));
    showToast({ title: `Exported ${rows.length} parcel${rows.length === 1 ? '' : 's'} to CSV`, type: 'success' });
  };

  return (
    <section className="sw-page" aria-labelledby="history-title">
      <div className="sw-head">
        <div>
          <p className="sw-crumb">History</p>
          <h1 className="sw-h1" id="history-title">All your <em className="sw-serif">shipments</em></h1>
          <p className="sw-sub">Search, filter and open any parcel you&apos;ve sent.</p>
        </div>
        <Button onClick={exportCsv} disabled={!rows.length}><Download {...iconProps} />Export CSV</Button>
      </div>

      <Card>
        <div className="sw-card-h sw-pb16">
          <Segmented variant="pills" label="Filter shipments by status" value={filter} onChange={(value) => update({ status: value, page: null })}
            options={[
              { value: 'all', label: <>All {allCount.data && <span className="sw-dim">{allCount.data.total}</span>}</> },
              { value: 'moving', label: 'In progress' }, { value: 'created', label: 'Created' },
              { value: 'delivered', label: 'Delivered' }, { value: 'failed', label: 'Failed' },
            ]} />
          <div className="sw-search" style={{ width: 300, maxWidth: '100%' }}>
            <Search {...iconProps} />
            <Input type="search" aria-label="Search tracking number or place" placeholder="Search tracking no. or place…" value={search}
              maxLength={100} onChange={(event) => setSearch(event.target.value)} style={{ height: 38 }} />
          </div>
        </div>

        {query.isPending ? (
          <Loading label="Loading your shipments…" className="sw-card-b">
            <div style={{ display: 'grid', gap: 16 }}>{Array.from({ length: 5 }, (_, row) => <Skeleton key={row} height={20} />)}</div>
          </Loading>
        ) : expired ? (
          <div role="alert"><EmptyState tone="err" icon={<Package {...iconProps} />} title="Your session has expired"
            description="Sign in again to see your shipments." actions={<Button variant="dark" size="sm" onClick={() => void login('/customer/history')}>Sign in again</Button>} /></div>
        ) : query.isError ? (
          <ErrorState title="We couldn't load your shipments" onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : rows.length === 0 ? (
          <EmptyState icon={<Search {...iconProps} />} title={filter === 'all' && !q ? 'No shipments yet' : 'No parcels match your filters.'}
            description={filter === 'all' && !q ? 'Parcels you send appear here.' : undefined}
            actions={filter === 'all' && !q
              ? <ButtonLink variant="accent" size="sm" to="/customer/send">Send a parcel</ButtonLink>
              : <Button size="sm" onClick={() => { setSearch(''); update({ status: null, q: null, page: null }); }}>Clear filters</Button>} />
        ) : (
          <div className="sw-tbl-wrap" aria-busy={query.isFetching}>
            <table className="sw-table">
              <caption className="sw-sr">Your shipments, page {page}</caption>
              <thead><tr>
                <th scope="col">Tracking no.</th><th scope="col">Route</th><th scope="col">Booked</th><th scope="col">Size</th>
                <th scope="col">Status</th><th scope="col" className="sw-r">Fee</th><th scope="col"><span className="sw-sr">Receipt</span></th>
              </tr></thead>
              <tbody>
                {rows.map((parcel) => {
                  const to = `/customer/track/${encodeURIComponent(parcel.trackingRef)}`;
                  const details = [sizeLabel(parcel.parcel?.size), weightLabel(parcel.parcel?.weightKg)].filter(Boolean).join(' · ');
                  return (
                    <tr key={parcel.id || parcel.trackingRef} className="sw-row" onClick={() => navigate(to)}>
                      <td className="sw-mono"><Link className="sw-row-link" to={to}>{parcel.trackingRef}</Link></td>
                      <td>{place(parcel.sender)} → {place(parcel.recipient)}</td>
                      <td className="sw-dim">{formatShortDate(parcel.createdAt) || '—'}</td>
                      <td>{details || '—'}</td>
                      <td>
                        <StatusBadge parcel={parcel} />
                        {parcel.failureReason && <div className="sw-dim" style={{ fontSize: 12, marginTop: 4, whiteSpace: 'normal' }}>{parcel.failureReason}</div>}
                      </td>
                      <td className="sw-r">{parcel.formattedFee || '—'}</td>
                      <td className="sw-r" onClick={(event) => event.stopPropagation()}>
                        <ButtonLink variant="ghost" size="sm" iconOnly to={`/customer/receipts?ref=${encodeURIComponent(parcel.trackingRef)}`}
                          aria-label={`Receipt for ${parcel.trackingRef}`}><Receipt {...iconProps} /></ButtonLink>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="sw-tbl-foot">
          <span role="status">{query.isSuccess && total > 0 ? `Showing ${first}–${last} of ${total} parcel${total === 1 ? '' : 's'}` : ''}</span>
          <nav className="sw-actions" aria-label="Pages">
            <Button size="sm" disabled={page <= 1 || query.isFetching} onClick={() => update({ page: String(page - 1) })}>Previous</Button>
            <Button size="sm" disabled={last >= total || query.isFetching} onClick={() => update({ page: String(page + 1) })}>Next</Button>
          </nav>
        </div>
      </Card>
    </section>
  );
}

export default HistoryPage;
