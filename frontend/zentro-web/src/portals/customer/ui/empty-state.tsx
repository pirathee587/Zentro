import type { ReactNode } from 'react';
import { CircleAlert, RefreshCw } from 'lucide-react';
import { Button } from './button';
import { cn, iconProps } from './cn';

/** Design `.empty`: round icon, bold title, muted description and optional actions. */
export function EmptyState({ icon, title, description, actions, tone, className }: {
  icon: ReactNode; title?: ReactNode; description?: ReactNode; actions?: ReactNode; tone?: 'err' | 'hot' | 'ok'; className?: string;
}) {
  return (
    <div className={cn('sw-empty', className)}>
      <div className={cn('sw-n-ic', tone)} aria-hidden="true">{icon}</div>
      {title != null && <b>{title}</b>}
      {description != null && <p>{description}</p>}
      {actions != null && <div className="sw-actions">{actions}</div>}
    </div>
  );
}

/** The standard request-failed state: never shows stale or placeholder numbers, always offers Retry. */
export function ErrorState({ title = 'Something went wrong', description = 'We could not load this. Check your connection and try again.', onRetry, retrying = false, className }: {
  title?: ReactNode; description?: ReactNode; onRetry: () => void; retrying?: boolean; className?: string;
}) {
  return (
    <div role="alert" className={className}>
      <EmptyState tone="err" icon={<CircleAlert {...iconProps} />} title={title} description={description}
        actions={<Button size="sm" onClick={onRetry} disabled={retrying}><RefreshCw {...iconProps} />{retrying ? 'Retrying…' : 'Retry'}</Button>} />
    </div>
  );
}
