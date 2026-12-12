import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { isObsEntryLogo, OBS_LOGO_BUCKET, obsUploadedLogoFilename, obsUploadedLogoName, obsUploadedLogoPath } from '../../utils/obsEntry';
import { OBS_START_PAGE_MS, OBS_START_PAGE_SIZE, obsStartCategoryShort, obsStartPage, obsStartRows, type ObsStartRow } from '../../utils/obsStartOrder';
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

async function resolveLogo(eventId:string,choice:string,signal:AbortSignal):Promise<OrderLogo|null> {
  const path=obsUploadedLogoPath(eventId,choice);
  if(path)return {url:supabase.storage.from(OBS_LOGO_BUCKET).getPublicUrl(path).data.publicUrl,
    name:obsUploadedLogoName(obsUploadedLogoFilename(choice))};
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(choice))return null;
  const {data}=await supabase.from('sponsors').select('id,name,image_url').eq('id',choice).eq('active',true).abortSignal(signal).maybeSingle();
  return data&&isObsEntryLogo(data)?{url:data.image_url,name:data.name}:null;
}

export function ObsStartOrderOverlay({ classId, preview }: { classId: string | null; preview: boolean }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [nextPage, setNextPage] = useState(0);
  const demo=!!classId&&preview&&import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/,'')===TEST_PROJECT&&new URLSearchParams(window.location.search).has('simular');
  useEffect(() => {
    if (demo||!classId||!isSupabaseConfigured()) return;
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    let controller:AbortController;
    const refresh=async()=>{
      controller=new AbortController();
      const signal=controller.signal;
      const timeout=setTimeout(()=>controller.abort(),8000);
      try {
        const [result,cls,settings]=await Promise.all([
          supabase.from('start_lists').select('version:start_list_versions!start_lists_class_id_version_id_fkey(entries)').eq('class_id',classId).abortSignal(signal).maybeSingle(),
          supabase.from('competition_classes').select('name,event_id').eq('id',classId).abortSignal(signal).maybeSingle(),
          supabase.from('obs_start_order_settings').select('logo').eq('class_id',classId).abortSignal(signal).maybeSingle(),
        ]);
        if(!active)return;
        if(result.error||cls.error){setState({status:'error'});return;}
        const joined=result.data?.version;
        const entries=obsStartRows((Array.isArray(joined)?joined[0]:joined)?.entries);
        if(!entries.length||!cls.data){setState({status:'hidden'});return;}
        const eventId=cls.data.event_id;
        const [event,logo]=await Promise.all([
          supabase.from('events').select('name').eq('id',eventId).eq('status','published').abortSignal(signal).maybeSingle(),
          settings.data?.logo?resolveLogo(eventId,settings.data.logo,signal):null,
        ]);
        if(active)setState(event.data?{status:'ready',entries,title:cls.data.name?.trim()??'',eventName:event.data.name,logo}
          :{status:event.error?'error':'hidden'});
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
    <main aria-label="Orden de ingreso" className="obs-order-board">
      <header className="obs-order-heading">
        <div className="obs-order-event">
          <OrderText text={shown.eventName} className="obs-order-event-name"/>
          <OrderText text={shown.title} className="obs-order-class-name"/>
        </div>
        {(shown.logo||demo)&&<div className="obs-order-logo">
          {shown.logo?<img src={shown.logo.url} referrerPolicy="no-referrer" alt={shown.logo.name}/>:<span>LOGO</span>}
        </div>}
        <h1>ORDEN DE INGRESO</h1>
      </header>
      <div className="obs-order-clip">
        <ol ref={list} className="obs-order-list">
          {obsStartPage(entries,current).map(row=><li key={row.position} className="obs-order-row">
            <span className="obs-order-number">{row.position}</span>
            <div className="obs-order-pair">
              <OrderText className="obs-order-rider" text={row.rider}/>
              <OrderText className="obs-order-horse" text={row.horse}/>
            </div>
            <div className="obs-order-category">{row.category&&<>
              <svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none">
                <polygon points="11 1 89 1 99 20 89 39 11 39 1 20" fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
              </svg>
              <OrderText text={obsStartCategoryShort(row.category)}/>
            </>}</div>
            <OrderText className="obs-order-club" text={row.club}/>
          </li>)}
        </ol>
      </div>
    </main>
  </div>;
}
