import { useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui';

const SUPPORTS_MODAL = typeof HTMLDialogElement !== 'undefined'
  && typeof HTMLDialogElement.prototype.showModal === 'function';

export type ConfirmCopy = { title: string; body: string; confirm: string };

/** Modal confirmation for destructive merchant integration actions. Escape or Cancel dismisses it. */
export function ConfirmDialog({ copy, dismiss, confirm }: { copy: ConfirmCopy; dismiss: () => void; confirm: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (SUPPORTS_MODAL) element?.showModal();
    return () => { if (SUPPORTS_MODAL) element?.close(); };
  }, []);
  return (
    <dialog ref={dialog} open={SUPPORTS_MODAL ? undefined : true}
      className="merchant-webhook-dialog sd-card" aria-labelledby="merchant-confirm-title"
      aria-describedby="merchant-confirm-description" onCancel={dismiss}>
      <h2 id="merchant-confirm-title" className="sd-card-title">{copy.title}</h2>
      <p id="merchant-confirm-description" className="mw-muted">{copy.body}</p>
      <div className="merchant-webhook-actions">
        <Button type="button" variant="secondary" onClick={dismiss}>Cancel</Button>
        <Button type="button" onClick={confirm}>{copy.confirm}</Button>
      </div>
    </dialog>
  );
}

export function CopyButton({ value, label, copiedText = 'Copied.' }: { value: string; label: string; copiedText?: string }) {
  const [notice, setNotice] = useState('');
  return (
    <span className="mw-copy">
      <Button type="button" variant="secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(value); setNotice(copiedText); }
        catch { setNotice('Clipboard unavailable. Select the text to copy it.'); }
      }}>{label}</Button>
      {notice && <span role="status" className="mw-muted">{notice}</span>}
    </span>
  );
}

/** One-time secret display. The value lives only in component state and is never persisted. */
export function OneTimeSecret({ title, description, secret, copyLabel, copiedText, hide }: {
  title: string; description: string; secret: string; copyLabel: string; copiedText?: string; hide: () => void;
}) {
  const heading = useRef<HTMLElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="sd-secret-panel-box mw-secret" role="region" aria-label={title}>
      <strong ref={heading} tabIndex={-1}>{title}</strong>
      <p className="mw-muted">{description}</p>
      <code className="sd-secret-code-pill">{secret}</code>
      <div className="merchant-webhook-actions">
        <CopyButton value={secret} label={copyLabel} copiedText={copiedText} />
        <Button type="button" variant="secondary" onClick={hide}>I have saved it</Button>
      </div>
    </div>
  );
}

export function CodeBlock({ label, code }: { label: string; code: string }) {
  return (
    <figure className="mw-code-figure">
      <figcaption className="mw-code-caption">
        <span>{label}</span>
        <CopyButton value={code} label="Copy" />
      </figcaption>
      <pre className="sd-code-box mw-pre">{code}</pre>
    </figure>
  );
}
