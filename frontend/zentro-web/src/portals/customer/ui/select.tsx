import type { SelectHTMLAttributes } from 'react';
import { Select as BaseSelect } from '@/shared/ui';
import { cn } from './cn';

/** Design `select.input`. Wraps the shared Select. */
export function Select({ className, invalid, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return <BaseSelect className={cn('sw-input', invalid && 'bad', className)} aria-invalid={invalid || undefined} {...props} />;
}
