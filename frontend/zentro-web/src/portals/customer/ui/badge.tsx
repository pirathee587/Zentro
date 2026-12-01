import type { HTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './cn';

/** Design `.badge` + `.b-accent|ok|info|warn|err|muted`. */
const badgeVariants = cva('sw-badge', {
  variants: {
    tone: { accent: 'sw-b-accent', ok: 'sw-b-ok', info: 'sw-b-info', warn: 'sw-b-warn', err: 'sw-b-err', muted: 'sw-b-muted' },
  },
  defaultVariants: { tone: 'muted' },
});

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants> & {
  /** Animated `.pulse` dot, used for "live" states such as Out for delivery. */
  pulse?: boolean;
};

export function Badge({ tone, pulse = false, className, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      {pulse && <span className="sw-pulse" aria-hidden="true" />}
      {children}
    </span>
  );
}
