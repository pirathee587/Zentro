import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { PlainButton } from './button';
import { cn } from './cn';

export type SegmentedOption<T extends string> = { value: T; label: ReactNode; sub?: ReactNode; disabled?: boolean };

/**
 * Design `.seg` (equal-width segments with an optional `<small>` line) or `.pills` (filter pills).
 * Behaves as a radio group: one value is checked, arrow keys move the selection.
 */
export function Segmented<T extends string>({ options, value, onChange, label, variant = 'seg', columns, className }: {
  options: SegmentedOption<T>[]; value: T; onChange: (value: T) => void; label: string;
  variant?: 'seg' | 'pills'; columns?: number; className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    let next = index;
    for (let tries = 0; tries < options.length; tries++) {
      next = (next + step + options.length) % options.length;
      if (!options[next].disabled) break;
    }
    if (next === index) return;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={cn(variant === 'pills' ? 'sw-pills' : 'sw-seg', className)}
      style={variant === 'seg' ? { gridTemplateColumns: `repeat(${columns ?? options.length},1fr)` } : undefined}>
      {options.map((option, index) => {
        const checked = option.value === value;
        // Keep one segment tabbable: the checked one, or the first enabled one when the value is unavailable.
        const tabbable = checked || (!options.some((entry) => entry.value === value && !entry.disabled) && index === options.findIndex((entry) => !entry.disabled));
        return (
          <PlainButton key={option.value} ref={(node) => { refs.current[index] = node; }} role="radio" aria-checked={checked}
            tabIndex={tabbable ? 0 : -1} disabled={option.disabled} className="sw-seg-btn" onClick={() => onChange(option.value)} onKeyDown={(event) => move(event, index)}>
            {option.label}{option.sub != null && <small>{option.sub}</small>}
          </PlainButton>
        );
      })}
    </div>
  );
}
