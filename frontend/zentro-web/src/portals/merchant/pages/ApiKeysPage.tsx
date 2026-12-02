import { useState } from 'react';
import { friendlyApiError } from '@/shared/api/apiClient';
import { Button, ErrorState, Spinner } from '@/shared/ui';
import {
  useMerchantApiKeyQuery,
  useIssueMerchantApiKeyMutation,
  useRevokeMerchantApiKeyMutation,
} from '../hooks/useMerchantQueries';
import { ConfirmDialog, OneTimeSecret, type ConfirmCopy } from '../components/IntegrationUi';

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

function formatDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** The server stamps rotatedAt together with createdAt when a key is issued, so equal values mean "never rotated". */
function formatRotation(createdAt?: string | null, rotatedAt?: string | null) {
  if (!rotatedAt) return '—';
  const created = createdAt ? new Date(createdAt).getTime() : Number.NaN;
  const rotated = new Date(rotatedAt).getTime();
  if (!Number.isNaN(created) && !Number.isNaN(rotated) && rotated <= created) return 'Not rotated yet';
  return formatDate(rotatedAt);
}

export function ApiKeysPage() {
  const key = useMerchantApiKeyQuery();
  const issue = useIssueMerchantApiKeyMutation();
  const revoke = useRevokeMerchantApiKeyMutation();
  const [secret, setSecret] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState<KeyAction | null>(null);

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

      <div className="mw-single">
        <section className="sd-card mw-card" aria-labelledby="your-key-heading">
          <div className="sd-card-header">
            <h2 id="your-key-heading" className="sd-card-title">Your API key</h2>
            <span className={statusBadge}>{keyStatus}</span>
          </div>

          <dl className="mw-facts">
            <div><dt>Key</dt><dd className="mw-code">{key.data?.prefix ? `${key.data.prefix}...` : '—'}</dd></div>
            <div><dt>Created</dt><dd>{formatDate(key.data?.createdAt)}</dd></div>
            <div><dt>Last rotated</dt><dd>{formatRotation(key.data?.createdAt, key.data?.rotatedAt)}</dd></div>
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

      </div>

      {confirmation && <ConfirmDialog copy={CONFIRMATION_COPY[confirmation]} dismiss={() => setConfirmation(null)} confirm={confirm} />}
    </main>
  );
}
