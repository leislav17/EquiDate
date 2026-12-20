import { useState, type ReactNode } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import './publicListZoom.css';

const sizes=[0.7,0.85,1,1.15,1.3,1.45,1.6,1.8,2] as const;
const defaultIndex=sizes.indexOf(1);
const preferenceKey='equidate:public-list-text-size';
function readIndex() {
  try {
    const value=localStorage.getItem(preferenceKey);
    const index=value===null?-1:sizes.findIndex(size=>size===Number(value));
    return index<0?defaultIndex:index;
  } catch { return defaultIndex; }
}

export function PublicListZoom({children,startAtMinimum=false}:{children:ReactNode;startAtMinimum?:boolean}) {
  // The private profile always starts compact, independently of the public list preference.
  const [index,setIndex]=useState(()=>startAtMinimum ? 0 : readIndex());
  const scale=sizes[index];
  const change=(by:number)=>{
    const next=Math.max(0,Math.min(sizes.length-1,index+by));
    setIndex(next);
    if(startAtMinimum)return;
    try{localStorage.setItem(preferenceKey,String(sizes[next]));}catch{/* optional preference */}
  };
  return <>
    <div className="public-list-text @container" data-large={scale>1||undefined} style={{zoom:scale}}>{children}</div>
    <div className="public-list-zoom-clearance" aria-hidden="true"/>
    <div className="public-list-zoom-controls" role="group" aria-label="Tamaño del texto">
      <button type="button" onClick={()=>change(1)} disabled={index===sizes.length-1} title="Agrandar texto" aria-label="Agrandar texto"><ZoomIn size={19} aria-hidden="true"/></button>
      <button type="button" onClick={()=>change(-1)} disabled={index===0} title="Achicar texto" aria-label="Achicar texto"><ZoomOut size={19} aria-hidden="true"/></button>
      <span className="sr-only" role="status">Tamaño del texto: {Math.round(scale*100)}%</span>
    </div>
  </>;
}
