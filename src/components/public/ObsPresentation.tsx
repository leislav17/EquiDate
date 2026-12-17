import { useLayoutEffect, useRef } from 'react';

export const obsFrameWidth = 'w-full max-w-[480px]';
export const obsFrame = `mx-auto ${obsFrameWidth} space-y-1.5 px-2 py-2 text-white`;
export const obsSurface = 'rounded-lg bg-[#0c2334]/95';
export const obsRow = 'grid min-h-11 items-center gap-1.5 px-2 py-1.5';
export const obsPill = 'rounded bg-white/10 py-0.5 text-center text-sm font-black text-[#f9bad3]';
export const obsCategoryColor = 'uppercase bg-[#a61e4d] text-xs font-extrabold';

export function ObsHeader({ title, total, detail, dark = false, equidateLogo = false }: { title: string; total?: number; detail?: string; dark?: boolean; equidateLogo?: boolean }) {
  return <header className={`${dark ? obsSurface : 'rounded-lg bg-[#123e59]/95'} relative px-3 py-2 ${equidateLogo ? 'mt-2 min-h-10' : ''}`}>
    {equidateLogo && (
      <div className="absolute -top-2 bottom-0 left-1/2 flex w-[108px] -translate-x-1/2 items-center justify-center gap-1.5 rounded-t-xl bg-[#123e59] px-2" role="img" aria-label="EquiDate">
        <svg viewBox="630 761 4075 3618" className="h-7 w-7 shrink-0" aria-hidden="true">
          <image href="/equidate-symbol.png" width="5225" height="5225" />
        </svg>
        <svg viewBox="153 1806 4787 1596" className="h-7 w-14 shrink-0" aria-hidden="true">
          <image href="/equidate-wordmark.png" width="5225" height="5225" />
        </svg>
      </div>
    )}
    <div className="relative flex items-center justify-between gap-2">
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


function ObsFittedInlineName({name,horse=false}:{name:string;horse?:boolean}) {
  const slot=useRef<HTMLSpanElement>(null), text=useRef<HTMLSpanElement>(null);
  useLayoutEffect(()=>{
    const box=slot.current, line=text.current;
    if(!box||!line)return;
    const fit=()=>{
      const inset=Number.parseFloat(getComputedStyle(box).paddingLeft)||0;
      const scale=Math.max(0,Math.min(1,(box.clientWidth-inset-1)/Math.max(1,line.offsetWidth)));
      line.style.setProperty('--obs-name-fit',String(scale));
    };
    fit();
    const observer=new ResizeObserver(fit);
    observer.observe(box);observer.observe(line);
    return ()=>observer.disconnect();
  },[name,horse]);
  return <span ref={slot} className={`flex h-4 min-w-0 items-center overflow-hidden leading-4 ${horse?'border-l border-white/15 pl-2 text-[#d6e3eb]':'font-extrabold'}`} title={name}>
    <span ref={text} className="inline-block w-max shrink-0 origin-left whitespace-nowrap align-middle uppercase [transform:scale(var(--obs-name-fit,1))]">{name}</span>
  </span>;
}

export function ObsInlinePairNames({rider,horse}: {rider:string;horse:string}) {
  return <div data-obs-inline-pair className="grid w-full min-w-0 grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] items-center gap-1.5 text-xs">
    <ObsFittedInlineName name={rider}/>
    <ObsFittedInlineName name={horse} horse/>
  </div>;
}
