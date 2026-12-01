import {
  useCallback, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref,
} from 'react';
import { Link, useLocation, type LinkProps } from 'react-router-dom';
import { PlainButton } from './button';
import { cn } from './cn';

export type DropdownTriggerProps = {
  ref: Ref<HTMLButtonElement>;
  'aria-haspopup': 'menu' | 'dialog';
  'aria-expanded': boolean;
  'aria-controls': string;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
};

const ITEM = '[role="menuitem"]:not([disabled])';

/**
 * Design `.wrap` + `.pop`: a trigger and an anchored panel.
 * `kind="menu"` is an ARIA menu (arrow keys, Home/End, items close it); `kind="dialog"` is a non-modal panel
 * (e.g. the notification inbox). Both close on Esc (focus returns to the trigger), outside press and navigation.
 */
export function Dropdown({ kind, label, panelClassName, renderTrigger, children }: {
  kind: 'menu' | 'dialog'; label: string; panelClassName?: string;
  renderTrigger: (props: DropdownTriggerProps) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  /** Which menu item receives focus when a menu opens: the first (click, Enter, Space, ArrowDown) or the last (ArrowUp). */
  const [focusOnOpen, setFocusOnOpen] = useState<'first' | 'last'>('first');
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { pathname, search } = useLocation();
  const close = useCallback(() => setOpen(false), []);

  const items = () => [...(panel.current?.querySelectorAll<HTMLElement>(ITEM) ?? [])];
  const focusItem = (index: number) => { const list = items(); list[(index + list.length) % list.length]?.focus(); };

  useEffect(() => { setOpen(false); }, [pathname, search]);
  // WAI-ARIA menu button: opening a menu by any means moves focus into it.
  useEffect(() => {
    if (open && kind === 'menu') focusItem(focusOnOpen === 'last' ? -1 : 0);
    // focusItem reads the panel ref only; it is stable for this purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, focusOnOpen]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); return; }
    if (kind !== 'menu') return;
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') { event.preventDefault(); focusItem(index + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); focusItem(index - 1); }
    else if (event.key === 'Home') { event.preventDefault(); focusItem(0); }
    else if (event.key === 'End') { event.preventDefault(); focusItem(-1); }
    else if (event.key === 'Tab') setOpen(false);
  };
  const onPanelClick = (event: MouseEvent<HTMLDivElement>) => {
    if (kind === 'menu' && (event.target as HTMLElement).closest(ITEM)) setOpen(false);
  };

  const triggerProps: DropdownTriggerProps = {
    ref: trigger,
    'aria-haspopup': kind,
    'aria-expanded': open,
    'aria-controls': id,
    // Enter and Space activate the button natively (click), which opens the menu on its first item.
    onClick: () => { setFocusOnOpen('first'); setOpen((value) => !value); },
    onKeyDown: (event) => {
      if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); }
      if (kind === 'menu' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        const target = event.key === 'ArrowUp' ? 'last' : 'first';
        if (open) focusItem(target === 'last' ? -1 : 0);
        else { setFocusOnOpen(target); setOpen(true); }
      }
    },
  };

  return (
    <div className="sw-wrap" ref={wrap}>
      {renderTrigger(triggerProps)}
      {/* The panel exists only while open (nothing hidden is left in the DOM or the accessibility tree); the
          design's open transition plays via @starting-style. */}
      {open && (
        <div ref={panel} id={id} role={kind} aria-label={label} className={cn('sw-pop open', panelClassName)}
          onKeyDown={onPanelKeyDown} onClick={onPanelClick}>
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}

/** Design `.mi` as a router link inside a menu. */
export function MenuLink({ className, ...props }: LinkProps) {
  return <Link role="menuitem" tabIndex={-1} className={cn('sw-mi', className)} {...props} />;
}

/** Design `.mi` as an action inside a menu (`danger` for Sign out). */
export function MenuButton({ className, danger, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return <PlainButton role="menuitem" tabIndex={-1} className={cn('sw-mi', danger && 'danger', className)} {...props} />;
}

/** Design `.msep`. */
export function MenuSeparator() {
  return <div role="separator" className="sw-msep" />;
}
