import type { InputHTMLAttributes } from 'react';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={['w-full rounded-2xl border bg-surface px-3 py-2 text-text', className]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  );
}
