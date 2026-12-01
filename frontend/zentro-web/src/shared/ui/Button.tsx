import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
const button = cva('inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50', {variants:{variant:{primary:'bg-primary text-on-primary hover:bg-primary-hover',secondary:'bg-surface text-text border border-border hover:bg-background',danger:'bg-danger text-surface',ghost:'bg-transparent text-inherit !rounded-none !px-0 !py-0'},size:{sm:'px-3 py-1.5',md:'px-4 py-2'}},defaultVariants:{variant:'primary',size:'md'}});
export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button>;
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({variant,size,className,...props}, ref) { return <button ref={ref} className={button({variant,size,className})} {...props} />; });
