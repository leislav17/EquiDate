import { ArrowRight, ChevronDown, Play } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { homeLiveOptions, type HomeLiveOption, type HomeStreamRow } from '../../utils/homeLiveStreams';
import { PUBLIC_REFRESH_EVENT } from '../../utils/publicRefresh';

export function useHomeLiveStreams(eventIds: string, today: string) {
  const key = today + ':' + eventIds;
  const [loaded, setLoaded] = useState<{key:string;options:Map<string,HomeLiveOption[]>}>();
  useEffect(() => {
    if (!eventIds) return;
    const ids = eventIds.split(',');
    const allowed = new Set(ids);
    let pending: AbortController | undefined;
    let active = true;
    async function refresh() {
      if (!active || pending || document.hidden) return;
      const request = new AbortController();
      pending = request;
      const timeout = window.setTimeout(()=>request.abort(), 6000);
      try {
        const {data,error} = await supabase.from('competition_streams')
          .select('event_id,day_id,arena_id,youtube_url,day:competition_days!inner(event_date),arena:competition_arenas!inner(name,is_primary,sort_order)')
          .in('event_id',ids).eq('day.event_date',today).not('youtube_url','is',null)
          .abortSignal(request.signal).overrideTypes<HomeStreamRow[],{merge:false}>();
        if (active && !error) setLoaded({key,options:homeLiveOptions(data ?? [],allowed,today)});
      } catch {
        // Keep the hero usable when the optional live links cannot be loaded.
      } finally {
        window.clearTimeout(timeout);
        if (pending === request) pending = undefined;
      }
    }
    void refresh();
    const resume=()=>{if(!document.hidden)void refresh();};
    document.addEventListener('visibilitychange',resume);
    window.addEventListener(PUBLIC_REFRESH_EVENT,resume);
    window.addEventListener('online',resume);
    return () => {
      active = false;
      pending?.abort();
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener(PUBLIC_REFRESH_EVENT,resume);
      window.removeEventListener('online',resume);
    };
  },[eventIds,today,key]);
  return loaded?.key === key ? loaded.options : undefined;
}

export function HomeLiveStreams({ options }: { options: HomeLiveOption[] }) {
  const [open,setOpen]=useState(false);
  const panel=useId();
  const toggle=useRef<HTMLButtonElement>(null);
  if (options.length===0) return null;
  const buttonStyle='inline-flex min-h-11 max-w-full items-center justify-between gap-2 rounded-lg bg-[#A61E4D] px-4 py-2 text-left text-xs font-extrabold text-white shadow-sm hover:bg-[#8f1942] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:text-sm';
  const content=<><Play size={15} className="shrink-0" aria-hidden="true"/><span>Transmisión en vivo</span></>;

  return <div className="mt-3 w-full cursor-default" onClick={e=>e.stopPropagation()}
    onKeyDown={e=>{
      if (e.key==='Escape'&&open){e.stopPropagation();setOpen(false);toggle.current?.focus();}
    }}>
    {options.length===1 ? <a href={options[0].href} className={buttonStyle}
      aria-label={`Transmisión en vivo · ${options[0].name}`}>{content}</a> : <>
      <button ref={toggle} type="button" className={buttonStyle} aria-expanded={open} aria-controls={panel}
        onClick={()=>setOpen(x=>!x)}>{content}<ChevronDown className={`size-4 shrink-0 ${open?'rotate-180':''}`} aria-hidden="true"/></button>
      <ul id={panel} hidden={!open} aria-label="Pistas con transmisión en vivo"
        className="mt-2 max-w-lg divide-y divide-white/20 overflow-hidden rounded-xl border border-white/30 bg-[#254b60]">
        {options.map(option=><li key={option.id}>
          <a href={option.href} className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm font-bold text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
            onClick={()=>setOpen(false)}><span className="min-w-0 break-words">{option.name}</span><ArrowRight className="size-4 shrink-0 text-blue-200" aria-hidden="true"/></a>
        </li>)}
      </ul>
    </>}
  </div>;
}
