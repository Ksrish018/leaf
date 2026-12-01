import tile from '../../../../build/icons/128x128.png'
import { MARK, MARK_FIT } from '../../../shared/logo'

/** The Leaf mark. */
export function Logo({ size = 28, className = 'text-accent' }: { size?: number; className?: string }) {
  return (
    <svg data-testid="logo" role="img" aria-label="Leaf" width={size} height={size} viewBox="0 0 100 100" className={`shrink-0 ${className}`}>
      <path fill="currentColor" fillRule="evenodd" transform={MARK_FIT} d={MARK} />
    </svg>
  )
}

/** The mark with the name next to it: the peepal leaf, then "Leaf" in the display face. Sized by its height. */
export function Wordmark({ height = 32 }: { height?: number }) {
  return (
    <svg data-testid="wordmark" role="img" aria-label="Leaf" height={height} width={height * 2.6} viewBox="0 0 260 100" className="shrink-0">
      <path fill="var(--accent)" fillRule="evenodd" transform={MARK_FIT} d={MARK} />
      <text x="104" y="74" fill="currentColor" style={{ font: '400 72px var(--font-display, Georgia, serif)' }}>Leaf</text>
    </svg>
  )
}

/** The app tile used by the call prompt and its onboarding illustration. */
export function AppIcon({ className }: { className: string }) {
  return <picture className={className}>
    <source media="(prefers-color-scheme: dark)" srcSet="./prompt-icon-dark.png" />
    <img src={tile} alt="" className="size-full" />
  </picture>
}
