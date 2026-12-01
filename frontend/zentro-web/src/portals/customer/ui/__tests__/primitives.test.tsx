import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Badge, Button, ButtonLink, EmptyState, ErrorState, Field, Input, ProgressSteps, Segmented, WizardSteps } from '..';
import { notificationKind, notificationTime } from '../../services/notificationView';
import { initials } from '../../layout/accountActions';

describe('Button', () => {
  it('replaces the shared button styling with the design variant classes', () => {
    render(<Button variant="accent" size="sm">Send</Button>);
    const button = screen.getByRole('button', { name: 'Send' });
    expect(button).toHaveClass('sw-btn', 'sw-btn-accent', 'sw-btn-sm');
    expect(button).not.toHaveClass('bg-primary');
    expect(button).toHaveAttribute('type', 'button');
  });

  it('renders links as anchors, never a button inside a link', () => {
    render(<MemoryRouter><ButtonLink to="/customer/send" variant="dark">Send a parcel</ButtonLink></MemoryRouter>);
    const link = screen.getByRole('link', { name: 'Send a parcel' });
    expect(link).toHaveClass('sw-btn', 'sw-btn-dark');
    expect(link.querySelector('button')).toBeNull();
  });
});

describe('Badge', () => {
  it('maps tones and the live pulse dot', () => {
    render(<Badge tone="accent" pulse>Out for delivery</Badge>);
    const badge = screen.getByText('Out for delivery');
    expect(badge).toHaveClass('sw-badge', 'sw-b-accent');
    expect(badge.querySelector('.sw-pulse')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('Field and Input', () => {
  it('links the label and error to the control', () => {
    render(<Field id="name" label="Contact name" error="Enter a contact name."><Input id="name" invalid aria-describedby="name-error" /></Field>);
    const input = screen.getByLabelText('Contact name');
    expect(input).toHaveClass('sw-input', 'bad');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a contact name.');
  });
});

describe('Segmented', () => {
  function Harness() {
    const [value, setValue] = useState<'SMALL' | 'MEDIUM' | 'LARGE'>('MEDIUM');
    return <Segmented label="Parcel size" value={value} onChange={setValue}
      options={[{ value: 'SMALL', label: 'Small', sub: '≤ 1 kg' }, { value: 'MEDIUM', label: 'Medium', sub: '1–5 kg' }, { value: 'LARGE', label: 'Large', sub: '5–20 kg' }]} />;
  }
  it('is a radio group with arrow-key selection', async () => {
    render(<Harness />);
    const group = screen.getByRole('radiogroup', { name: 'Parcel size' });
    expect(within(group).getByRole('radio', { name: /Medium/ })).toHaveAttribute('aria-checked', 'true');
    within(group).getByRole('radio', { name: /Medium/ }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(within(group).getByRole('radio', { name: /Large/ })).toHaveAttribute('aria-checked', 'true');
    expect(within(group).getByRole('radio', { name: /Large/ })).toHaveFocus();
    await userEvent.click(within(group).getByRole('radio', { name: /Small/ }));
    expect(within(group).getByRole('radio', { name: /Small/ })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('Steppers', () => {
  const steps = ['Created', 'Picked up', 'In transit', 'Out for delivery', 'Delivered'].map((label) => ({ label }));

  it('marks done, current and upcoming delivery steps', () => {
    render(<ProgressSteps steps={steps} current={3} />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.className.replace('sw-step ', ''))).toEqual(['done', 'done', 'done', 'cur', 'todo']);
    expect(items[3]).toHaveAttribute('aria-current', 'step');
    expect(items[4]).toHaveTextContent('Expected');
  });

  it('marks every step done once delivered', () => {
    render(<ProgressSteps steps={steps} current={4} />);
    expect(screen.getAllByRole('listitem').every((item) => item.classList.contains('done'))).toBe(true);
  });

  it('wizard chips always switch steps and show ✓ / ! states', async () => {
    const onSelect = vi.fn();
    render(<WizardSteps current={2} onSelect={onSelect}
      steps={[{ label: 'Addresses', state: 'ok' }, { label: 'Parcel details', state: 'warn' }, { label: 'Review & confirm', state: 'todo' }]} />);
    const [one, two, three] = screen.getAllByRole('button');
    expect(one).toHaveTextContent('✓Addresses');
    expect(one).toHaveAccessibleName('Step 1: Addresses (complete)');
    expect(two).toHaveTextContent('!Parcel details');
    expect(two).toHaveClass('warn');
    expect(three).toHaveAttribute('aria-current', 'step');
    await userEvent.click(two);
    expect(onSelect).toHaveBeenCalledWith(1);
  });
});

describe('Empty and error states', () => {
  it('renders the design empty state', () => {
    render(<EmptyState icon={<span />} title="No parcels match your filters." />);
    expect(screen.getByText('No parcels match your filters.')).toBeInTheDocument();
  });

  it('always offers Retry on errors', async () => {
    const retry = vi.fn();
    render(<ErrorState onRetry={retry} />);
    await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalled();
  });
});

describe('notification and account helpers', () => {
  it('maps S5 inbox types to the design icon families', () => {
    expect(notificationKind({ type: 'CUSTOMER_PARCEL_OUT_FOR_DELIVERY', target: '' })).toBe('transit');
    expect(notificationKind({ type: 'CUSTOMER_PARCEL_DELIVERED', target: '' })).toBe('delivered');
    expect(notificationKind({ type: 'CUSTOMER_PARCEL_FAILED', target: '' })).toBe('failed');
    expect(notificationKind({ type: 'CUSTOMER_PARCEL_CREATED', target: '' })).toBe('booked');
    expect(notificationKind({ type: 'CUSTOMER_PARCEL_PICKED_UP', target: '' })).toBe('parcel');
    expect(notificationKind({ type: 'OTHER', target: '/customer/support/report' })).toBe('support');
  });

  it('formats inbox times like the design', () => {
    const now = new Date(2026, 10, 30, 15, 0);
    expect(notificationTime(new Date(2026, 10, 30, 13, 19).toISOString(), now)).toBe('13:19');
    expect(notificationTime(new Date(2026, 10, 29, 9, 0).toISOString(), now)).toBe('Yesterday');
    expect(notificationTime(new Date(2026, 10, 27, 9, 0).toISOString(), now)).toBe('27 Nov');
  });

  it('builds avatar initials', () => {
    expect(initials('Piratheepan Jeyakumaran')).toBe('PJ');
    expect(initials('', 'sam@example.test')).toBe('S');
    expect(initials()).toBe('U');
  });
});
