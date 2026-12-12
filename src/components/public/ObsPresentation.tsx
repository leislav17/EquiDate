export const obsFrame = 'mx-auto w-full max-w-[320px] space-y-1.5 px-2 py-2 text-white';
export const obsSurface = 'rounded-lg bg-[#0c2334]/95';
export const obsRow = 'grid min-h-11 items-center gap-1.5 px-2 py-1.5';
export const obsPill = 'rounded bg-white/10 py-0.5 text-center text-sm font-black text-[#f9bad3]';
export const obsCategoryColor = 'uppercase bg-[#a61e4d] text-xs font-extrabold';

export function ObsHeader({ title, total, detail, dark = false }: { title: string; total?: number; detail?: string; dark?: boolean }) {
  return <header className={`${dark ? obsSurface : 'rounded-lg bg-[#123e59]/95'} px-3 py-2`}>
    <div className="flex items-center justify-between gap-2">
      <h1 className="min-w-0 break-words text-xl leading-none font-extrabold tracking-tight">{title}</h1>
      {total != null && <span className={`${obsPill} shrink-0 px-2 tabular-nums`}
        aria-label={`Total de participantes: ${total}`}>{total}</span>}
    </div>
    {detail && <p className="mt-1.5 break-words text-xs font-bold leading-tight text-[#f9bad3]">{detail}</p>}
  </header>;
}

export function ObsPairNames({ rider, horse, roomy = false }: { rider: string; horse: string; roomy?: boolean }) {
  return <div className="min-w-0 leading-tight">
    <p className={`uppercase line-clamp-2 break-words font-extrabold ${roomy ? 'text-sm/4' : 'text-xs'}`} title={rider}>{rider}</p>
    <p className={`uppercase truncate text-[#d6e3eb] ${roomy ? 'text-xs/3.5' : 'text-[11px]'}`} title={horse}>{horse}</p>
  </div>;
}
