import type { InputHTMLAttributes, ReactNode } from 'react';
import { Input as BaseInput } from '@/shared/ui';
import { cn } from './cn';

export type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean };

/** Design `.input` (44px, 12px radius, accent focus ring). Wraps the shared Input. */
export function Input({ className, invalid, ...props }: InputProps) {
  return <BaseInput className={cn('sw-input', invalid && 'bad', className)} aria-invalid={invalid || undefined} {...props} />;
}

/** Design `.search`: a pill input with a leading icon. */
export function SearchInput({ icon, className, ...props }: InputProps & { icon: ReactNode }) {
  return (
    <div className={cn('sw-search', className)}>
      {icon}
      <Input {...props} />
    </div>
  );
}
