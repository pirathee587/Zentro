import type { CSSProperties, ReactNode } from 'react';
import { cn } from './cn';

/** A shimmering placeholder block. Decorative: wrap a loading region in <Loading> for the announcement. */
export function Skeleton({ width, height = 14, radius, className }: {
  width?: CSSProperties['width']; height?: CSSProperties['height']; radius?: CSSProperties['borderRadius']; className?: string;
}) {
  return <span aria-hidden="true" className={cn('sw-skel', className)} style={{ width, height, borderRadius: radius }} />;
}

/** A loading region: announced once to assistive technology, shows skeleton children visually. */
export function Loading({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={className}>
      <span className="sw-sr">{label}</span>
      {children}
    </div>
  );
}
