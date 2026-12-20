import { makeDisplayCatalog } from '../../utils/displayCatalog';
import { useCompetitionLabels } from '../CompetitionLabels';
import { normalizeObsEventLogos, obsTableLogoSlot } from '../../utils/obsEventLogos';
import { liveViewReader } from '../../lib/liveViewRevision';
import { liveParts } from '../../utils/livePhases';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { isObsEntryLogo, OBS_LOGO_BUCKET, obsUploadedLogoFilename, obsUploadedLogoName, obsUploadedLogoPath } from '../../utils/obsEntry';
import { OBS_START_PAGE_MS, OBS_START_PAGE_SIZE, obsOrderLogoBox, obsSecondRoundStartRows, obsStartPage, obsStartRows, type ObsStartRow } from '../../utils/obsStartOrder';
import { obsFinishedLiveRows, obsResultPlace, type ObsFullRow } from '../../utils/obsFullResults';
import { readLive } from '../../lib/obsLiveData';
import { useObsRotation } from './useObsRotation';
import './obsStartOrder.css';

type OrderLogo={url:string;name:string};
type State = { status: 'loading' | 'hidden' | 'error' } | {
  status: 'ready'; entries: (ObsStartRow | ObsFullRow)[]; heading: string; subtitle?: string; title: string; eventName: string; logo:OrderLogo|null;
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

function OrderHeading({eventName,title,headingText,subtitle,logo,demo}:{eventName:string;title:string;headingText:string;subtitle?:string;logo:OrderLogo|null;demo:boolean}) {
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
      const scale=(items:HTMLElement[])=>Math.min(1,...items.map(line=>
        Math.max(0,(line.parentElement!.clientWidth-2)/Math.max(1,line.offsetWidth))));
      const roundTitle=node.querySelector<HTMLElement>('[data-round-heading]');
      const titleLines=roundTitle ? lines.filter(line=>roundTitle.contains(line)) : [];
      node.style.setProperty('--obs-header-scale',String(scale(lines.filter(line=>!titleLines.includes(line)))));
      roundTitle?.style.setProperty('--obs-header-scale',String(scale(titleLines)));
    };
    const observer=new ResizeObserver(fit);
    for(const line of lines){observer.observe(line);observer.observe(line.parentElement!);}
    fit();
    return ()=>observer.disconnect();
  },[eventName,title,headingText,subtitle]);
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
    <h1 className="obs-order-heading-slot" data-round-heading={subtitle==='2° RECORRIDO'?'':undefined}>
      <span className="obs-order-heading-copy">{headingText}</span>
      {subtitle && <span className="obs-order-heading-copy obs-order-heading-note">{subtitle}</span>}
    </h1>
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

async function readFullResults(classId: string, signal: AbortSignal): Promise<{ entries: ObsFullRow[]; heading: string } | null> {
  const live = await readLive(classId, signal, 'finished-live');
  if (live.status === 'error') throw new Error('No se pudieron consultar los resultados.');
  return live.status === 'live' ? { entries: obsFinishedLiveRows(live.data), heading: 'Resultados' } : null;
}

const obsCategories=makeDisplayCatalog().category;

export function ObsStartOrderOverlay({ classId, preview, fullResults = false }: { classId: string | null; preview: boolean; fullResults?: boolean }) {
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
          const classRead=supabase.from('competition_classes').select('name,description,catalog,live_format,event_id').eq('id',classId).abortSignal(signal).maybeSingle().then(value=>value);
          const loadEntries = async () => {
            if (fullResults) return readFullResults(classId, signal);
            const {data: cls,error}=await classRead;
            if(error)throw error;
            if(cls){
              const {qualifiedSecond,jumpOff}=liveParts({...cls,liveFormat:cls.live_format});
              if(qualifiedSecond&&!jumpOff){
                const live=await readLive(classId,signal,'start-order');
                if(live.status==='error')throw new Error('No se pudo consultar el segundo recorrido.');
                if(live.status==='live'){
                  const entries=obsSecondRoundStartRows(live.data);
                  if(entries.length)return {entries,heading:'Orden de ingreso',subtitle:'2° RECORRIDO'};
                }
              }
            }
            const result = await supabase.from('start_lists').select('version:start_list_versions!start_lists_class_id_version_id_fkey(entries)').eq('class_id',classId).abortSignal(signal).maybeSingle();
            if (result.error) throw result.error;
            const joined = result.data?.version;
            return { entries: obsStartRows((Array.isArray(joined) ? joined[0] : joined)?.entries), heading: 'Orden de ingreso' };
          };
          const [listData,cls,settings]=await Promise.all([
            loadEntries(),
            classRead,
            supabase.from('obs_start_order_settings').select('class_title,event_title').eq('class_id',classId).abortSignal(signal).maybeSingle(),
          ]);
          if(cls.error||settings.error)return {status:'error'};
          if(!listData?.entries.length||!cls.data)return {status:'hidden'};
          const eventId=cls.data.event_id;
          const logoSlot=obsTableLogoSlot(fullResults);
          const [event,defaults]=await Promise.all([
            supabase.from('events').select('name').eq('id',eventId).eq('status','published').abortSignal(signal).maybeSingle(),
            supabase.from('obs_event_logo_defaults').select(logoSlot).eq('event_id',eventId).abortSignal(signal).maybeSingle(),
          ]);
          if(defaults.error)return {status:'error'};
          const choice=normalizeObsEventLogos(defaults.data)[logoSlot];
          const logo=choice?await resolveLogo(eventId,choice,signal):null;
          return event.data?{status:'ready',...listData,title:settings.data?.class_title || cls.data.name?.trim() || '',eventName:settings.data?.event_title || event.data.name,logo}
            :{status:event.error?'error':'hidden'};
        });
        if(active&&value)setState(value);
      }catch{if(active)setState({status:'error'});}
      finally{clearTimeout(timeout);if(active)timer=setTimeout(refresh,4000);}
    };
    void refresh();
    return ()=>{active=false;controller?.abort();clearTimeout(timer);};
  },[classId,demo,fullResults]);

  const shown:State=demo?{status:'ready',entries:fullResults ? demoEntries.map(row=>({...row,place:obsResultPlace(row.position),marks:'0 / 64,21 / 4 / 52,80'})) : demoEntries,heading:fullResults?'Resultados':'Orden de ingreso',title:fullResults?'1,30 m · DR · FINAL':'1,00 m · 1D · FINAL',eventName:'COPA CAE',logo:null}:state;
  const entries=shown.status==='ready'?shown.entries:[];
  const pageCount=Math.ceil(entries.length/OBS_START_PAGE_SIZE);
  const {list,current}=useObsRotation<HTMLOListElement>(pageCount,nextPage,false,OBS_START_PAGE_MS,shown.status==='ready'?shown.heading+' '+(shown.subtitle??''):undefined);
  if(shown.status!=='ready')return preview?<p className="obs-order-status" role="status">
    {!classId?'Enlace de prueba inválido.':!isSupabaseConfigured()||shown.status==='error'
      ? fullResults?'No pudimos consultar los resultados.':'No pudimos consultar el orden de ingreso.'
      :shown.status==='loading' ? fullResults?'Consultando los resultados…':'Consultando el orden de ingreso…'
      : fullResults?'Los resultados cargados en vivo se muestran al marcar la prueba como terminada, si el vivo está compartido.':'Todavía no hay un orden de ingreso publicado para esta prueba.'}
  </p>:null;

  const subtitle=fullResults?'(NO OFICIALES)':shown.subtitle;
  return <div className={`obs-order-stage ${preview?'obs-order-preview':''}`}>
    {preview&&pageCount>1&&<button type="button" onClick={()=>setNextPage(page=>page+1)} className="obs-order-next">Siguientes {OBS_START_PAGE_SIZE}</button>}
    <main aria-label={subtitle ? shown.heading+' '+subtitle : shown.heading} className="obs-order-board" style={pageLayout}>
      <OrderHeading eventName={shown.eventName} title={shown.title} headingText={shown.heading} subtitle={subtitle} logo={shown.logo} demo={demo}/>
      <div className="obs-order-clip">
        <ol ref={list} className="obs-order-list">
          {obsStartPage(entries,current).map(row=><li key={row.position} className="obs-order-row">
            {'place' in row
              ? <span className="obs-order-number obs-results-place"><OrderText text={row.place}/></span>
              : <span className="obs-order-number">{row.entry_label ?? row.position}</span>}
            <div className="obs-order-pair">
              <OrderText className="obs-order-rider" text={row.rider}/>
              <OrderText className="obs-order-horse" text={row.horse}/>
            </div>
            <div className="obs-order-category">{row.category&&<>
              <svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none">
                <polygon points="11 1 89 1 99 20 89 39 11 39 1 20" fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
              </svg>
              <OrderText text={obsCategories(row.category).short.toLocaleUpperCase('es-AR')}/>
            </>}</div>
            {'marks' in row
              ? <OrderText className="obs-order-club obs-order-marks" text={row.marks}/>
              : <OrderText className="obs-order-club" text={labels.club(row.club).short}/>}
          </li>)}
        </ol>
      </div>
    </main>
  </div>;
}
