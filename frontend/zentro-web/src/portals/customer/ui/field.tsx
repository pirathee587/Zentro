import type { ReactNode } from 'react';
import { cn } from './cn';

/**
 * Design `.field`: `.label` (+ optional `<small>`), the control, then `.hint` or the `.err-t` message.
 * The control should reference `${id}-error` / `${id}-hint` via aria-describedby.
 */
export function Field({ id, label, optional, hint, error, className, children }: {
  id: string; label: ReactNode; optional?: ReactNode; hint?: ReactNode; error?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <div className={cn('sw-field', className)}>
      <label className="sw-label" htmlFor={id}>{label}{optional != null && <> <small>{optional}</small></>}</label>
      {children}
      {error ? <div className="sw-err-t" id={`${id}-error`} role="alert">{error}</div>
        : hint != null && <div className="sw-hint" id={`${id}-hint`}>{hint}</div>}
    </div>
  );
}
