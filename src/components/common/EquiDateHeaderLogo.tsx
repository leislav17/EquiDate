export function EquiDateHeaderLogo({ compact = false }: { compact?: boolean }) {
  return <>
        <svg viewBox="630 761 4075 3618" className={compact ? 'w-8 sm:w-14 h-12 shrink-0' : 'w-11 sm:w-14 h-12 shrink-0'} aria-hidden="true">
          <image href="/equidate-symbol.png" width="5225" height="5225" />
        </svg>
        <span className="w-[2px] h-8 shrink-0 rounded-full bg-[#A61E4D]" aria-hidden="true" />
        <svg viewBox="153 1806 4787 1596" className={compact ? 'w-20 sm:w-44 h-12 shrink-0' : 'w-28 sm:w-44 h-12 shrink-0'} aria-hidden="true">
          <image href="/equidate-wordmark.png" width="5225" height="5225" />
        </svg>
  </>;
}
