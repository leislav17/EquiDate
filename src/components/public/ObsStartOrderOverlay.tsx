import { useCompetitionLabels } from '../CompetitionLabels';
import { normalizeObsEventLogos } from '../../utils/obsEventLogos';
import { liveViewReader } from '../../lib/liveViewRevision';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { isObsEntryLogo, OBS_LOGO_BUCKET, obsUploadedLogoFilename, obsUploadedLogoName, obsUploadedLogoPath } from '../../utils/obsEntry';
import { OBS_START_PAGE_MS, OBS_START_PAGE_SIZE, obsOrderLogoBox, obsStartPage, obsStartRows, type ObsStartRow } from '../../utils/obsStartOrder';
import { useObsRotation } from './useObsRotation';
import './obsStartOrder.css';

type OrderLogo={url:string;name:string};
type State = { status: 'loading' | 'hidden' | 'error' } | {
  status: 'ready'; entries: ObsStartRow[]; title: string; eventName: string; logo:OrderLogo|null;
};
const demoEntries=obsStartRows(Array.from({length:12},(_,i)=>({
  position:i+1,
  rider:['Lucía Vulcano','Ana Luna','Vera Paz','Alma Rey','Luz Vidal','Noa Ríos'][i%6],
  horse:['La Corina Maximus','Cometa','Estrella','Lucero','Ámbar','Faro'][i%6],
  category:i%2?'3MN':'3MY',
  club:i===2?'Centro Ecuestre del Valle y Club Hípico de los Andes':['CAE','CHA','CHAM'][i%3],
})));
const pageLayout = { '--obs-order-page-size': OBS_START_PAGE_SIZE } as CSSProperties;
const TEST_PROJECT='https://slophgtrynlfesjonbzf.supabase.co';

function OrderText({text,className=''}:{text:string;className?:string}) {
  const cell=useRef<HTMLSpanElement>(null);
  const line=useRef<HTMLSpanElement>(null);
  useLayoutEffect(()=>{
    if(!cell.current||!line.current)return;
    const slot=cell.current, copy=line.current;
    const fit=()=>{
      const style=getComputedStyle(slot);
      const usable=slot.clientWidth-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)-1;
      copy.style.setProperty('--order-fit',String(Math.max(0,Math.min(1,usable/Math.max(1,copy.offsetWidth)))));
    };
    fit();
    const observer=new ResizeObserver(fit);
    observer.observe(slot);observer.observe(copy);
    return ()=>observer.disconnect();
  },[text]);
  return <span ref={cell} className={`obs-order-text ${className}`} title={text}>
    <span ref={line}>{text}</span>
  </span>;
}

function OrderHeading({eventName,title,logo,demo}:{eventName:string;title:string;logo:OrderLogo|null;demo:boolean}) {
  const heading=useRef<HTMLElement>(null);
  const [logoSize,setLogoSize]=useState<{url:string;aspect:number}|null>(null);
  const box=obsOrderLogoBox(logoSize && logoSize.url===logo?.url ? logoSize.aspect : 1.25);
  const style={
    '--obs-order-logo-width': `${box.width}cqw`,
    '--obs-order-logo-height': `${box.height}cqw`,
    '--obs-order-logo-column': logo||demo ? `${box.width+3}cqw` : '0px',
  } as CSSProperties;
  useLayoutEffect(()=>{
    const node=heading.current;
    if(!node)return;
    const lines=Array.from(node.querySelectorAll<HTMLElement>('.obs-order-heading-copy'));
    const fit=()=>{
      const scale=Math.min(1,...lines.map(line=>
        Math.max(0,(line.parentElement!.clientWidth-2)/Math.max(1,line.offsetWidth))));
      node.style.setProperty('--obs-header-scale',String(scale));
    };
    const observer=new ResizeObserver(fit);
    for(const line of lines){observer.observe(line);observer.observe(line.parentElement!);}
    fit();
    return ()=>observer.disconnect();
  },[eventName,title]);
  return <header ref={heading} className="obs-order-heading" style={style}>
    <div className="obs-order-event">
      <div className="obs-order-heading-slot"><span className="obs-order-heading-copy">{eventName}</span></div>
      <div className="obs-order-heading-slot"><span className="obs-order-heading-copy">{title}</span></div>
    </div>
    {(logo||demo)&&<div className="obs-order-logo">
      {logo?<img key={logo.url} src={logo.url} referrerPolicy="no-referrer" alt={logo.name} onLoad={({currentTarget})=>{
        if(currentTarget.naturalHeight) setLogoSize({url:logo.url,aspect:currentTarget.naturalWidth/currentTarget.naturalHeight});
      }}/>:<span>LOGO</span>}
    </div>}
    <h1 className="obs-order-heading-slot"><span className="obs-order-heading-copy">ORDEN DE INGRESO</span></h1>
  </header>;
}

async function resolveLogo(eventId:string,choice:string,signal:AbortSignal):Promise<OrderLogo|null> {
  const path=obsUploadedLogoPath(eventId,choice);
  if(path)return {url:supabase.storage.from(OBS_LOGO_BUCKET).getPublicUrl(path).data.publicUrl,
    name:obsUploadedLogoName(obsUploadedLogoFilename(choice))};
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(choice))return null;
  const {data}=await supabase.from('sponsors').select('id,name,image_url').eq('id',choice).eq('active',true).abortSignal(signal).maybeSingle();
  return data&&isObsEntryLogo(data)?{url:data.image_url,name:data.name}:null;
}

export function ObsStartOrderOverlay({ classId, preview }: { classId: string | null; preview: boolean }) {
  const labels=useCompetitionLabels();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [nextPage, setNextPage] = useState(0);
  const demo=!!classId&&preview&&import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/,'')===TEST_PROJECT&&new URLSearchParams(window.location.search).has('simular');
  useEffect(() => {
    if (demo||!classId||!isSupabaseConfigured()) return;
    let active=true;
    const readChanged=liveViewReader<State>(classId, state=>state.status!=='error');
    let timer:ReturnType<typeof setTimeout>;
    let controller:AbortController;
    const refresh=async()=>{
      controller=new AbortController();
      const signal=controller.signal;
      const timeout=setTimeout(()=>controller.abort(),8000);
      try {
        const value=await readChanged(signal, async():Promise<State>=>{
          const [result,cls,settings]=await Promise.all([
            supabase.from('start_lists').select('version:start_list_versions!start_lists_class_id_version_id_fkey(entries)').eq('class_id',classId).abortSignal(signal).maybeSingle(),
            supabase.from('competition_classes').select('name,event_id').eq('id',classId).abortSignal(signal).maybeSingle(),
            supabase.from('obs_start_order_settings').select('class_title,event_title').eq('class_id',classId).abortSignal(signal).maybeSingle(),
          ]);
          if(result.error||cls.error||settings.error)return {status:'error'};
          const joined=result.data?.version;
          const entries=obsStartRows((Array.isArray(joined)?joined[0]:joined)?.entries);
          if(!entries.length||!cls.data)return {status:'hidden'};
          const eventId=cls.data.event_id;
          const [event,defaults]=await Promise.all([
            supabase.from('events').select('name').eq('id',eventId).eq('status','published').abortSignal(signal).maybeSingle(),
            supabase.from('obs_event_logo_defaults').select('start_order').eq('event_id',eventId).abortSignal(signal).maybeSingle(),
          ]);
          if(defaults.error)return {status:'error'};
          const choice=normalizeObsEventLogos(defaults.data).start_order;
          const logo=choice?await resolveLogo(eventId,choice,signal):null;
          return event.data?{status:'ready',entries,title:settings.data?.class_title || cls.data.name?.trim() || '',eventName:settings.data?.event_title || event.data.name,logo}
            :{status:event.error?'error':'hidden'};
        });
        if(active&&value)setState(value);
      }catch{if(active)setState({status:'error'});}
      finally{clearTimeout(timeout);if(active)timer=setTimeout(refresh,4000);}
    };
    void refresh();
    return ()=>{active=false;controller?.abort();clearTimeout(timer);};
  },[classId,demo]);

  const shown:State=demo?{status:'ready',entries:demoEntries,title:'1,00 m · 1D · FINAL',eventName:'COPA CAE',logo:null}:state;
  const entries=shown.status==='ready'?shown.entries:[];
  const pageCount=Math.ceil(entries.length/OBS_START_PAGE_SIZE);
  const {list,current}=useObsRotation<HTMLOListElement>(pageCount,nextPage,false,OBS_START_PAGE_MS);
  if(shown.status!=='ready')return preview?<p className="obs-order-status" role="status">
    {!classId?'Enlace de prueba inválido.':!isSupabaseConfigured()||shown.status==='error'?'No pudimos consultar el orden de ingreso.'
      :shown.status==='loading'?'Consultando el orden de ingreso…':'Todavía no hay un orden de ingreso publicado para esta prueba.'}
  </p>:null;

  return <div className={`obs-order-stage ${preview?'obs-order-preview':''}`}>
    {preview&&pageCount>1&&<button type="button" onClick={()=>setNextPage(page=>page+1)} className="obs-order-next">Siguientes {OBS_START_PAGE_SIZE}</button>}
    <main aria-label="Orden de ingreso" className="obs-order-board" style={pageLayout}>
      <OrderHeading eventName={shown.eventName} title={shown.title} logo={shown.logo} demo={demo}/>
      <div className="obs-order-clip">
        <ol ref={list} className="obs-order-list">
          {obsStartPage(entries,current).map(row=><li key={row.position} className="obs-order-row">
            <span className="obs-order-number">{row.entry_label ?? row.position}</span>
            <div className="obs-order-pair">
              <OrderText className="obs-order-rider" text={row.rider}/>
              <OrderText className="obs-order-horse" text={row.horse}/>
            </div>
            <div className="obs-order-category">{row.category&&<>
              <svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none">
                <polygon points="11 1 89 1 99 20 89 39 11 39 1 20" fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
              </svg>
              <OrderText text={labels.category(row.category).short.toLocaleUpperCase('es-AR')}/>
            </>}</div>
            <OrderText className="obs-order-club" text={labels.club(row.club).name}/>
          </li>)}
        </ol>
      </div>
    </main>
  </div>;
}
