import React, { useMemo, useState } from 'react';
import { Button, Input, Select } from '@/shared/ui';
import axios from 'axios';
import { friendlyApiError } from '@/shared/api/apiClient';
import type { MerchantWebhook, MerchantWebhookDelivery } from '../api/merchantApi';
import {
  useMerchantWebhookQuery,
  useMerchantWebhookDeliveriesQuery,
  useMerchantOrdersQuery,
  useRegisterMerchantWebhookMutation,
  useDisableMerchantWebhookMutation,
  useEnableMerchantWebhookMutation,
  useTestMerchantWebhookMutation,
  useRetryMerchantWebhookMutation,
  useRotateMerchantWebhookSecretMutation,
} from '../hooks/useMerchantQueries';
import {
  RETRY_POLICY,
  SIGNATURE_VERIFICATION_NODE,
  WEBHOOK_EVENTS,
  WEBHOOK_HEADERS,
  WEBHOOK_PAYLOAD_EXAMPLE,
  webhookUrlProblem,
} from './integrationContract';
import { CodeBlock, ConfirmDialog, OneTimeSecret } from '../components/IntegrationUi';

type EndpointAction = 'rotate' | 'disable' | 'replace';

const CONFIRMATION_COPY: Record<EndpointAction, { title: string; body: string; confirm: string }> = {
  rotate: {
    title: 'Rotate signing secret?',
    body: 'The current secret stops working immediately. Update your receiver with the new secret, then send a test event.',
    confirm: 'Rotate secret',
  },
  disable: {
    title: 'Disable webhook endpoint?',
    body: 'SwiftDrop will stop sending events to this endpoint. Pending deliveries are closed as failed. You can enable it again later.',
    confirm: 'Disable endpoint',
  },
  replace: {
    title: 'Replace webhook endpoint?',
    body: 'The new URL gets a new signing secret and must be verified again. The old secret stops working immediately.',
    confirm: 'Replace endpoint',
  },
};

const DELIVERY_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  RETRY: 'Retry scheduled',
  SUCCEEDED: 'Delivered',
  FAILED: 'Failed',
};

/** Webhook API errors: S5 problem details for 4xx are merchant-safe and actionable, so show them. */
function webhookError(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 0;
    const data = error.response?.data as { detail?: unknown; fieldErrors?: Record<string, unknown> } | undefined;
    const fieldError = data?.fieldErrors && Object.values(data.fieldErrors).find(value => typeof value === 'string');
    const detail = fieldError ?? data?.detail;
    if (status === 503) return 'Webhook delivery is temporarily unavailable on SwiftDrop. Try again later or contact support.';
    if (status >= 400 && status < 500 && status !== 401 && status !== 403 && typeof detail === 'string' && detail.trim()) return detail;
  }
  return friendlyApiError(error, fallback);
}

function deliveryBadge(status: string) {
  if (status === 'SUCCEEDED') return 'sd-badge-approved';
  if (status === 'FAILED') return 'sd-badge-coral';
  return 'sd-badge-yellow';
}

function verificationView(webhook: MerchantWebhook) {
  if (webhook.verificationStatus === 'VERIFIED') return { label: 'Verified', badge: 'sd-badge-approved' };
  if (webhook.verificationStatus === 'FAILED') return { label: 'Verification failed', badge: 'sd-badge-coral' };
  return { label: 'Not tested', badge: 'sd-badge-light' };
}

function formatTime(value?: string | null) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}

function shortId(value: string) {
  return value.length > 8 ? `${value.slice(0, 8)}…` : value;
}

function EndpointCard() {
  const config = useMerchantWebhookQuery();
  const register = useRegisterMerchantWebhookMutation();
  const disable = useDisableMerchantWebhookMutation();
  const enable = useEnableMerchantWebhookMutation();
  const rotate = useRotateMerchantWebhookSecretMutation();
  const test = useTestMerchantWebhookMutation();
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [secret, setSecret] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState<EndpointAction | null>(null);
  const registered = config.data ?? null;
  const busy = register.isPending || disable.isPending || enable.isPending || rotate.isPending || test.isPending;
  const actionError = register.error || disable.error || enable.error || rotate.error || test.error;

  const resetMessages = () => { setNotice(''); [register, disable, enable, rotate, test].forEach(m => m.reset()); };

  const doRegister = () => {
    resetMessages();
    register.mutate(url.trim(), { onSuccess: result => {
      setSecret(result.secret); setUrl('');
      setNotice('Endpoint saved. Update your receiver with the new secret, then send a test event.');
    } });
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const problem = webhookUrlProblem(url);
    setUrlError(problem ?? '');
    if (problem) return;
    if (registered) setConfirmation('replace'); else doRegister();
  };

  const confirm = () => {
    const action = confirmation;
    setConfirmation(null);
    resetMessages();
    if (action === 'replace') doRegister();
    if (action === 'rotate') rotate.mutate(undefined, { onSuccess: result => {
      setSecret(result.secret); setNotice('Signing secret rotated. Update your receiver, then send a test event.');
    } });
    if (action === 'disable') disable.mutate(undefined, { onSuccess: () => setNotice('Endpoint disabled. No new events will be sent.') });
  };

  const notFound = config.isError && (config.error as { response?: { status?: number } })?.response?.status === 404;
  const verification = registered ? verificationView(registered) : null;

  return (
    <section className="sd-card mw-card" aria-labelledby="webhook-endpoint-heading">
      <div className="sd-card-header">
        <h2 id="webhook-endpoint-heading" className="sd-card-title">Endpoint</h2>
        {registered && verification && (
          <div className="mw-badges">
            <span className={registered.active ? 'sd-badge-approved' : 'sd-badge-light'}>{registered.active ? 'Enabled' : 'Disabled'}</span>
            <span className={verification.badge}>{verification.label}</span>
          </div>
        )}
      </div>

      {config.isLoading && <p className="mw-muted">Loading webhook configuration…</p>}
      {config.isError && !notFound && (
        <div role="alert" className="sd-flash-error">
          <p>{friendlyApiError(config.error, 'Could not load webhook configuration.')}</p>
          <Button type="button" variant="secondary" onClick={() => void config.refetch()}>Retry</Button>
        </div>
      )}
      {!config.isLoading && !registered && !(config.isError && !notFound) && (
        <p className="mw-muted">No endpoint registered. Add the HTTPS URL of your server&apos;s webhook receiver.</p>
      )}

      {registered && (
        <dl className="mw-facts">
          <div><dt>URL</dt><dd className="mw-code">{registered.url}</dd></div>
          <div><dt>Signing secret</dt><dd className="mw-code">{registered.secretPrefix}••••••••</dd></div>
          <div><dt>Last test</dt><dd>
            {registered.verificationAttemptedAt
              ? <>{formatTime(registered.verificationAttemptedAt)}{registered.verificationHttpStatus ? ` · HTTP ${registered.verificationHttpStatus}` : ' · no response'}</>
              : 'Never — send a test event to verify the endpoint.'}
          </dd></div>
          <div><dt>Updated</dt><dd>{formatTime(registered.updatedAt)}</dd></div>
        </dl>
      )}

      {registered && (
        <div className="merchant-webhook-actions">
          {registered.active ? <>
            <Button type="button" disabled={busy} onClick={() => { resetMessages(); test.mutate(undefined, { onSuccess: result => setNotice(
              result.verificationStatus === 'VERIFIED'
                ? `Test event delivered (HTTP ${result.verificationHttpStatus}). Endpoint verified.`
                : `Test event was not acknowledged${result.verificationHttpStatus ? ` (HTTP ${result.verificationHttpStatus})` : ''}. Check your receiver and try again.`) }); }}>
              {test.isPending ? 'Sending…' : 'Send test event'}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmation('rotate')}>Rotate signing secret</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmation('disable')}>Disable</Button>
          </> : (
            <Button type="button" disabled={busy} onClick={() => { resetMessages(); enable.mutate(undefined, { onSuccess: () => setNotice('Endpoint enabled. Send a test event to verify it.') }); }}>
              {enable.isPending ? 'Enabling…' : 'Enable endpoint'}
            </Button>
          )}
        </div>
      )}

      {notice && <p role="status" className="sd-flash-notice">{notice}</p>}
      {actionError && <p role="alert" className="sd-flash-error">{webhookError(actionError, 'The webhook could not be updated.')}</p>}
      {secret && <OneTimeSecret title="Save this signing secret now" secret={secret} copyLabel="Copy signing secret" copiedText="Signing secret copied."
        description="SwiftDrop shows it only once. Store it in your server's secret store; you need it to verify signatures."
        hide={() => setSecret('')} />}

      <form onSubmit={submit} noValidate className="mw-form">
        <label className="sd-input-label" htmlFor="webhook-url">{registered ? 'Replace endpoint URL' : 'Endpoint URL'}</label>
        <div className="mw-form-row">
          <Input id="webhook-url" type="url" inputMode="url" autoComplete="off" value={url}
            aria-invalid={Boolean(urlError)} aria-describedby="webhook-url-help"
            onChange={event => { setUrl(event.target.value); setUrlError(''); }}
            placeholder="https://your-store.example/webhooks/swiftdrop" />
          <Button type="submit" disabled={busy || !url.trim()}>{register.isPending ? 'Saving…' : registered ? 'Replace' : 'Register'}</Button>
        </div>
        <p id="webhook-url-help" className={urlError ? 'mw-field-error' : 'mw-muted'} role={urlError ? 'alert' : undefined}>
          {urlError || 'Public HTTPS only. Private, local and redirecting endpoints are rejected.'}
        </p>
      </form>

      {confirmation && <ConfirmDialog copy={CONFIRMATION_COPY[confirmation]} dismiss={() => setConfirmation(null)} confirm={confirm} />}
    </section>
  );
}

function DeliveryHistory() {
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState('');
  const config = useMerchantWebhookQuery();
  const deliveries = useMerchantWebhookDeliveriesQuery(true, page, true, status || undefined);
  const orders = useMerchantOrdersQuery();
  const retry = useRetryMerchantWebhookMutation();
  const orderRefs = useMemo(() => new Map((orders.data ?? []).map(order => [order.id, order.externalOrderRef])), [orders.data]);
  const data = deliveries.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const canRetry = (item: MerchantWebhookDelivery) => item.status === 'FAILED' && config.data?.active === true;

  return (
    <section className="sd-card mw-card" aria-labelledby="webhook-history-heading">
      <div className="sd-card-header mw-history-header">
        <div>
          <h2 id="webhook-history-heading" className="sd-card-title">Delivery history</h2>
          <p className="mw-muted">Every event SwiftDrop sent to your endpoint. Refreshes every 10 seconds while this page is open.</p>
        </div>
        <div className="mw-history-tools">
          <label className="sd-input-label" htmlFor="webhook-status-filter">Status</label>
          <Select id="webhook-status-filter" value={status} onChange={event => { setStatus(event.target.value); setPage(0); }}>
            <option value="">All</option>
            <option value="PENDING">Pending</option>
            <option value="RETRY">Retry scheduled</option>
            <option value="SUCCEEDED">Delivered</option>
            <option value="FAILED">Failed</option>
          </Select>
          <Button type="button" variant="secondary" onClick={() => void deliveries.refetch()} disabled={deliveries.isFetching}>
            {deliveries.isFetching ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </div>

      {deliveries.isLoading && <p className="mw-muted">Loading delivery history…</p>}
      {deliveries.isError && (
        <div role="alert" className="sd-flash-error">
          <p>{friendlyApiError(deliveries.error, 'Could not load delivery history.')}</p>
          <Button type="button" variant="secondary" onClick={() => void deliveries.refetch()}>Retry</Button>
        </div>
      )}
      {deliveries.isSuccess && data && data.items.length === 0 && (
        <p className="mw-muted">{status ? 'No deliveries with this status.' : 'No webhook deliveries yet. Events appear here when your orders change status.'}</p>
      )}

      {data && data.items.length > 0 && (
        <div className="sd-table-wrap">
          <table className="sd-table mw-table">
            <thead><tr>
              <th scope="col">Time</th><th scope="col">Event</th><th scope="col">Order ref</th><th scope="col">Tracking</th>
              <th scope="col">Parcel status</th><th scope="col">Delivery</th><th scope="col">HTTP</th><th scope="col">Attempts</th>
              <th scope="col">Details</th><th scope="col"><span className="sr-only">Action</span></th>
            </tr></thead>
            <tbody>{data.items.map(item => (
              <tr key={item.id}>
                <td className="sd-cell-date">{formatTime(item.createdAt)}</td>
                <td><span className="mw-event">{item.eventType}</span><code className="mw-id" title={item.eventId}>{shortId(item.eventId)}</code></td>
                <td className="mw-nowrap">{orderRefs.get(item.parcelId) ?? '—'}</td>
                <td className="sd-cell-ref">{item.trackingRef ?? '—'}</td>
                <td>{item.parcelStatus ? item.parcelStatus.replaceAll('_', ' ') : '—'}</td>
                <td><span className={deliveryBadge(item.status)}>{DELIVERY_STATUS_LABEL[item.status] ?? item.status}</span></td>
                <td>{item.responseStatus ?? '—'}</td>
                <td>{item.attempts}</td>
                <td className="mw-details">
                  {item.lastError ?? (item.status === 'SUCCEEDED' ? 'Acknowledged' : '')}
                  {item.nextAttemptAt && item.status !== 'SUCCEEDED' && item.status !== 'FAILED' && <span className="mw-muted"> Next attempt {formatTime(item.nextAttemptAt)}</span>}
                </td>
                <td>{canRetry(item) && (
                  <Button type="button" variant="secondary" disabled={retry.isPending} onClick={() => retry.mutate(item.id)}
                    aria-label={`Retry delivery ${shortId(item.eventId)}`}>Retry</Button>
                )}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {data && data.total > data.size && (
        <nav className="mw-pager" aria-label="Delivery history pages">
          <Button type="button" variant="secondary" disabled={page === 0 || deliveries.isFetching} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="mw-muted">Page {page + 1} of {pages} · {data.total} deliveries</span>
          <Button type="button" variant="secondary" disabled={page + 1 >= pages || deliveries.isFetching} onClick={() => setPage(page + 1)}>Next</Button>
        </nav>
      )}
      {retry.isSuccess && <p role="status" className="sd-flash-notice">Retry scheduled. The delivery will be sent again shortly.</p>}
      {retry.isError && <p role="alert" className="sd-flash-error">{webhookError(retry.error, 'This delivery cannot be retried.')}</p>}
    </section>
  );
}

function IntegrationGuide() {
  return (
    <details className="sd-card mw-card mw-guide mw-guide-details">
      <summary className="mw-guide-summary">
        <span>Integration guide</span>
        <span className="mw-guide-summary-meta">Events, HMAC-SHA256 verification &amp; retry policy</span>
      </summary>
      <div className="mw-guide-content" aria-labelledby="webhook-guide-heading">
        <h2 id="webhook-guide-heading" className="sr-only">Integration guide</h2>
        <p className="mw-muted">
          Webhooks push delivery updates to your server. Each request is a JSON <code>POST</code> signed with your endpoint&apos;s
          signing secret (separate from your API key). Match events to your orders with <code>aggregateId</code> (the order
          <code> id</code> returned when you created it) or <code>payload.trackingRef</code>.
        </p>

        <div className="mw-guide-grid">
          <div>
            <h3 className="mw-subheading">Events</h3>
            <ul className="mw-list">{WEBHOOK_EVENTS.map(event => <li key={event.name}><code>{event.name}</code> — {event.description}</li>)}</ul>
          </div>
          <div>
            <h3 className="mw-subheading">Headers</h3>
            <ul className="mw-list">{WEBHOOK_HEADERS.map(header => <li key={header.name}><code>{header.name}</code> — {header.description}</li>)}</ul>
          </div>
        </div>

        <CodeBlock label="Example body" code={WEBHOOK_PAYLOAD_EXAMPLE} />
        <CodeBlock label="Verify the signature (Node.js)" code={SIGNATURE_VERIFICATION_NODE} />

        <h3 className="mw-subheading">Acknowledgement and retries</h3>
        <ul className="mw-list">{RETRY_POLICY.map(rule => <li key={rule}>{rule}</li>)}</ul>
      </div>
    </details>
  );
}

export function WebhooksPage() {
  return (
    <main className="sd-page-container merchant-webhooks-page" aria-label="Merchant Webhooks">
      <div className="sd-page-header">
        <div className="sd-page-title-group">
          <h1 className="sd-page-title">Webhooks</h1>
          <p className="sd-page-subtitle">Receive signed delivery updates on your server and review every delivery attempt.</p>
        </div>
      </div>
      <div className="mw-stack">
        <EndpointCard />
        <DeliveryHistory />
        <IntegrationGuide />
      </div>
    </main>
  );
}
