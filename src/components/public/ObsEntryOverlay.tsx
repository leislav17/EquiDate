import { useCompetitionLabels } from '../CompetitionLabels';
import { compactCategoryList } from '../../utils/displayCatalog';
import { withContestObsLogos, normalizeObsEventLogos, type ObsEventLogos } from '../../utils/obsEventLogos';
import { liveViewReader } from '../../lib/liveViewRevision';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { competitionCategoryLabel } from '../../utils/competitionCategories';
import { liveParts } from '../../utils/livePhases';
import { readLive } from '../../lib/obsLiveData';
import { effectiveObsEntryOptions, sameObsEntryOptions, isObsEntryLogo, obsEntryActivePair, obsEntryLabels, obsEntryOrderLabel, obsEntryRiderCaption, OBS_ENTRY_REFRESH_MS, OBS_LOGO_BUCKET, obsUploadedLogoPath, obsUploadedLogoFilename, obsUploadedLogoName, readObsEntryOptions, type ObsEntryLogo, type ObsEntryPair } from '../../utils/obsEntry';
import { isLiveTrackState, liveTrackStateLabel, type LiveTrackState } from '../../utils/liveTrackState';
import { obsEntrySavedFaults } from '../../utils/obsEntrySavedFaults';
import { previewObsFaults } from '../../utils/obsEntryFaultPreview';
import './obsEntry.css';

type View = { status:'loading'|'hidden'|'error' } | { status:'visible'; name:string; category:string; trackState?:LiveTrackState; pair:(ObsEntryPair & { key:string; orderLabel?:string|null; faults?:number|null }) | null };
const TEST_PROJECT='https://slophgtrynlfesjonbzf.supabase.co';
const examples:ObsEntryPair[]=[
  {rider:'Lucía Vulcano',horse:'La Corina Maximus',category:'Tercera',entry_label:'A'},
  {rider:'Martina del Valle Rodríguez de los Santos',horse:'Solaguayre Amanecer de la Escondida',category:'3MN',entry_label:'1 bis'},
  {rider:'Jinete sin número',horse:'Caballo Demo',category:'Tercera'},
];

async function readEntry(classId:string,cls:Parameters<typeof liveParts>[0] & {name:string},signal:AbortSignal):Promise<View> {
  const {name}=cls;
  const [snap,share,official,pdf,maintenance]=await Promise.all([
    supabase.from('live_start_snapshots').select('version_id,entries,finished_at').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_result_starts').select('public_visible').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('result_lists').select('version_id').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('documents').select('id').eq('class_id',classId).eq('type','RESULT').limit(1).abortSignal(signal),
    supabase.from('live_track_maintenance').select('mode').eq('class_id',classId).abortSignal(signal).maybeSingle(),
  ]);
  if([snap,share,official,pdf,maintenance].some(r=>r.error)) return {status:'error'};
  if(!snap.data||share.data?.public_visible!==true||snap.data.finished_at||official.data||pdf.data?.length) return {status:'hidden'};
  const entries=Array.isArray(snap.data.entries)?snap.data.entries as (ObsEntryPair&{position:number})[]:[];
  const category=[...new Set(entries.map(row=>competitionCategoryLabel(row.category)).filter(Boolean))].join(' / ');
  if(maintenance.data) return {status:'visible',name,category,pair:null,trackState:isLiveTrackState(maintenance.data.mode)?maintenance.data.mode:'maintenance'};
  const versionId=snap.data.version_id;
  const [tracking,manualTracking]=await Promise.all([
    versionId ? supabase.from('live_tracking').select('current_position,no_shows').eq('class_id',classId).eq('start_version_id',versionId).abortSignal(signal).maybeSingle() : {data:null,error:null},
    supabase.from('manual_live_tracking').select('current_manual_id,no_shows').eq('class_id',classId).abortSignal(signal).maybeSingle(),
  ]);
  if(tracking.error||manualTracking.error) return {status:'error'};
  const mid=manualTracking.data?.current_manual_id;
  const manual=mid ? await supabase.from('manual_live_entries').select('id,rider,horse,category,entry_label,position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').eq('class_id',classId).eq('id',mid).abortSignal(signal).maybeSingle() : {data:null,error:null};
  if(manual.error) return {status:'error'};
  const pair=obsEntryActivePair(entries, manual.data?[manual.data]:[], tracking.data, manualTracking.data);
  const key=mid?'m:'+mid:'p:'+tracking.data?.current_position;
  const {qualifiedSecond,tableC}=liveParts(cls);
  const round=pair && qualifiedSecond ? await readLive(classId,signal,'start-order') : undefined;
  const data=round?.status==='live' && round.data.versionId===versionId ? round.data : undefined;
  const orderLabel=pair && (!round || data) ? obsEntryOrderLabel(pair,key,data) : null;
  let faults:number|null=null;
  if(pair && data) faults=obsEntrySavedFaults(data,key);
  else if(pair && !qualifiedSecond && !tableC) {
    // Only fetch marks/outcomes for the tracked rider; unchanged revisions do not
    // run this read. Manual marks already came back with the identity above.
    const [marks,outcomes,limits]=await Promise.all([
      !mid && versionId && tracking.data?.current_position!=null
        ? supabase.from('provisional_live_results').select('position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds')
          .eq('class_id',classId).eq('start_version_id',versionId).eq('position',tracking.data.current_position).abortSignal(signal)
        : {data:[],error:null},
      supabase.from('live_result_outcomes').select('entry_key,part,status,known_faults').eq('class_id',classId).eq('entry_key',key).abortSignal(signal),
      supabase.from('live_time_limits').select('settings').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    ]);
    if([marks,outcomes,limits].some(result=>result.error))return {status:'error'};
    faults=obsEntrySavedFaults({entry:cls,versionId,entries:entries.map(row=>({...row,category:row.category??undefined})),marks:marks.data??[],manual:manual.data?[manual.data]:[],
      outcomes:outcomes.data??[],limits:limits.data?.settings??{},qualifiers:[],noShows:[],manualNoShows:[]},key);
  }
  if(pair && qualifiedSecond && !data)return {status:'error'};
  return {status:'visible',name,category:competitionCategoryLabel(pair?.category)||category,pair:pair?{...pair,key,orderLabel,faults}:null};
}

// The natural text width drives the blue band. Only at its safe width limit
// does the type reduce slightly further; even an unusually long name stays whole.
function FitCopy({children,layoutKey}: {children:ReactNode;layoutKey:string}) {
  const box=useRef<HTMLDivElement>(null);
  const copy=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const el=box.current,lines=copy.current;
    if(!el||!lines)return;
    const fit=()=>lines.style.setProperty('--obs-fit',String(Math.min(1,el.clientWidth/Math.max(1,lines.scrollWidth))));
    const observer=new ResizeObserver(fit);
    observer.observe(el);
    observer.observe(lines);
    fit();
    return ()=>observer.disconnect();
  },[layoutKey]);
  return <div className="obs-entry-copy" ref={box}><div className="obs-entry-lines" ref={copy}>{children}</div></div>;
}

export function ObsEntryOverlay({classId,preview}: {classId:string|null;preview:boolean}) {
  const catalogLabels=useCompetitionLabels();
  const reducedMotion=useReducedMotion();
  const [legacyOpts]=useState(()=>readObsEntryOptions(new URLSearchParams(window.location.search)));
  const [opts,setOpts]=useState(()=>withContestObsLogos(legacyOpts,normalizeObsEventLogos(null)));
  const canDemo=preview && import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/,'')===TEST_PROJECT;
  const [demo,setDemo]=useState<number|null>(()=>canDemo&&new URLSearchParams(window.location.search).has('simular')?0:null);
  const [demoTrack,setDemoTrack]=useState<LiveTrackState>('active');
  const simulating=demo!==null;
  const faultPreview=canDemo&&new URLSearchParams(window.location.search).has('faltas');
  const [previewRound,setPreviewRound]=useState<1|2>(1);
  const [previewFaultDraft,setPreviewFaultDraft]=useState('0');
  const [previewTimeDraft,setPreviewTimeDraft]=useState('');
  const [previewSaved,setPreviewSaved]=useState<{faults:number;seconds:number|null}|null>(null);
  const previewFaults=simulating&&faultPreview
    ? previewObsFaults(previewSaved?.faults??null,previewSaved?.seconds??null,65,previewRound===2?4:0) : null;
  const resetPreviewFaults=()=>{setPreviewSaved(null);setPreviewFaultDraft('0');setPreviewTimeDraft('');};

  const [view,setView]=useState<View>({status:'loading'});
  const [logos,setLogos]=useState<ObsEntryLogo[]>([]);
  const [logoEvent,setLogoEvent]=useState<string|null>(null);
  useEffect(()=>{
    const ids=[opts.broadcaster,opts.club].filter(x=>x&&!obsUploadedLogoFilename(x));
    if(!ids.length||!isSupabaseConfigured())return;
    const controller=new AbortController();
    void supabase.from('sponsors').select('id,name,image_url').eq('active',true).in('id',ids)
      .abortSignal(controller.signal).then(({data})=>{
        if(!controller.signal.aborted)setLogos((data??[]).filter(isObsEntryLogo));
      });
    return ()=>controller.abort();
  },[opts]);
  useEffect(()=>{
    setView({status:'loading'});
    if(faultPreview&&simulating)return;
    if(!classId||!isSupabaseConfigured()){setView({status:'error'});return;}
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    let controller:AbortController|undefined;
    const readChanged = liveViewReader<{view?:View;settings?:unknown;settingsOk:boolean;eventId?:string;defaults?:ObsEventLogos}>(classId,
      value => value.settingsOk && value.view?.status !== 'error');
    const run=async()=>{
      const request = new AbortController();
      controller=request;
      const deadline=setTimeout(()=>request.abort(),7000);
      try {
        const next=await readChanged(request.signal, async()=>{
          const [result,cls]=await Promise.all([
            supabase.from('obs_entry_settings').select('settings').eq('class_id',classId).abortSignal(request.signal).maybeSingle(),
            supabase.from('competition_classes').select('name,event_id,description,catalog,live_format').eq('id',classId).abortSignal(request.signal).maybeSingle(),
          ]);
          if(cls.error)return {settingsOk:false,view:{status:'error'}};
          if(!cls.data)return {settingsOk:false,view:{status:'hidden'}};
          const eventId=cls.data.event_id;
          const [defaults,view]=await Promise.all([
            supabase.from('obs_event_logo_defaults').select('lower_left,lower_right').eq('event_id',eventId).abortSignal(request.signal).maybeSingle(),
            simulating ? undefined : readEntry(classId,{...cls.data,liveFormat:cls.data.live_format},request.signal),
          ]);
          return {view,settings:result.data?.settings,settingsOk:!result.error&&!defaults.error,eventId,defaults:normalizeObsEventLogos(defaults.data)};
        });
        if(active&&next){
          if(next.settingsOk&&next.defaults){
            setLogoEvent(next.eventId??null);
            const options=withContestObsLogos(effectiveObsEntryOptions(next.settings,legacyOpts),next.defaults);
            setOpts(previous=>sameObsEntryOptions(previous,options)?previous:options);
          }
          if(next.view)setView(next.view);
        }
      }catch{if(active&&!simulating)setView({status:'error'});}
      finally{
        clearTimeout(deadline);
        if(active)timer=setTimeout(()=>void run(),OBS_ENTRY_REFRESH_MS);
      }
    };
    void run();
    return ()=>{active=false;clearTimeout(timer);controller?.abort();};
  },[classId,faultPreview,legacyOpts,simulating]);
  const sample=demo===null?null:examples[demo];
  const shown:View=demo===null?view:{
    status:'visible',name:faultPreview?'1,50 m · DR':'1,00 m · 1D · FINAL',category:faultPreview?'Primera':competitionCategoryLabel(sample?.category)||'Tercera',
    trackState:demoTrack,pair:sample&&demoTrack==='active'?{...sample,key:'demo:'+demo,orderLabel:obsEntryOrderLabel(sample,'demo:'+demo)}:null,
  };
  const logo=(key:'broadcaster'|'club')=>{
    if(faultPreview&&simulating)return key==='broadcaster'?<img src="/equidate-logo.png" alt="EquiDate"/>:null;
    const path=logoEvent?obsUploadedLogoPath(logoEvent,opts[key]):'';
    const item=path?{name:obsUploadedLogoName(obsUploadedLogoFilename(opts[key])),image_url:supabase.storage.from(OBS_LOGO_BUCKET).getPublicUrl(path).data.publicUrl}
      :logos.find(x=>x.id===opts[key]);
    return item?<img src={item.image_url} referrerPolicy="no-referrer" alt={item.name}/>:null;
  };
  const controls=faultPreview&&simulating ? <form className="obs-entry-demo obs-fault-demo" onSubmit={e=>{
    e.preventDefault();
    const faults=Number(previewFaultDraft), seconds=previewTimeDraft.trim()?Number(previewTimeDraft.replace(',','.')):null;
    if(!Number.isInteger(faults)||faults<0||faults>999||(seconds!=null&&(!Number.isFinite(seconds)||seconds<0)))return;
    setPreviewSaved({faults,seconds});
  }}>
    <strong>Simulación · no guarda resultados reales</strong>
    <label>Recorrido <select value={previewRound} onChange={e=>{resetPreviewFaults();setPreviewRound(e.target.value==='2'?2:1);}}>
      <option value="1">Primero</option><option value="2">Segundo · trae 4 faltas</option>
    </select></label>
    <label>Faltas <input type="number" min="0" max="999" step="1" required value={previewFaultDraft} onChange={e=>setPreviewFaultDraft(e.target.value)}/></label>
    <label>Tiempo (TA: 65 s) <input inputMode="decimal" placeholder="Opcional" value={previewTimeDraft} onChange={e=>setPreviewTimeDraft(e.target.value)}/></label>
    <button type="submit">Guardar en simulación</button>
    <button type="button" onClick={resetPreviewFaults}>Reiniciar</button>
  </form> : canDemo&&<div className="obs-entry-demo">
    <button type="button" onClick={()=>{setDemoTrack('active');setDemo(d=>d===null?0:(d+1)%examples.length);}}>{simulating?'Simular siguiente binomio':'Simular binomio en pista'}</button>
    {simulating&&<>
      <button type="button" onClick={()=>{setDemoTrack('active');setDemo(examples.length);}}>Simular pista vacía</button>
      <button type="button" onClick={()=>setDemoTrack('maintenance')}>Simular acondicionamiento</button>
      <button type="button" onClick={()=>setDemoTrack('stopped')}>Simular prueba detenida</button>
      <button type="button" onClick={()=>{setDemoTrack('active');setDemo(null);}}>Volver al vivo</button>
    </>}
  </div>;
  const label=shown.status==='visible'?obsEntryLabels(opts,shown.name,shown.category,value=>compactCategoryList(value,catalogLabels)):null;
  const categoryText=label?.categories??'';
  const pair=shown.status==='visible'?shown.pair:null;
  const displayedFaults=simulating?previewFaults:pair?.faults??null;
  const riderCaption=pair?obsEntryRiderCaption(pair.rider,pair.orderLabel??null):'';
  const notice=shown.status==='visible'?liveTrackStateLabel(shown.trackState??'active'):'';
  return <main className={preview?'obs-entry-preview':'obs-entry-source'}>
    {controls}
    {shown.status!=='visible' && preview && <p className="obs-entry-status">{shown.status==='loading'?'Buscando binomio en pista…':shown.status==='error'?'No se pudo consultar el vivo.':'El zócalo aparece al compartir el vivo.'}</p>}
    {shown.status==='visible' && label && <div className="obs-entry-stage">
      <AnimatePresence mode="wait" initial={false}>
        {(pair||notice)&&<motion.div className={`obs-entry-band obs-entry-left${pair&&displayedFaults!=null?' obs-entry-has-faults':''}`}
          key={notice||[pair?.key,pair?.rider,pair?.horse].join('|')}
          initial={{x:reducedMotion?0:'-102%'}} animate={{x:0}} exit={{x:reducedMotion?0:'-102%'}}
          transition={{duration:reducedMotion?0:.30,ease:'easeInOut'}}>
          {logo('broadcaster')}
          {notice?<FitCopy layoutKey={notice}><strong>{notice.toLocaleUpperCase('es-AR')}</strong></FitCopy>
            :pair&&<FitCopy layoutKey={riderCaption+'|'+pair.horse}>
              <strong title={riderCaption}>{riderCaption}</strong>
              <em title={pair.horse}>{pair.horse.toLocaleUpperCase('es-AR')}</em>
            </FitCopy>}
          {pair&&displayedFaults!=null&&<div className="obs-entry-fault-slot">
            <motion.div className="obs-entry-fault-card" initial={reducedMotion?false:{x:'-100%',opacity:0}}
              animate={{x:0,opacity:1}} transition={{duration:.22,ease:'easeOut'}}>
              <span>FALTAS</span>
              <motion.strong key={displayedFaults} initial={reducedMotion?false:{opacity:.65,y:5}}
                animate={{opacity:1,y:0}} transition={{duration:.18}} aria-live="polite">{displayedFaults}</motion.strong>
            </motion.div>
          </div>}
        </motion.div>}
      </AnimatePresence>
      <div className="obs-entry-band obs-entry-right">
        <FitCopy layoutKey={label.title+'|'+categoryText}><strong title={label.title}>{label.title}</strong>{categoryText&&<small title={categoryText}>{categoryText}</small>}</FitCopy>
        {logo('club')}
      </div>
    </div>}
  </main>;
}
