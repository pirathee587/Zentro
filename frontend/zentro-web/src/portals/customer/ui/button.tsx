import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cva, type VariantProps } from 'class-variance-authority';
import { Button as BaseButton } from '@/shared/ui';
import { cn } from './cn';

/** Design `.btn` + `.btn-dark|accent|outline|ghost` + `.btn-sm|block`. */
const buttonVariants = cva('sw-btn', {
  variants: {
    variant: { dark: 'sw-btn-dark', accent: 'sw-btn-accent', outline: 'sw-btn-outline', ghost: 'sw-btn-ghost' },
    size: { md: '', sm: 'sw-btn-sm', block: 'sw-btn-block' },
    iconOnly: { true: 'sw-btn-icon', false: '' },
  },
  defaultVariants: { variant: 'outline', size: 'md', iconOnly: false },
});
type Variants = VariantProps<typeof buttonVariants>;

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & Variants;

/** Wraps the shared Button (portal lint rule); its own variant classes are disabled and replaced by design styles. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, iconOnly, className, type = 'button', ...props }, ref,
) {
  return <BaseButton ref={ref} type={type} variant={null} size={null} className={cn(buttonVariants({ variant, size, iconOnly }), className)} {...props} />;
});

/** A router link styled as a button: never nest a <button> inside an <a>. */
export function ButtonLink({ variant, size, iconOnly, className, ...props }: LinkProps & Variants) {
  return <Link className={cn(buttonVariants({ variant, size, iconOnly }), className)} {...props} />;
}

/** An external link (e.g. `tel:`) styled as a button. */
export function ButtonAnchor({ variant, size, iconOnly, className, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & Variants) {
  return <a className={cn(buttonVariants({ variant, size, iconOnly }), className)} {...props} />;
}

/** Bare shared button for design-specific controls (icon buttons, tabs, menu items) that carry their own sw-* class. */
export const PlainButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function PlainButton(
  { type = 'button', ...props }, ref,
) {
  return <BaseButton ref={ref} type={type} variant={null} size={null} {...props} />;
});
