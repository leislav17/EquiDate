import type { ReactNode } from 'react';

export function LiveTrackStatus({ title, children, trailing }: {
  title: 'En pista' | 'Acondicionamiento de pista' | 'Prueba detenida' | 'Prueba terminada';
  children?: ReactNode;
  trailing?: ReactNode;
}) {
  return <section aria-label={title} className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[#ead5dc] border-l-4 border-l-[#A61E4D] bg-[#fcf3f5] px-4 py-4 shadow-[0_7px_18px_rgba(19,47,64,0.19)] [overflow-wrap:anywhere] sm:px-5">
    <div className="min-w-0" aria-live="polite" aria-atomic="true">
      <h2 className={children
        ? 'inline-flex items-center gap-2 rounded-full bg-[#f2dce4] px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-[#8d1941]'
        : 'font-display text-lg font-extrabold text-[#123E59]'}>
        {children && <span className="size-2 shrink-0 rounded-full bg-[#A61E4D]" aria-hidden="true" />}{title}
      </h2>
      {children}
    </div>
    {trailing}
  </section>;
}
