import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SponsorItem } from '../../types/equestrian';
import { SponsorCardTile } from './SponsorSection';

const SIZE=52;
const GAP=8;
export const streamSponsorCapacity = (width:number) => Math.max(1,Math.floor((width+GAP)/(SIZE+GAP)));

export function StreamSponsorStrip({ items }: { items:SponsorItem[] }) {
  const track=useRef<HTMLDivElement>(null);
  const touch=useRef<{x:number;y:number}|undefined>(undefined);
  const suppressClickUntil=useRef(0);
  const [capacity,setCapacity]=useState(5);
  const [page,setPage]=useState(0);
  const [hover,setHover]=useState(false);
  const [focused,setFocused]=useState(false);
  const [paused,setPaused]=useState(false);
  const [reduced,setReduced]=useState(false);
  const pages=Math.ceil(items.length/capacity);
  const index=Math.min(page,Math.max(0,pages-1));
  const advance=(by:number)=>setPage(previous=>(Math.min(previous,pages-1)+by+pages)%pages);

  useEffect(()=>{
    if(!track.current) return;
    const measure=()=>setCapacity(streamSponsorCapacity(track.current?.clientWidth ?? 0));
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(track.current);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    const update=()=>setReduced(motion.matches);
    update();
    motion.addEventListener('change',update);
    return ()=>motion.removeEventListener('change',update);
  },[]);
  useEffect(()=>{
    if(pages<2||hover||focused||paused||reduced) return;
    const timer=window.setInterval(()=>{
      if(!document.hidden&&!touch.current) setPage(prev=>(Math.min(prev,pages-1)+1)%pages);
    },7000);
    return ()=>window.clearInterval(timer);
  },[pages,hover,focused,paused,reduced,index]);

  return <aside aria-label="Con el apoyo de" className="bg-[#f4f6f8] px-4 pt-1 pb-2 sm:px-6 lg:px-0"
    onPointerEnter={e=>{if(e.pointerType==='mouse')setHover(true);}} onPointerLeave={()=>{setHover(false);touch.current=undefined;}}
    onFocus={()=>setFocused(true)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setFocused(false);}}>
    <div className="flex h-9 items-center justify-between">
      <span className="text-[11px] font-medium text-neutral-600">Con el apoyo de</span>
      {pages>1&&<div className="flex items-center text-[#123E59]">
        <button type="button" className="flex size-9 items-center justify-center rounded focus-visible:outline" aria-label="Sponsors anteriores" onClick={()=>advance(-1)}><ChevronLeft size={15}/></button>
        {!reduced&&<button type="button" className="flex size-9 items-center justify-center rounded focus-visible:outline" aria-label={paused?'Reanudar rotación de sponsors':'Pausar rotación de sponsors'} onClick={()=>setPaused(x=>!x)}>{paused?<Play size={13}/>:<Pause size={13}/>}</button>}
        <button type="button" className="flex size-9 items-center justify-center rounded focus-visible:outline" aria-label="Sponsors siguientes" onClick={()=>advance(1)}><ChevronRight size={15}/></button>
      </div>}
    </div>
    <div ref={track} className="flex min-h-[52px] min-w-0 gap-2 overflow-hidden touch-pan-y"
      onClickCapture={e=>{if(Date.now()<suppressClickUntil.current){e.preventDefault();e.stopPropagation();}}}
      onTouchStart={e=>{const a=e.touches[0];if(a)touch.current={x:a.clientX,y:a.clientY};}}
      onTouchCancel={()=>{touch.current=undefined;}}
      onTouchEnd={e=>{const a=e.changedTouches[0],from=touch.current;touch.current=undefined;
        if(!from||!a||pages<2)return;
        const dx=a.clientX-from.x,dy=a.clientY-from.y;
        if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)){suppressClickUntil.current=Date.now()+350;advance(dx<0?1:-1);}
      }}>
      {items.slice(index*capacity,(index+1)*capacity).map(item=><SponsorCardTile compact key={item.id} sponsor={item}/>)}
    </div>
  </aside>;
}
