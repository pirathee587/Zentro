import { useState } from 'react';
import { friendlyApiError } from '@/shared/api/apiClient';
import { Button, ErrorState, Spinner } from '@/shared/ui';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  useMerchantApiKeyQuery,
  useIssueMerchantApiKeyMutation,
  useRevokeMerchantApiKeyMutation,
} from '../hooks/useMerchantQueries';
import { CodeBlock, ConfirmDialog, OneTimeSecret, type ConfirmCopy } from '../components/IntegrationUi';
import {
  API_BASE_URL,
  CREATE_ORDER_CURL,
  GET_ORDER_CURL,
  LIST_ORDERS_CURL,
  PARCEL_STATUSES,
  TRACKING_CURL,
} from './integrationContract';

type KeyAction = 'rotate' | 'revoke';

const CONFIRMATION_COPY: Record<KeyAction, ConfirmCopy> = {
  rotate: {
    title: 'Rotate API key?',
    body: 'A new key is created and the current key stops working immediately. Update your server right after.',
    confirm: 'Rotate key',
  },
  revoke: {
    title: 'Revoke API key?',
    body: 'The current key stops working immediately. Your integration cannot create orders until you generate a new key.',
    confirm: 'Revoke key',
  },
};

const RESPONSE_CODES = [
  ['201', 'Order created. Body contains id, trackingRef and status.'],
  ['200', 'Same externalOrderRef and identical body: the original order is returned (safe retry).'],
  ['400', 'Validation failed. The body lists the invalid fields.'],
  ['401', 'API key missing, invalid or revoked. Do not send an Authorization header with X-API-Key.'],
  ['403', 'Merchant account is not approved or is suspended.'],
  ['409', 'externalOrderRef was already used with different order details.'],
  ['422', 'The order cannot be priced (for example an unsupported city).'],
  ['429 / 503', 'Rate limited or temporarily unavailable. Retry with backoff using the same externalOrderRef.'],
] as const;

const SAFETY = [
  { id: 'store', title: 'Where to store it', body: "Keep it in your server's secret store or environment variables. Never put it in a web page, mobile app, URL or public repository." },
  { id: 'leaks', title: 'If it leaks', body: 'Rotate or revoke the key from this page. Requests with the old key are rejected immediately.' },
  { id: 'roles', title: 'Who can use it', body: 'Only approved, active merchant accounts can create keys, and a key only acts on its own merchant’s orders.' },
] as const;

function formatDate(value?: string | null) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}

export function ApiKeysPage() {
  const key = useMerchantApiKeyQuery();
  const issue = useIssueMerchantApiKeyMutation();
  const revoke = useRevokeMerchantApiKeyMutation();
  const [secret, setSecret] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState<KeyAction | null>(null);
  const [openSection, setOpenSection] = useState<string | null>('store');

  const activeKey = key.data?.active === true;
  const busy = issue.isPending || revoke.isPending;
  const keyStatus = key.isLoading ? 'Loading' : key.isError ? 'Unavailable'
    : !key.data ? 'Not configured' : activeKey ? 'Active' : 'Revoked';
  const statusBadge = activeKey ? 'sd-badge-approved' : key.data && !activeKey ? 'sd-badge-coral' : 'sd-badge-light';
  const actionError = issue.error || revoke.error;

  const generate = (rotated: boolean) => {
    setSecret(''); setNotice(''); issue.reset(); revoke.reset();
    issue.mutate(undefined, { onSuccess: result => {
      setSecret(result.secret);
      if (rotated) setNotice('Key rotated. The previous key no longer works.');
    } });
  };

  const confirm = () => {
    const action = confirmation;
    setConfirmation(null);
    if (action === 'rotate') generate(true);
    if (action === 'revoke') {
      setSecret(''); setNotice(''); issue.reset();
      revoke.mutate(undefined, { onSuccess: () => setNotice('Key revoked. Requests using it are now rejected.') });
    }
  };

  return (
    <main className="sd-page-container merchant-webhooks-page" aria-label="API Keys Management">
      <div className="sd-page-header">
        <div className="sd-page-title-group">
          <h1 className="sd-page-title">API keys</h1>
          <p className="sd-page-subtitle">Authenticate your server when it creates and reads delivery orders. One active key per merchant.</p>
        </div>
      </div>

      {key.isLoading && <div className="mw-center"><Spinner label="Loading API key status" /></div>}
      {key.isError && (
        <div className="sd-flash-error">
          <ErrorState message={friendlyApiError(key.error, 'We could not load your API key.')} />
          <Button type="button" variant="secondary" onClick={() => void key.refetch()}>Retry API key</Button>
        </div>
      )}

      <div className="mw-layout">
        <section className="sd-card mw-card" aria-labelledby="your-key-heading">
          <div className="sd-card-header">
            <h2 id="your-key-heading" className="sd-card-title">Your API key</h2>
            <span className={statusBadge}>{keyStatus}</span>
          </div>

          <dl className="mw-facts">
            <div><dt>Key</dt><dd className="mw-code">{key.data?.prefix ? `${key.data.prefix}...` : '—'}</dd></div>
            <div><dt>Created</dt><dd>{formatDate(key.data?.createdAt)}</dd></div>
            <div><dt>Last rotated</dt><dd>{formatDate(key.data?.rotatedAt)}</dd></div>
            {key.data?.revokedAt && <div><dt>Revoked</dt><dd>{formatDate(key.data.revokedAt)}</dd></div>}
          </dl>

          {notice && <p role="status" className="sd-flash-notice">{notice}</p>}
          {actionError && <ErrorState message={friendlyApiError(actionError, 'We could not update the API key.')} />}
          {secret && (
            <OneTimeSecret title="Copy and store this key now" secret={secret} copyLabel="Copy key" copiedText="Key copied."
              description="For security, SwiftDrop will not show the full key again." hide={() => setSecret('')} />
          )}

          <div className="merchant-webhook-actions">
            {activeKey ? (
              <Button type="button" disabled={busy || key.isLoading} onClick={() => setConfirmation('rotate')}>
                {issue.isPending ? 'Rotating…' : 'Rotate key'}
              </Button>
            ) : (
              <Button type="button" disabled={busy || key.isLoading || key.isError} onClick={() => generate(false)}>
                {issue.isPending ? 'Generating…' : 'Generate API key'}
              </Button>
            )}
            <Button type="button" variant="secondary" disabled={busy || key.isLoading || key.isError || !activeKey}
              onClick={() => setConfirmation('revoke')}>
              {revoke.isPending ? 'Revoking…' : 'Revoke key'}
            </Button>
          </div>
        </section>

        <section className="sd-card mw-card" aria-labelledby="key-safe-heading">
          <h2 id="key-safe-heading" className="sd-card-title">Keep your key safe</h2>
          <div className="sd-accordion">
            {SAFETY.map(item => (
              <div className="sd-accordion-item" key={item.id}>
                <Button type="button" variant="ghost" className="sd-accordion-header" aria-expanded={openSection === item.id}
                  onClick={() => setOpenSection(openSection === item.id ? null : item.id)}>
                  {openSection === item.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span>{item.title}</span>
                </Button>
                {openSection === item.id && <div className="sd-accordion-body">{item.body}</div>}
              </div>
            ))}
          </div>
        </section>
      </div>

      <details className="sd-card mw-card mw-guide mw-guide-details">
        <summary className="mw-guide-summary">
          <span>Integration guide</span>
          <span className="mw-guide-summary-meta">cURL examples, headers &amp; response codes</span>
        </summary>
        <div className="mw-guide-content" aria-labelledby="api-guide-heading">
          <h2 id="api-guide-heading" className="sr-only">Integration guide</h2>
          <dl className="mw-facts">
            <div><dt>Base URL</dt><dd className="mw-code">{API_BASE_URL}</dd></div>
            <div><dt>Authentication</dt><dd><code>X-API-Key: &lt;your key&gt;</code> from your server only</dd></div>
            <div><dt>Content type</dt><dd><code>application/json</code></dd></div>
            <div><dt>Idempotency</dt><dd>Send your own order number as <code>externalOrderRef</code> (max 100 characters). Retrying with the same value never creates a second delivery.</dd></div>
          </dl>

          <CodeBlock label="Create a delivery order — POST /api/v1/merchant/orders" code={CREATE_ORDER_CURL} />
          <div className="mw-guide-grid">
            <CodeBlock label="List recent orders — GET /api/v1/merchant/orders?limit=1..100" code={LIST_ORDERS_CURL} />
            <CodeBlock label="One order — GET /api/v1/merchant/orders/{id}" code={GET_ORDER_CURL} />
          </div>
          <CodeBlock label="Public tracking and status history (no key needed)" code={TRACKING_CURL} />

          <div className="mw-guide-grid">
            <div>
              <h3 className="mw-subheading">Responses</h3>
              <ul className="mw-list">{RESPONSE_CODES.map(([code, text]) => <li key={code}><code>{code}</code> — {text}</li>)}</ul>
            </div>
            <div>
              <h3 className="mw-subheading">Parcel statuses</h3>
              <p className="mw-muted">{PARCEL_STATUSES.join(' → ').replace('→ FAILED', '· FAILED')}</p>
              <p className="mw-muted">Phone numbers use Sri Lankan format (+94XXXXXXXXX or 0XXXXXXXXX). Weight is 0.1–20 kg.
                Use Webhooks for automatic status updates instead of polling.</p>
            </div>
          </div>
        </div>
      </details>

      {confirmation && <ConfirmDialog copy={CONFIRMATION_COPY[confirmation]} dismiss={() => setConfirmation(null)} confirm={confirm} />}
    </main>
  );
}
