import { cn } from '../lib/cn';

/** The mark: a lime bookmark with a face, the friend who remembers how you work. Same paths as scripts/assets/brand.ts. */
export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className={cn('shrink-0', className)}>
      <path className="fill-accent" d="M7 2h10a3 3 0 0 1 3 3v15.6c0 1.1-1.2 1.7-2.1 1.1L12 17.6l-5.9 4.1C5.2 22.3 4 21.7 4 20.6V5a3 3 0 0 1 3-3z" />
      <path className="fill-ink" d="M7.6 8.2a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0zM13.6 8.2a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0zM8.348 12.246A4.764 4.764 0 0 0 15.652 12.246A.85.85 0 0 0 14.349 11.154A3.064 3.064 0 0 1 9.651 11.154A.85.85 0 0 0 8.348 12.246z" />
    </svg>
  );
}

export const Wordmark = ({ className }: { className?: string }) => (
  <span className={cn('inline-flex items-center gap-2.5 text-xl font-semibold tracking-[-0.025em] text-ink', className)}>
    <LogoMark />
    Memigo
  </span>
);
