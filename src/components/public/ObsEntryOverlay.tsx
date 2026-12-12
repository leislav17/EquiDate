import { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { competitionCategoryLabel } from '../../utils/competitionCategories';
import { publicLiveRiderName } from '../../utils/publicLiveNames';
import { isObsEntryLogo, obsEntryActivePair, obsEntryLabels, OBS_ENTRY_REFRESH_MS, readObsEntryOptions, type ObsEntryLogo, type ObsEntryPair } from '../../utils/obsEntry';
import './obsEntry.css';

type View = { status:'loading'|'hidden'|'error' } | { status:'visible'; name:string; pair:ObsEntryPair };
const TEST_PROJECT='https://slophgtrynlfesjonbzf.supabase.co';
const examples:ObsEntryPair[]=[
  {rider:'Lucía Vulcano',horse:'La Corina Maximus',category:'Tercera'},
  {rider:'Martina del Valle Rodríguez',horse:'Solaguayre Amanecer',category:'3MN'},
];

async function readEntry(classId:string,signal:AbortSignal):Promise<View> {
  const [cls,snap,share,official,pdf,maintenance]=await Promise.all([
    supabase.from('competition_classes').select('name').eq('id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_start_snapshots').select('version_id,entries,finished_at').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('live_result_starts').select('public_visible').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('result_lists').select('version_id').eq('class_id',classId).abortSignal(signal).maybeSingle(),
    supabase.from('documents').select('id').eq('class_id',classId).eq('type','RESULT').limit(1).abortSignal(signal),
    supabase.from('live_track_maintenance').select('class_id').eq('class_id',classId).abortSignal(signal).maybeSingle(),
  ]);
  if([cls,snap,share,official,pdf,maintenance].some(r=>r.error)) return {status:'error'};
  if(!cls.data||!snap.data||share.data?.public_visible!==true||snap.data.finished_at||official.data||pdf.data?.length||maintenance.data) return {status:'hidden'};
  const versionId=snap.data.version_id;
  const [tracking,manualTracking]=await Promise.all([
    versionId ? supabase.from('live_tracking').select('current_position,no_shows').eq('class_id',classId).eq('start_version_id',versionId).abortSignal(signal).maybeSingle() : {data:null,error:null},
    supabase.from('manual_live_tracking').select('current_manual_id,no_shows').eq('class_id',classId).abortSignal(signal).maybeSingle(),
  ]);
  if(tracking.error||manualTracking.error) return {status:'error'};
  const mid=manualTracking.data?.current_manual_id;
  const manual=mid ? await supabase.from('manual_live_entries').select('id,rider,horse,category').eq('class_id',classId).eq('id',mid).abortSignal(signal).maybeSingle() : {data:null,error:null};
  if(manual.error) return {status:'error'};
  const entries=Array.isArray(snap.data.entries)?snap.data.entries as (ObsEntryPair&{position:number})[]:[];
  const pair=obsEntryActivePair(entries, manual.data?[manual.data]:[], tracking.data, manualTracking.data);
  return pair ? {status:'visible', name:cls.data.name, pair} : {status:'hidden'};
}

export function ObsEntryOverlay({classId,preview}: {classId:string|null;preview:boolean}) {
  const [opts]=useState(()=>readObsEntryOptions(new URLSearchParams(window.location.search)));
  const canDemo=preview && import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/,'')===TEST_PROJECT;
  const [demo,setDemo]=useState<number|null>(()=>canDemo&&new URLSearchParams(window.location.search).has('simular')?0:null);
  const simulating=demo!==null;
  const [view,setView]=useState<View>({status:'loading'});
  const [logos,setLogos]=useState<ObsEntryLogo[]>([]);
  useEffect(()=>{
    const ids=[opts.broadcaster,opts.club].filter(Boolean);
    if(!ids.length||!isSupabaseConfigured())return;
    const controller=new AbortController();
    void supabase.from('sponsors').select('id,name,image_url').eq('active',true).in('id',ids)
      .abortSignal(controller.signal).then(({data})=>{
        if(!controller.signal.aborted)setLogos((data??[]).filter(isObsEntryLogo));
      });
    return ()=>controller.abort();
  },[opts]);
  useEffect(()=>{
    if(simulating)return;
    if(!classId||!isSupabaseConfigured()){setView({status:'error'});return;}
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    let controller:AbortController|undefined;
    const run=async()=>{
      controller=new AbortController();
      const deadline=setTimeout(()=>controller?.abort(),7000);
      try{const next=await readEntry(classId,controller.signal);if(active)setView(next);}
      catch{if(active)setView({status:'error'});}
      finally{
        clearTimeout(deadline);
        if(active)timer=setTimeout(()=>void run(),OBS_ENTRY_REFRESH_MS);
      }
    };
    void run();
    return ()=>{active=false;clearTimeout(timer);controller?.abort();};
  },[classId,simulating]);
  const shown:View=demo===null?view:(examples[demo]?{status:'visible',name:'1,00 m · 1D · FINAL',pair:examples[demo]}:{status:'hidden'});
  const logo=(key:'broadcaster'|'club')=>{
    const item=logos.find(x=>x.id===opts[key]);
    return item?<img src={item.image_url} referrerPolicy="no-referrer" alt={item.name}/>:null;
  };
  const controls=canDemo&&<div className="obs-entry-demo">
    <button type="button" onClick={()=>setDemo(d=>d===null?0:(d+1)%examples.length)}>{simulating?'Simular siguiente binomio':'Simular binomio en pista'}</button>
    {simulating&&<><button type="button" onClick={()=>setDemo(examples.length)}>Simular pista vacía</button><button type="button" onClick={()=>setDemo(null)}>Volver al vivo</button></>}
  </div>;
  const label=shown.status==='visible'?obsEntryLabels(opts,shown.name,competitionCategoryLabel(shown.pair.category)):null;
  return <main className={preview?'obs-entry-preview':'obs-entry-source'}>
    {controls}
    {shown.status!=='visible' && preview && <p className="obs-entry-status">{shown.status==='loading'?'Buscando binomio en pista…':shown.status==='error'?'No se pudo consultar el vivo.':'El zócalo aparece cuando hay un binomio en pista y se comparte el vivo.'}</p>}
    {shown.status==='visible' && label && <div className="obs-entry-stage">
      <div className="obs-entry-band obs-entry-left">
        {logo('broadcaster')}
        <div className="obs-entry-copy">
          <strong title={shown.pair.rider}>{publicLiveRiderName(shown.pair.rider).toLocaleUpperCase('es-AR')}</strong>
          <em title={shown.pair.horse}>{shown.pair.horse.toLocaleUpperCase('es-AR')}</em>
        </div>
      </div>
      <div className="obs-entry-band obs-entry-right">
        <div className="obs-entry-copy"><strong title={label.title}>{label.title}</strong>{label.categories&&<small title={label.categories}>{label.categories}</small>}</div>
        {logo('club')}
      </div>
    </div>}
  </main>;
}
