import type { ButtonHTMLAttributes, ReactNode } from 'react'

/** Shared paper-booth chrome. Every screen pulls its buttons and labels from
 *  here so the four views cannot drift apart visually. */

type PillVariant = 'primary' | 'ghost' | 'danger'

interface PillButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PillVariant
  children: ReactNode
}

const PILL_STYLES: Record<PillVariant, string> = {
  primary:
    'bg-seal text-paper hover:bg-chestnut active:translate-y-px disabled:bg-track disabled:text-parchment',
  ghost:
    'border border-ring text-umber hover:border-umber hover:text-ink active:translate-y-px bg-transparent',
  danger: 'border border-expedition text-expedition hover:bg-expedition hover:text-paper',
}

export function PillButton({ variant = 'primary', className = '', children, ...rest }: PillButtonProps) {
  return (
    <button
      {...rest}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 py-3 font-body text-sm font-semibold tracking-wide transition-colors ${PILL_STYLES[variant]} ${className}`}
    >
      {children}
    </button>
  )
}

export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <p className={`font-body text-[11px] font-bold uppercase tracking-[0.22em] text-ring ${className}`}>
      {children}
    </p>
  )
}

export function PaperPanel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-sm border border-umber/30 bg-parchment shadow-paper ${className}`}
    >
      {children}
    </div>
  )
}

export function Display({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <h1 className={`font-display font-semibold tracking-tight text-ink ${className}`}>{children}</h1>
  )
}
