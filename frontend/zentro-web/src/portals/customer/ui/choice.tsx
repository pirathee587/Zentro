import type { ReactNode } from 'react';
import { Input as BaseInput } from '@/shared/ui';
import { cn } from './cn';

/**
 * Design `.chipset`: pill-shaped choices. Real radio/checkbox inputs (visually hidden, still focusable) keep
 * native keyboard behaviour: arrows move between radios, Space toggles a checkbox.
 */
export function ChoiceChips({ type, name, options, value, onChange, labelledBy, className }: {
  type: 'radio' | 'checkbox'; name: string; options: readonly string[]; value: string | string[];
  onChange: (value: string | string[]) => void; labelledBy: string; className?: string;
}) {
  const selected = Array.isArray(value) ? value : [value];
  const toggle = (option: string, checked: boolean) => {
    if (type === 'radio') onChange(option);
    else onChange(checked ? [...selected, option] : selected.filter((entry) => entry !== option));
  };
  return (
    <div className={cn('sw-chipset', className)} role={type === 'radio' ? 'radiogroup' : 'group'} aria-labelledby={labelledBy}>
      {options.map((option) => (
        <label key={option}>
          <BaseInput type={type} name={name} value={option} className="sw-choice-input" checked={selected.includes(option)}
            onChange={(event) => toggle(option, event.target.checked)} />
          {option}
        </label>
      ))}
    </div>
  );
}

/** Design `.pay`: two radio cards with an icon, a title and a description. */
export function ChoiceCards<T extends string>({ name, options, value, onChange, labelledBy }: {
  name: string; options: readonly { value: T; description: string; icon: ReactNode; hot?: boolean }[];
  value: T; onChange: (value: T) => void; labelledBy: string;
}) {
  return (
    <div className="sw-pay" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((option) => (
        <label key={option.value}>
          <BaseInput type="radio" name={name} value={option.value} className="sw-choice-input" checked={option.value === value}
            onChange={() => onChange(option.value)} aria-describedby={`${name}-${option.value.replace(/\W+/g, '-')}`} />
          <span className={cn('sw-n-ic', option.hot && 'hot')} aria-hidden="true">{option.icon}</span>
          <div><b>{option.value}</b><span className="d" id={`${name}-${option.value.replace(/\W+/g, '-')}`}>{option.description}</span></div>
        </label>
      ))}
    </div>
  );
}
