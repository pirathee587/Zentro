import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins class names; Tailwind utilities are de-duplicated, design (sw-*) classes are kept as written. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Lucide props matching the design sprite's `svg.i` (16px, stroke 2, decorative). */
export const iconProps = { size: 16, strokeWidth: 2, 'aria-hidden': true, className: 'sw-ic' } as const;
