import type { TextareaHTMLAttributes } from 'react';
import { Textarea as BaseTextarea } from '@/shared/ui';
import { cn } from './cn';

/** Design `textarea.input` (min-height 120px, vertical resize). Wraps the shared Textarea. */
export function Textarea({ className, invalid, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return <BaseTextarea className={cn('sw-input', invalid && 'bad', className)} aria-invalid={invalid || undefined} {...props} />;
}
