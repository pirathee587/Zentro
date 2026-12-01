import { Check, Package, Truck } from 'lucide-react';
import { PlainButton } from './button';
import { cn, iconProps } from './cn';

export type ProgressStep = { label: string; time?: string };

/**
 * Design `.steps`: the 5-step delivery progress bar (Created → Delivered).
 * `current` is the index of the current step; when it is the last step every node is done.
 */
export function ProgressSteps({ steps, current, label = 'Delivery progress' }: {
  steps: ProgressStep[]; current: number; label?: string;
}) {
  const last = steps.length - 1;
  const width = last > 0 ? (current / last) * 80 : 0;
  return (
    <div className="sw-steps" role="list" aria-label={label}>
      <div className="sw-track" aria-hidden="true"><i style={{ width: `${width}%` }} /></div>
      {steps.map((step, index) => {
        const state = index < current || current === last ? 'done' : index === current ? 'cur' : 'todo';
        return (
          <div role="listitem" key={step.label} className={cn('sw-step', state)} aria-current={state === 'cur' ? 'step' : undefined}>
            <div className="sw-node" aria-hidden="true">
              {state === 'done' ? <Check {...iconProps} /> : state === 'cur' ? (index === 3 ? <Truck {...iconProps} /> : <Package {...iconProps} />) : null}
            </div>
            <span>{step.label}</span>
            <em>{step.time || (index === last ? 'Expected' : '—')}</em>
          </div>
        );
      })}
    </div>
  );
}

export type WizardStepState = 'todo' | 'ok' | 'warn';
export type WizardStep = { label: string; state: WizardStepState };

/**
 * Design `.wsteps`: wizard step chips. Every chip switches steps; done steps show ✓, steps with missing
 * fields show a red "!", the current step is highlighted and marked aria-current="step".
 */
export function WizardSteps({ steps, current, onSelect, disabled = false, label = 'Booking steps' }: {
  steps: WizardStep[]; current: number; onSelect: (index: number) => void; disabled?: boolean; label?: string;
}) {
  return (
    <div className="sw-wsteps" role="group" aria-label={label}>
      {steps.map((step, index) => {
        const isCurrent = index === current;
        const cls = isCurrent ? 'on' : step.state === 'ok' ? 'ok' : step.state === 'warn' ? 'warn' : '';
        const mark = !isCurrent && step.state === 'ok' ? '✓' : !isCurrent && step.state === 'warn' ? '!' : String(index + 1);
        const status = step.state === 'ok' ? ' (complete)' : step.state === 'warn' ? ' (missing details)' : '';
        return (
          <PlainButton key={step.label} className={cn('sw-wstep', cls)} disabled={disabled} aria-current={isCurrent ? 'step' : undefined}
            aria-label={`Step ${index + 1}: ${step.label}${isCurrent ? '' : status}`} onClick={() => onSelect(index)}>
            <i aria-hidden="true">{mark}</i>{step.label}
          </PlainButton>
        );
      })}
    </div>
  );
}
