import React, { useEffect, useRef, useState } from 'react';
import { Button, Input, Select } from '@/shared/ui';
import { friendlyApiError } from '@/shared/api/apiClient';
import { useMerchantWebhookQuery, useMerchantWebhookDeliveriesQuery, useRegisterMerchantWebhookMutation, useDisableMerchantWebhookMutation, useEnableMerchantWebhookMutation, useTestMerchantWebhookMutation, useRetryMerchantWebhookMutation, useRotateMerchantWebhookSecretMutation } from '../hooks/useMerchantQueries';

type EndpointAction = 'rotate' | 'disable';

function EndpointConfirmation({ action, dismiss, confirm }: {
  action: EndpointAction;
  dismiss: () => void;
  confirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const rotate = action === 'rotate';
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} className="merchant-webhook-dialog sd-card" aria-labelledby="webhook-action-title"
      aria-describedby="webhook-action-description" onCancel={dismiss}>
      <h2 id="webhook-action-title" className="sd-card-title">{rotate ? 'Rotate signing secret?' : 'Disable webhook endpoint?'}</h2>
      <p id="webhook-action-description">
        {rotate ? 'Update your receiver with the new secret before verifying new deliveries.'
          : 'SwiftDrop will stop sending new events to this endpoint until you enable it again.'}
      </p>
      <div className="merchant-webhook-actions">
        <Button type="button" variant="secondary" onClick={dismiss}>Cancel</Button>
        <Button type="button" onClick={confirm}>{rotate ? 'Rotate secret' : 'Disable endpoint'}</Button>
      </div>
    </dialog>
  );
}

export function WebhooksPage() {
  const enable = useEnableMerchantWebhookMutation();
  const test = useTestMerchantWebhookMutation();
  const retry = useRetryMerchantWebhookMutation();
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const [confirmation, setConfirmation] = useState<EndpointAction | null>(null);
  const config = useMerchantWebhookQuery();
  const deliveries = useMerchantWebhookDeliveriesQuery(true, page, true, status || undefined);
  const register = useRegisterMerchantWebhookMutation(); const disable = useDisableMerchantWebhookMutation(); const rotate = useRotateMerchantWebhookSecretMutation();
  const [url, setUrl] = useState(''); const [secret, setSecret] = useState('');
  function confirmEndpointAction() {
    if (confirmation === 'rotate') {
      rotate.mutate(undefined, {onSuccess: result => {
        setSecret(result.secret);
        setCopyNotice('');
        rotate.reset();
      }});
    }
    if (confirmation === 'disable') disable.mutate();
    setConfirmation(null);
  }
  const submit = async (event: React.FormEvent) => { event.preventDefault(); try { const result = await register.mutateAsync(url); setSecret(result.secret); setCopyNotice(''); setUrl(''); register.reset(); } catch { /* mutation error rendered below */ } };
  const registered = config.data;
  return <main className="sd-page-container merchant-webhooks-page" aria-label="Merchant Webhooks">
    <div className="sd-page-header"><div className="sd-page-title-group"><h1 className="sd-page-title">Webhooks</h1><p className="sd-page-subtitle">Configure your endpoint and review delivery attempts.</p></div></div>
    <div className="sd-grid-2col" style={{ gap: 24, alignItems: 'start' }}>
      <section className="sd-card"><h2 className="sd-card-title">Configuration</h2>
        {config.isLoading && <p className="sd-cell-mute">Loading webhook configuration…</p>}
        {config.isError && (config.error as { response?: { status?: number } })?.response?.status !== 404 && <div role="alert"><p>{friendlyApiError(config.error, 'Could not load webhook configuration.')}</p><Button type="button" onClick={() => void config.refetch()}>Retry</Button></div>}
        {config.isError && (config.error as { response?: { status?: number } })?.response?.status === 404 && <p className="sd-cell-mute">No endpoint configured.</p>}
        {!config.isLoading && !config.isError && !registered && <p className="sd-cell-mute">No endpoint configured.</p>}
        {registered && <div className="sd-health-list"><div className="sd-health-row"><span className="sd-health-label">Endpoint</span><span className="sd-health-val-code">{registered.url}</span></div><div className="sd-health-row"><span className="sd-health-label">State</span><span className="sd-health-val">{registered.active ? 'Enabled' : 'Disabled'}</span></div><div className="sd-health-row"><span className="sd-health-label">Signing key</span><span className="sd-health-val-code">{registered.secretPrefix}••••</span></div></div>}
        {registered && <p className="sd-cell-mute">
          Verification: {registered.verificationStatus === 'VERIFIED' ? 'Verified'
            : registered.verificationStatus === 'FAILED' ? 'Failed' : 'Unverified'}
          {registered.verificationAttemptedAt && <>{' · '}{new Date(registered.verificationAttemptedAt).toLocaleString()}</>}
          {registered.verificationHttpStatus && <>{' · '}HTTP {registered.verificationHttpStatus}</>}
        </p>}
        <form onSubmit={submit} style={{ marginTop: 20 }}><label className="sd-input-label" htmlFor="webhook-url">Endpoint URL</label><Input id="webhook-url" type="url" required value={url} onChange={e => setUrl(e.target.value)} placeholder="https://example.com/webhooks"/><Button type="submit" disabled={register.isPending} style={{ marginTop: 12 }}>{registered ? 'Replace endpoint' : 'Register endpoint'}</Button></form>
        {(register.isError || disable.isError || enable.isError || rotate.isError || test.isError) && <p role="alert">{friendlyApiError(register.error || disable.error || enable.error || rotate.error || test.error, 'Webhook update failed.')}</p>}
        {secret && <div role="status" className="sd-cell-mute">
          <p>Save this signing secret securely. It is shown only here: <code>{secret}</code></p>
          <Button type="button" onClick={async () => {
            try { await navigator.clipboard.writeText(secret); setCopyNotice('Signing secret copied.'); }
            catch { setCopyNotice('Clipboard unavailable. Select the signing secret to copy it.'); }
          }}>Copy signing secret</Button>
          <Button type="button" onClick={() => { setSecret(''); setCopyNotice(''); }}>Hide signing secret</Button>
          {copyNotice && <p>{copyNotice}</p>}
        </div>}
        {registered?.active && <div className="merchant-webhook-actions"><Button type="button" disabled={test.isPending} onClick={() => test.mutate()}>Send test event</Button><Button type="button" disabled={rotate.isPending} onClick={() => setConfirmation('rotate')}>Rotate secret</Button><Button type="button" disabled={disable.isPending} onClick={() => setConfirmation('disable')}>Disable endpoint</Button></div>}
        {registered && !registered.active && <Button type="button" disabled={enable.isPending} onClick={() => enable.mutate()}>Enable endpoint</Button>}
      </section>
      <section className="sd-card"><h2 className="sd-card-title">Delivery history</h2>
      <label>Delivery status <Select value={status} onChange={event => { setStatus(event.target.value); setPage(0); }}>
        <option value="">All</option><option value="PENDING">Pending</option><option value="RETRY">Retry scheduled</option>
        <option value="SUCCEEDED">Succeeded</option><option value="FAILED">Failed</option>
      </Select></label>{deliveries.isLoading && <p className="sd-cell-mute">Loading delivery attempts…</p>}{deliveries.isError && <div role="alert"><p>{friendlyApiError(deliveries.error, 'Could not load delivery history.')}</p><Button type="button" onClick={() => void deliveries.refetch()}>Retry</Button></div>}{deliveries.isSuccess && deliveries.data.items.length === 0 && <p className="sd-cell-mute">No webhook delivery attempts yet.</p>}{deliveries.data?.items.length ? <div className="sd-table-wrap"><table className="sd-table"><thead><tr><th>Event</th><th>Event ID</th><th>Status</th><th>Attempts</th><th>Last response</th><th>Next attempt</th><th>Created</th><th>Action</th></tr></thead><tbody>{deliveries.data.items.map(item => <tr key={item.id}><td>{item.eventType}</td><td><code>{item.eventId}</code></td><td>{item.status}</td><td>{item.attempts}</td><td>{item.responseStatus ?? item.lastError ?? '—'}</td><td>{item.nextAttemptAt ? new Date(item.nextAttemptAt).toLocaleString() : 'None scheduled'}</td><td>{new Date(item.createdAt).toLocaleString()}</td>
        <td>{registered?.active && item.status === 'FAILED' && <Button type="button" variant="secondary"
          disabled={retry.isPending} onClick={() => retry.mutate(item.id)}>Retry delivery</Button>}</td></tr>)}</tbody></table></div> : null}<div aria-label="Delivery history pages">
        <Button type="button" variant="secondary" disabled={page === 0 || deliveries.isFetching} onClick={() => setPage(page - 1)}>Previous page</Button>
        <span>Page {page + 1}</span>
        <Button type="button" variant="secondary" disabled={!deliveries.data || (page + 1) * deliveries.data.size >= deliveries.data.total || deliveries.isFetching} onClick={() => setPage(page + 1)}>Next page</Button>
        <Button type="button" variant="secondary" onClick={() => void deliveries.refetch()} disabled={deliveries.isFetching}>Refresh history</Button>
      </div>
      {retry.isSuccess && <p role="status">Delivery retry scheduled.</p>}
      {retry.isError && <p role="alert">{friendlyApiError(retry.error, 'This delivery is unavailable for retry.')}</p>}
      </section>
    </div>
    {confirmation && <EndpointConfirmation action={confirmation} dismiss={() => setConfirmation(null)} confirm={confirmEndpointAction} />}
  </main>;
}
