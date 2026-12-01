import { useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { apiClient, withBearerToken } from '@/shared/api/apiClient';
import { principalCacheScope } from '@/shared/api/queryKeys';
import { Button, Input, Select } from '@/shared/ui';
import { useAuth } from '@/shared/auth/useAuth';
import { useCourierAssignments } from '../hooks/useCourierAssignments';
import { listFormerAssignments, listHistoricalProofs } from '../api/deliveryApi';
import { CourierPage, ReadState, ProofBadge } from './CourierPageParts';
import { assignedDate, assignedDay, completionLabels } from './courierPageUtils';

type HistoryMode = 'proofs' | 'confirmed' | 'archive';

export function CourierHistoryPage() {
  const { user } = useAuth();
  return <HistoryView key={user?.id || 'anonymous'} user={user} />;
}

function HistoryView({ user }: { user: ReturnType<typeof useAuth>['user'] }) {
  const [mode, setMode] = useState<HistoryMode>('proofs');
  const switchView = user?.accessToken && (
    <div className="cs-actions">
      {mode !== 'proofs' && (
        <Button type="button" variant="secondary" onClick={() => setMode('proofs')}>
          View current proof records
        </Button>
      )}
      {mode !== 'confirmed' && (
        <Button type="button" variant="secondary" onClick={() => setMode('confirmed')}>
          View confirmed deliveries
        </Button>
      )}
      {mode !== 'archive' && (
        <Button type="button" variant="secondary" onClick={() => setMode('archive')}>
          View delivery archive
        </Button>
      )}
    </div>
  );
  if (mode === 'confirmed' && user?.id && user.accessToken) {
    return <CompletedHistory user={user} action={switchView} />;
  }
  if (mode === 'archive' && user?.id && user.accessToken) {
    return <ArchiveHistory user={user} action={switchView} />;
  }
  return <HistoryRecords switchView={switchView} />;
}

type CompletedDelivery = { parcelId: string; trackingReference: string; completedAt: string };
const historyPageSize = 100;

function CompletedHistory({ user, action }: { user: NonNullable<ReturnType<typeof useAuth>['user']>; action: React.ReactNode }) {
  const [page, setPage] = useState(0);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const validDates = !from || !to || from <= to;
  const query = useQuery({
    queryKey: ['courier-confirmed-history', principalCacheScope(user.id), page, from, to],
    enabled: validDates,
    gcTime: 0,
    queryFn: async ({ signal }) => (await apiClient.get<CompletedDelivery[]>('/api/v1/courier/earnings', {
      ...withBearerToken(user.accessToken, { signal }),
      params: { from: from || undefined, to: to || undefined, offset: page * historyPageSize },
    })).data,
  });
  return <CourierPage title="Confirmed deliveries" description="Deliveries confirmed after proof approval, including records awaiting an earning rate." action={action}>
    <section className="cs-card" aria-label="Confirmed delivery records">
      <div className="cs-filter">
        <label>Completed from <Input type="date" value={from} onChange={event => { setFrom(event.target.value); setPage(0); }} /></label>
        <label>Completed through <Input type="date" value={to} onChange={event => { setTo(event.target.value); setPage(0); }} /></label>
      </div>
      {!validDates && <p role="alert">The start date must be on or before the end date.</p>}
      {validDates && (query.isPending ? <ReadState loading retry={() => void query.refetch()} />
        : query.isError ? <ReadState error={query.error} retry={() => void query.refetch()} />
          : <>
            {query.data.length === 0 ? <p>No confirmed deliveries in this date range.</p>
              : <ul className="cs-list">{query.data.map(delivery => <li key={delivery.parcelId}>
                <Link to={`/track/${encodeURIComponent(delivery.trackingReference)}`}>{delivery.trackingReference}</Link>
                <time dateTime={delivery.completedAt}>{assignedDate(delivery.completedAt)}</time>
                <span>Delivered</span>
              </li>)}</ul>}
            {(page > 0 || query.data.length === historyPageSize) && <nav className="cs-pagination" aria-label="Confirmed delivery pages">
              <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
              <span>Page {page + 1}</span>
              <Button variant="secondary" disabled={query.data.length < historyPageSize} onClick={() => setPage(page + 1)}>Next</Button>
            </nav>}
          </>)}
    </section>
  </CourierPage>;
}
const reviewStatusLabels: Record<string, string> = {
  PENDING_REVIEW: 'Pending dispatcher review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  COMPLETION_PENDING: 'Approved, awaiting confirmation',
  COMPLETION_PROCESSING: 'Completion in progress',
  COMPLETED: 'Completed',
  COMPLETION_FAILED: 'Completion failed',
  BLOCKED: 'Blocked',
};

function ArchiveHistory({ user, action }: { user: NonNullable<ReturnType<typeof useAuth>['user']>; action: React.ReactNode }) {
  const [assignmentPage, setAssignmentPage] = useState(0);
  const [proofPage, setProofPage] = useState(0);
  const assignmentsQuery = useCourierAssignments();
  const formerQuery = useQuery({
    queryKey: ['courier-former-assignments', principalCacheScope(user.id), assignmentPage],
    gcTime: 0,
    queryFn: ({ signal }) => listFormerAssignments(user.accessToken, assignmentPage * historyPageSize, signal),
  });
  const proofsQuery = useQuery({
    queryKey: ['courier-historical-proofs', principalCacheScope(user.id), proofPage],
    gcTime: 0,
    queryFn: ({ signal }) => listHistoricalProofs(user.accessToken, proofPage * historyPageSize, signal),
  });
  const failedDeliveries = (assignmentsQuery.data ?? []).filter(row => row.parcelStatus === 'FAILED');

  return <CourierPage title="Delivery & proof archive" description="Failed deliveries, reassigned or cancelled assignments, and your immutable proof submissions." action={action}>
    <section className="cs-card" aria-labelledby="archive-failed-heading">
      <h2 id="archive-failed-heading">Failed deliveries</h2>
      {assignmentsQuery.isPending ? <ReadState loading retry={() => void assignmentsQuery.refetch()} />
        : assignmentsQuery.isError ? <ReadState error={assignmentsQuery.error} retry={() => void assignmentsQuery.refetch()} />
          : failedDeliveries.length === 0 ? <p>No failed deliveries on your current assignments.</p>
            : <ul className="cs-list">{failedDeliveries.map(row => <li key={row.parcelId}>
              <div>
                <h3>{row.trackingRef || `Parcel ${row.parcelId}`}</h3>
                <p className="cs-muted">Assigned {assignedDate(row.assignedAt)} · Failed</p>
                {row.recipient && <p className="cs-muted">
                  {[row.recipient.name, row.recipient.address, row.recipient.city, row.recipient.phone].filter(Boolean).join(' · ')}
                </p>}
                {row.parcel && <p className="cs-muted">
                  {[row.parcel.size, row.parcel.weightKg && `${row.parcel.weightKg} kg`, row.parcel.category].filter(Boolean).join(' · ')}
                </p>}
              </div>
              <Link to={`/courier/deliveries/${row.parcelId}`}>View delivery</Link>
            </li>)}</ul>}
    </section>
    <section className="cs-card" aria-labelledby="archive-reassigned-heading">
      <h2 id="archive-reassigned-heading">Reassigned and cancelled assignments</h2>
      {formerQuery.isPending ? <ReadState loading retry={() => void formerQuery.refetch()} />
        : formerQuery.isError ? <ReadState error={formerQuery.error} retry={() => void formerQuery.refetch()} />
          : <>
            {formerQuery.data.length === 0 ? <p>No reassigned or cancelled assignments.</p>
              : <ul className="cs-list">{formerQuery.data.map(item => <li key={item.auditId}>
                <div>
                  <h3>Parcel {item.parcelId}</h3>
                  <p className="cs-muted">{item.outcome === 'REASSIGNED' ? 'Reassigned' : 'Cancelled'} · <time dateTime={item.changedAt}>{assignedDate(item.changedAt)}</time></p>
                </div>
                <span className="cs-badge">{item.outcome === 'REASSIGNED' ? 'Reassigned' : 'Cancelled'}</span>
              </li>)}</ul>}
            {(assignmentPage > 0 || formerQuery.data.length === historyPageSize) && <nav className="cs-pagination" aria-label="Former assignment pages">
              <Button variant="secondary" disabled={assignmentPage === 0} onClick={() => setAssignmentPage(assignmentPage - 1)}>Previous</Button>
              <span>Page {assignmentPage + 1}</span>
              <Button variant="secondary" disabled={formerQuery.data.length < historyPageSize} onClick={() => setAssignmentPage(assignmentPage + 1)}>Next</Button>
            </nav>}
          </>}
    </section>
    <section className="cs-card" aria-labelledby="archive-proofs-heading">
      <h2 id="archive-proofs-heading">Immutable proof revision history</h2>
      {proofsQuery.isPending ? <ReadState loading retry={() => void proofsQuery.refetch()} />
        : proofsQuery.isError ? <ReadState error={proofsQuery.error} retry={() => void proofsQuery.refetch()} />
          : <>
            {proofsQuery.data.length === 0 ? <p>No historical proof revisions recorded.</p>
              : <ul className="cs-list">{proofsQuery.data.map(rev => <li key={rev.revisionId}>
                <div>
                  <h3>Parcel {rev.parcelId} · Revision {rev.revisionNo}</h3>
                  <p className="cs-muted">Recipient: {rev.recipientName} · Ref: {rev.proofReference} · Submitted {assignedDate(rev.submittedAt)}</p>
                  {rev.rejectionReason && <p role="note">Rejection reason: {rev.rejectionReason}</p>}
                </div>
                <span className="cs-badge">{reviewStatusLabels[rev.reviewStatus ?? ''] ?? completionLabels[rev.completionState] ?? rev.completionState}</span>
              </li>)}</ul>}
            {(proofPage > 0 || proofsQuery.data.length === historyPageSize) && <nav className="cs-pagination" aria-label="Proof revision pages">
              <Button variant="secondary" disabled={proofPage === 0} onClick={() => setProofPage(proofPage - 1)}>Previous</Button>
              <span>Page {proofPage + 1}</span>
              <Button variant="secondary" disabled={proofsQuery.data.length < historyPageSize} onClick={() => setProofPage(proofPage + 1)}>Next</Button>
            </nav>}
          </>}
    </section>
  </CourierPage>;
}

function HistoryRecords({ switchView }: { switchView: React.ReactNode }) {
  const { user } = useAuth();
  const query = useCourierAssignments();
  const [search, setSearch] = useState('');
  const [state, setState] = useState('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const invalidRange = Boolean(from && to && from > to);
  const records = (query.data ?? []).filter(
    (row) => row.proofId !== null || row.parcelStatus === 'FAILED' || row.assignmentStatus === 'REJECTED',
  );
  const matches = records
    .filter(
      (row) =>
        !invalidRange &&
        `${row.parcelId} ${row.trackingRef ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()) &&
        (state === 'ALL' || state === row.completionState) &&
        (!from || assignedDay(row.assignedAt) >= from) &&
        (!to || assignedDay(row.assignedAt) <= to),
    )
    .sort(
      (a, b) => b.assignedAt.localeCompare(a.assignedAt) || a.parcelId.localeCompare(b.parcelId),
    );
  const pages = Math.max(1, Math.ceil(matches.length / 10));
  const current = Math.min(page, pages);
  const visible = matches.slice((current - 1) * 10, current * 10);
  return (
    <CourierPage
      title="History"
      description="Proof records for deliveries currently assigned to you."
      action={
        user?.accessToken && (
          <div className="cs-actions">
            <Button disabled={query.isFetching} onClick={() => void query.refetch()}>
              <RefreshCw size={16} aria-hidden="true" /> Refresh
            </Button>
            {switchView}
          </div>
        )
      }
    >
      <p className="cs-notice">
        These proof records cover your current assignments. Open confirmed deliveries for the
        tracking references and dates of completed, dispatcher-approved deliveries.
      </p>
      {!user?.accessToken ? (
        <p role="status">Sign in to view your delivery records.</p>
      ) : query.isPending ? (
        <ReadState loading retry={() => void query.refetch()} />
      ) : query.isError ? (
        <ReadState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <section className="cs-card" aria-labelledby="history-records">
          <h2 id="history-records">Available proof records</h2>
          <div className="cs-filter">
            <label>
              Search parcel ID
              <Input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label>
              Proof state
              <Select
                value={state}
                onChange={(e) => {
                  setState(e.target.value);
                  setPage(1);
                }}
              >
                <option value="ALL">All proof states</option>
                {Object.entries(completionLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Assigned from
              <Input
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label>
              Assigned through
              <Input
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPage(1);
                }}
              />
            </label>
          </div>
          <p className="cs-muted">
            Dates use Asia/Colombo and refer to assignment, not completion.
          </p>
          <Button
            onClick={() => {
              setSearch('');
              setState('ALL');
              setFrom('');
              setTo('');
              setPage(1);
            }}
          >
            Clear filters
          </Button>
          {invalidRange && <p role="alert">The start date must be on or before the end date.</p>}
          <p role="status">{matches.length} matching proof records</p>
          {visible.length ? (
            <ul className="cs-list">
              {visible.map((row) => (
                <li key={row.parcelId}>
                  <div>
                    <h3>{row.trackingRef ? `${row.trackingRef} · Parcel ${row.parcelId}` : `Parcel ${row.parcelId}`}</h3>
                    <p className="cs-muted">
                      Assigned {assignedDate(row.assignedAt)}
                      {row.parcelStatus ? ` · ${row.parcelStatus.replaceAll('_', ' ')}` : ''}
                    </p>
                    {row.recipient && <p className="cs-muted">
                      {[row.recipient.name, row.recipient.address, row.recipient.city, row.recipient.phone].filter(Boolean).join(' · ')}
                    </p>}
                    {row.parcel && <p className="cs-muted">
                      {[row.parcel.size, row.parcel.weightKg && `${row.parcel.weightKg} kg`, row.parcel.category].filter(Boolean).join(' · ')}
                    </p>}
                    {row.proofId ? <ProofBadge state={row.completionState} />
                      : <span className="cs-badge">{row.parcelStatus === 'FAILED' ? 'Delivery failed' : 'Assignment rejected'}</span>}
                  </div>
                  <Link to={`/courier/deliveries/${row.parcelId}`}>View delivery and proof</Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="cs-state">
              <h3>
                {records.length ? 'No records match your filters' : 'No proof records available'}
              </h3>
              <p className="cs-muted">
                {records.length
                  ? 'Try another proof state, parcel ID or assignment date.'
                  : 'Proof recorded for your current assignments will appear here.'}
              </p>
            </div>
          )}
          {pages > 1 && (
            <nav className="cs-pagination" aria-label="Pages of loaded proof records">
              <Button disabled={current <= 1} onClick={() => setPage(current - 1)}>
                Previous
              </Button>
              <span aria-live="polite">
                Page {current} of {pages}
              </span>
              <Button disabled={current >= pages} onClick={() => setPage(current + 1)}>
                Next
              </Button>
            </nav>
          )}
        </section>
      )}
    </CourierPage>
  );
}
