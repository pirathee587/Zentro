import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

/** Design `.card`. Rendered as <article> by default, like the design. */
export function Card({ as: Tag = 'article', className, ...props }: HTMLAttributes<HTMLElement> & { as?: 'article' | 'section' | 'div' | 'aside' }) {
  return <Tag className={cn('sw-card', className)} {...props} />;
}

/** Design `.card-h` with `.card-t` title, `.card-d` description and right-hand actions. */
export function CardHeader({ title, description, actions, className, titleId }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string; titleId?: string;
}) {
  return (
    <div className={cn('sw-card-h', className)}>
      <div>
        <h2 className="sw-card-t" id={titleId}>{title}</h2>
        {description != null && <p className="sw-card-d">{description}</p>}
      </div>
      {actions != null && <div className="sw-actions">{actions}</div>}
    </div>
  );
}

/** Design `.card-b`. */
export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('sw-card-b', className)} {...props} />;
}

/** Design `.foot` (card footer bar). */
export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('sw-foot', className)} {...props} />;
}
