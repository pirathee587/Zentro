import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/shared/auth/useAuth';
import { principalCacheScope } from '@/shared/api/queryKeys';
import { friendlyApiError } from '@/shared/api/apiClient';
import { getIntegrationAttempts, replayIntegrationWebhook, type IntegrationAttempt } from '../api/integrationAttemptsApi';

function date(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Date unavailable' : parsed.toLocaleString();
}

function AttemptTable({ rows, title, replay }: {
  rows: IntegrationAttempt[]; title: string; replay?: (id: string) => void;
}) {
  return (
    <section className="staff-section">
      <div className="staff-section-heading">
        <div><h2>{title}</h2><p>Latest attempts and terminal outcomes. Payloads and secrets are never exposed.</p></div>
      </div>
      <div className="staff-panel">
        {!rows.length ? <div className="staff-empty">No attempts recorded.</div> : (
          <div className="staff-table-wrap">
            <table className="staff-table">
              <thead><tr><th>Event</th><th>Status</th><th>Attempts</th>{replay && <><th>Merchant</th><th>HTTP</th></>}<th>Last error</th><th>Next attempt</th><th>Updated</th>{replay && <th>Action</th>}</tr></thead>
              <tbody>{rows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.eventType}</strong><small>{row.eventId}</small></td>
                  <td><span className={`staff-status staff-status-${row.status.toLowerCase()}`}>{row.status}</span></td>
                  <td>{row.attempts}</td>
                  {replay && <><td>{row.merchantId || 'Unavailable'}</td><td>{row.responseStatus ?? 'None'}</td></>}
                  <td>{row.lastError || '—'}</td>
                  <td>{row.nextAttemptAt ? date(row.nextAttemptAt) : 'None scheduled'}</td>
                  <td>{date(row.updatedAt)}</td>
                  {replay && <td>{row.status === 'FAILED' && <button className="staff-review-button"
                    type="button" onClick={() => replay(row.id)}>Replay delivery</button>}</td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

export function IntegrationAttemptsPage() {
  const { user } = useAuth();
  const [page, setPage] = useState(0);
  const client = useQueryClient();
  const prefix = ['integration-attempts', principalCacheScope(user?.id)];
  const query = useQuery({
    queryKey: [...prefix, page], enabled: Boolean(user),
    queryFn: ({ signal }) => getIntegrationAttempts(page, 25, signal),
  });
  const retry = useMutation({
    mutationFn: replayIntegrationWebhook,
    onSuccess: () => client.invalidateQueries({ queryKey: prefix }),
  });
  const { data, error, isPending: loading } = query;
  const refresh = () => { void query.refetch(); };
  const replay = (id: string) => {
    if (!retry.isPending && window.confirm('Replay this failed webhook delivery?')) retry.mutate(id);
  };

  return (
    <main className="staff-main">
      <section className="staff-hero">
        <div><span className="staff-eyebrow">SWIFTDROP OPERATIONS</span><h1>Integration attempts</h1>
          <p>Monitor notification and merchant webhook delivery outcomes.</p></div>
        <button className="staff-review-button" type="button" onClick={refresh} disabled={query.isFetching}>Refresh</button>
      </section>
      {loading && <div className="staff-panel staff-empty" role="status">Loading integration history…</div>}
      {!loading && Boolean(error) && <div className="staff-panel staff-error" role="alert">
        {friendlyApiError(error, 'Could not load integration history. Please try again.')}
        <button className="staff-review-button" type="button" onClick={refresh}>Retry</button>
      </div>}
      {!loading && !error && data && <>
        <AttemptTable rows={data.notifications} title={`Notifications (${data.totalNotifications})`} />
        <AttemptTable rows={data.webhooks} title={`Webhooks (${data.totalWebhooks})`} replay={replay} />
        <nav aria-label="Integration history pages">
          <button type="button" className="staff-review-button" disabled={page === 0}
            onClick={() => setPage(page - 1)}>Previous page</button>
          <span>Page {page + 1}</span>
          <button type="button" className="staff-review-button"
            disabled={(page + 1) * data.size >= Math.max(data.totalNotifications, data.totalWebhooks)}
            onClick={() => setPage(page + 1)}>Next page</button>
        </nav>
        {retry.isSuccess && <p role="status">Webhook replay scheduled.</p>}
        {retry.isError && <p role="alert">{friendlyApiError(retry.error, 'This webhook delivery cannot be replayed.')}</p>}
      </>}
    </main>
  );
}
