import { LiveJumpOffPanel } from './LiveJumpOffPanel';
import { liveJumpOffEntries } from '../../utils/liveJumpOffEntry';
import { competitionCategoryLabel } from '../../utils/competitionCategories';
import { LiveOutcomeControl } from './LiveOutcomeControl';
import { liveStatusLabels, type LiveStatus, type LiveOutcome } from '../../utils/liveStandings';
import { LiveQualificationForm } from './LiveQualificationForm';
import { qualificationCategories } from '../../utils/liveQualificationLimits';
import { LiveTimeLimitsForm } from './LiveTimeLimitsForm';
import { liveClassHeight } from '../../utils/liveTimeLimits';
import {ManualLiveRow} from './ManualLiveRow';
import {ManualEntryForm, type LiveEntryEdit} from './ManualEntryForm';
import {type ManualEntry} from '../../utils/liveMatches';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, Copy, ExternalLink, GripVertical, Pencil, Play, Pause, Plus, Trash2 } from 'lucide-react';
import { LiveFinishControl } from './LiveFinishControl';
import { supabase } from '../../lib/supabase';
import { liveParts } from '../../utils/livePhases';
import { liveTimingCategory, type ClassCatalog } from '../../utils/competitionCatalog';
import { OBS_START_PAGE_SIZE, OBS_START_PATH, OBS_START_SIZE } from '../../utils/obsStartOrder';
import { OBS_PATH, OBS_SIZE } from '../../utils/obsLive';
import { liveEntryMatches } from '../../utils/liveEntryPosition';
import { combinedLiveKeys, moveLivePosition, orderLiveEntries } from '../../utils/liveOrder';

type Participant = {position:number; rider:string; horse:string; category?:string; club?:string|null};
type Mark = {position:number; obstacle_faults:number; time_seconds:number|null; phase2_faults:number|null; phase2_seconds:number|null};
type LiveClass = {catalog?: ClassCatalog | null; started:boolean;publicVisible:boolean;liveFormat:'double_round'|null;roundQualifiers:string[];manual?:ManualEntry[];manualTracking:{current_manual_id:string|null;no_shows:string[]}|null;combined:{entries:string[];revision:number}|null;id:string; number:string; name:string; description:string; event_date:string; versionId:string; entries:Participant[]; marks:Mark[]; tracking:{current_position:number|null; no_shows:number[]; live_order:number[]|null}|null};
export const ExternalLiveResults: React.FC<{eventId:string; eventName:string; onBack:()=>void}> = ({eventId,eventName,onBack}) => {
  const [classes,setClasses]=useState<LiveClass[]>([]);
  const [classId,setClassId]=useState('');
  const [query,setQuery]=useState('');
  const [trackStatus,setTrackStatus]=useState<{classId:string;active:boolean}|null>(null);
  const [trackBusy,setTrackBusy]=useState(false);
  const [outcomeState,setOutcomeState]=useState<{classId:string;rows:LiveOutcome[]}|null>(null);
  const [drafts,setDrafts]=useState<Record<number,{faults:string;seconds:string;secondFaults:string;secondSeconds:string}>>({});
  const [loading,setLoading]=useState(true), [busy,setBusy]=useState<number|null>(null);
  const [error,setError]=useState(''), [message,setMessage]=useState('');
  const [dragging,setDragging]=useState<string|null>(null);
  const [previewOrder,setPreviewOrder]=useState<string[]|null>(null);
  const [copiedObsUrl, setCopiedObsUrl] = useState<string | null>(null);
  const [editing,setEditing]=useState<LiveEntryEdit|'new'|null>(null);
  const tableRegion=useRef<HTMLDivElement>(null);
  const drag=useRef<{position:string;target:string;startX:number;startY:number;moved:boolean}|null>(null);
  const load=async()=>{
    const [result,sharing,rounds]=await Promise.all([supabase.functions.invoke('external-assignments',{body:{action:'live_list',eventId}}),supabase.functions.invoke('live-visibility',{body:{action:'list',eventId}}),supabase.functions.invoke('double-round',{body:{action:'list',eventId}})]);
    if(result.error || !Array.isArray(result.data?.classes) || sharing.error || !Array.isArray(sharing.data?.classes) || rounds.error || !Array.isArray(rounds.data?.classes) || !Array.isArray(rounds.data?.qualifiers)) { setError('No se pudieron cargar las pruebas. Verificá que tu acceso siga vigente.'); setLoading(false); return; }
    const visibility=new Map<string,boolean>(sharing.data.classes.map((c:{class_id:string;public_visible:boolean})=>[c.class_id,c.public_visible]));
    const formats=new Map<string,'double_round'|null>(rounds.data.classes.map((c:{id:string;live_format:'double_round'|null})=>[c.id,c.live_format]));
    const next: LiveClass[] = result.data.classes.map((c:LiveClass)=>({...c,publicVisible:visibility.get(c.id)??false,liveFormat:formats.get(c.id)??null,roundQualifiers:rounds.data.qualifiers.filter((q:{class_id:string})=>q.class_id===c.id).map((q:{entry_key:string})=>q.entry_key)}));
    setClasses(next); setLoading(false);
    return next;
  };
  useEffect(()=>{void load();},[eventId]);
  const chosen=classes.find(c=>c.id===classId);
  const started=chosen?.started===true;
  const editKey = !editing || editing === 'new' ? null
    : 'id' in editing ? `m:${editing.id}` : `p:${editing.position}`;
  const entryEditor = (key: string) => chosen && editing && editing !== 'new' && editKey === key
    ? <ManualEntryForm key={chosen.id + ':' + key} inline classId={chosen.id} eventId={eventId}
        versionId={chosen.versionId} row={editing}
        cancel={() => setEditing(current => current === editing ? null : current)}
        done={() => { setEditing(current => current === editing ? null : current); void load(); }} />
    : null;
  const currentTrackStatus=trackStatus?.classId===classId ? trackStatus : null;
  useEffect(()=>{
    if(!classId || !started) return;
    let active=true;
    void (async()=>{
      try {
        const { data,error }=await supabase.rpc('equidate_live_track_maintenance',{target_class:classId});
        if(!active) return;
        if(error || typeof data!=='boolean') throw new Error('maintenance read failed');
        setTrackStatus({classId,active:data});
      } catch {if(active) setError('No se pudo consultar el acondicionamiento de pista.');}
    })();
    return ()=>{active=false;};
  },[classId,started]);
  const toggleTrackMaintenance=async()=>{
    if(!currentTrackStatus || trackBusy) return;
    setTrackBusy(true);setError('');setMessage('');
    try {
      const { data,error }=await supabase.rpc('equidate_live_track_maintenance',{target_class:classId,new_state:!currentTrackStatus.active});
      if(error || typeof data!=='boolean') throw new Error('maintenance write failed');
      setTrackStatus({classId,active:data});
      setMessage(data?'Acondicionamiento de pista activado.':'Prueba reanudada.');
    } catch {setError('No se pudo cambiar el acondicionamiento de pista. Intentá nuevamente.');}
    finally {setTrackBusy(false);}
  };

  const outcomes=outcomeState?.classId===classId ? outcomeState.rows : [];
  const getOutcomes=async(id:string)=>{
    const {data,error}=await supabase.rpc('equidate_live_outcome',{target_class:id});
    if(error || !Array.isArray(data)) return false;
    setOutcomeState({classId:id,rows:data as LiveOutcome[]});
    return true;
  };
  useEffect(()=>{
    if (!classId||!started) return;
    let active=true;
    void supabase.rpc('equidate_live_outcome',{target_class:classId}).then(({data,error})=>{
      if (!active) return;
      if(error || !Array.isArray(data)) setError('No se pudieron consultar los estados de esta prueba.');
      else setOutcomeState({classId,rows:data as LiveOutcome[]});
    });
    return ()=>{active=false;};
  },[classId,started]);
  const saveOutcome=async(key:string,part:1|2,status:LiveStatus|null,faults:number|null)=>{
    if(!chosen||busy!==null)return false;
    setBusy(-1);setError('');setMessage('');
    try {
      const {data,error}=await supabase.rpc('equidate_live_outcome',{target_class:chosen.id,operation:'save',target_key:key,target_part:part,target_status:status,target_faults:faults});
      if(error||!Array.isArray(data))throw new Error('outcome write failed');
      setOutcomeState({classId:chosen.id,rows:data as LiveOutcome[]});
      await load();
      setMessage(status?`Resultado guardado como ${liveStatusLabels[status]}.`:'Estado especial quitado.');
      return true;
    } catch {setError('No se pudo guardar el estado. Verificá tu acceso y, si corresponde, la clasificación al desempate.');return false;}
    finally{setBusy(null);}
  };
  const statusUI=(key:string,rider:string,canEditSecond:boolean,absent:boolean)=>{
    const find=(part:1|2)=>outcomes.find(outcome=>outcome.entry_key===key&&outcome.part===part);
    const first=find(1), second=find(2);
    const disabled=busy!==null||absent||outcomeState?.classId!==classId;
    return <>
      <LiveOutcomeControl key={key+':1'} label={`Estado ${twoPhases?'del recorrido inicial':'del resultado'}: ${rider}`} value={first} disabled={disabled} save={(status,faults)=>saveOutcome(key,1,status,faults)}/>
      {!jumpOff && (canEditSecond && !first || second) && <LiveOutcomeControl key={key+':2'} label={`Estado ${jumpOff?'del desempate':isDouble?'del segundo recorrido':'de fase 2'}: ${rider}`} value={second} disabled={disabled} save={(status,faults)=>saveOutcome(key,2,status,faults)}/>}
    </>;
  };
  const removeEntry=async(row:LiveEntryEdit)=>{
    if(!chosen || busy!==null || !window.confirm(`¿Quitar a ${row.rider} y ${row.horse} del vivo? Se borrarán sus marcas provisorias.`))return;
    setBusy(-1);
    setError('');
    setMessage('');
    try {
      const manual='id' in row;
      const {data,error}=await supabase.functions.invoke('external-assignments',{body:{
        action:'live_remove_entry',eventId,classId:chosen.id,startVersionId:chosen.versionId||null,
        manualId:manual?row.id:null,position:manual?null:row.position,
      }});
      if(error||!data?.success)throw new Error();
      setEditing(null);
      if(!manual)setDrafts(current=>{
        const next={...current};
        delete next[row.position];
        return next;
      });
      await load();
      setMessage('Binomio quitado del vivo.');
    } catch {
      setError('No se pudo quitar el binomio. Intentá nuevamente.');
    } finally {
      setBusy(null);
    }
  };
  const removeButton=(row:LiveEntryEdit)=><button type="button" disabled={busy!==null}
    onClick={()=>void removeEntry(row)} aria-label={`Quitar binomio de ${row.rider}`} title="Quitar binomio del vivo"
    className="min-h-11 min-w-11 inline-flex items-center justify-center text-[#A61E4D] disabled:opacity-50">
    <Trash2 size={17}/>
  </button>;
  const [starting,setStarting]=useState(false);
  const [visibilityBusy,setVisibilityBusy]=useState(false);
  const toggleVisibility=async()=>{
    if(!chosen || visibilityBusy)return;
    const visible=!chosen.publicVisible;
    setVisibilityBusy(true);setError('');setMessage('');
    try {
      const {data,error}=await supabase.functions.invoke('live-visibility',{body:{action:'set',eventId,classId:chosen.id,visible}});
      if(error||!data?.success)throw new Error('visibility failed');
      await load();
      setMessage(visible?'Los resultados en vivo se están compartiendo.':'Los resultados en vivo dejaron de compartirse. Los datos siguen guardados.');
    } catch {setError('No se pudo cambiar la visibilidad. Verificá tu acceso e intentá nuevamente.');}
    finally {setVisibilityBusy(false);}
  };
  const startLive=async()=>{
    if(!chosen || starting)return;
    setStarting(true);setError('');setMessage('');
    try {
      let confirmedDifferences: string[] | undefined;
      while (true) {
        const { data, error } = await supabase.functions.invoke('external-assignments', {
          body: { action: 'live_start', eventId, classId: chosen.id, confirmedDifferences },
        });
        if (error) throw error;
        if (data?.success) break;
        if (!Array.isArray(data?.differences) || !data.differences.length) throw new Error('start failed');
        const categories = data.differences.join(', ');
        if (!window.confirm(`El orden de ingreso tiene categorías que no están habilitadas: ${categories}. ¿Iniciar el vivo con estas categorías?`)) return;
        confirmedDifferences = data.differences;
      }
      await load();
    } catch {setError('No se pudo iniciar la carga. Verificá tu acceso e intentá nuevamente.');}
    finally {setStarting(false);}
  };
  const setTracking=async(position:number,operation:'current'|'absent'|'restore'|'clear')=>{
    if(!chosen)return;
    setBusy(position);setError('');setMessage('');
    const {data,error}=await (operation==='clear'
      ? supabase.rpc('equidate_clear_live_current',{target_event:eventId,target_class:chosen.id,start_version:chosen.versionId,target_position:position,target_manual:null})
      : supabase.functions.invoke('external-assignments',{body:{action:'live_tracking',eventId,classId:chosen.id,startVersionId:chosen.versionId,position,operation}}));
    if(error || (operation!=='clear' && !data?.success)) setError('No se pudo actualizar el estado. Verificá tu acceso y actualizá el listado.');
    else {await load();setMessage('Estado actualizado.');}
    setBusy(null);
  };
  const setManualTracking=async(manualId:string,operation:'current'|'absent'|'restore'|'clear')=>{
    if(!chosen)return;
    setBusy(-1);setError('');setMessage('');
    const {data,error}=await (operation==='clear'
      ? supabase.rpc('equidate_clear_live_current',{target_event:eventId,target_class:chosen.id,start_version:chosen.versionId||null,target_position:null,target_manual:manualId})
      : supabase.functions.invoke('external-assignments',{body:{action:'manual_tracking',eventId,classId:chosen.id,manualId,operation}}));
    if(error || (operation!=='clear' && !data?.success))setError('No se pudo actualizar el estado. Verificá tu acceso e intentá nuevamente.');
    else {await load();setMessage('Estado actualizado.');}
    setBusy(null);
  };
  const setQualified=async(key:string,qualified:boolean)=>{
    if(!chosen)return;
    setBusy(-1);setError('');setMessage('');
    const manual=key.startsWith('m:');
    const {data,error}=await supabase.functions.invoke('double-round',{body:{action:'set',eventId,classId:chosen.id,startVersionId:manual?null:chosen.versionId,manualId:manual?key.slice(2):null,position:manual?null:Number(key.slice(2)),qualified}});
    if(error||!data?.success)setError('No se pudo actualizar la selección. Verificá tu acceso e intentá nuevamente.');
    else {await load();setMessage(qualified?(liveParts(chosen).jumpOff?'Binomio seleccionado para el desempate.':'Binomio seleccionado para el segundo recorrido.'):(liveParts(chosen).jumpOff?'Binomio quitado del desempate. Sus marcas se conservan.':'Binomio quitado del segundo recorrido. Sus marcas se conservan.'));}
    setBusy(null);
  };
  const move=async(position:string,target:string)=>{
    if(!chosen)return;
    const order=combinedLiveKeys(orderLiveEntries(chosen.entries,chosen.tracking?.live_order).map(row=>row.position), (chosen.manual??[]).map(row=>row.id),chosen.combined?.entries);
    const changed=moveLivePosition(order,position,target);
    if(changed===order)return;
    setBusy(-1);setError('');setMessage('');
    const {data,error}=await supabase.functions.invoke('external-assignments',{body:{action:'combined_reorder',eventId,classId:chosen.id,startVersionId:chosen.versionId,revision:chosen.combined?.revision??0,order:changed}});
    if(error || !data?.success) {await load();setError('No se pudo cambiar el orden. Se actualizó el listado; revisalo e intentá nuevamente.');}
    else {await load();setMessage('Orden del vivo actualizado.');}
    setBusy(null);
  };
  const changeClass=(id:string)=>{setCopiedObsUrl(null);setQuery('');setTrackStatus(null);setPreviewOrder(null);setClassId(id);setEditing(null);setDrafts({});setError('');setMessage('');};
  const change=(pos:number,key:'faults'|'seconds'|'secondFaults'|'secondSeconds',value:string,mark?:Mark)=>setDrafts(current=>({...current,[pos]:{...(current[pos] || {faults:mark?.obstacle_faults?.toString()||'0',seconds:mark?.time_seconds?.toString()||'',secondFaults:mark?.phase2_faults?.toString() ?? '',secondSeconds:mark?.phase2_seconds?.toString() ?? ''}),[key]:value}}));
  const save=async(row:Participant,mark?:Mark)=>{
    if(!chosen)return;
    const values=drafts[row.position]||{faults:mark?.obstacle_faults?.toString()||'0',seconds:mark?.time_seconds?.toString()||'',secondFaults:mark?.phase2_faults?.toString() ?? '',secondSeconds:mark?.phase2_seconds?.toString() ?? ''};
    const secondsText=values.seconds.trim().replace(',','.');
    const { jumpOff, qualifiedSecond: isDouble, twoPhases, firstTimeOptional } = liveParts(chosen);
    if (!/^\d+$/.test(values.faults) || Number(values.faults)>999 || (!(firstTimeOptional && secondsText === '') && (!/^\d+(?:\.\d{1,2})?$/.test(secondsText) || Number(secondsText)>9999999))) {setError('Ingresá faltas enteras y un tiempo válido con hasta dos decimales.');return;}
    const secondSeconds=values.secondSeconds.trim().replace(',','.');

    const qualified=chosen.roundQualifiers.includes(`p:${chosen.versionId}:${row.position}`);
    const hasSecond=!jumpOff && (isDouble?qualified:twoPhases) && (values.secondFaults.trim() !== '' || secondSeconds !== '');
    if (hasSecond && (!/^\d+$/.test(values.secondFaults) || Number(values.secondFaults)>999 || !/^\d+(?:\.\d{1,2})?$/.test(secondSeconds) || Number(secondSeconds)>9999999)) {setError('Completá faltas y tiempo válidos para la segunda fase, o dejá ambos campos vacíos.');return;}
    setError('');setMessage('');setBusy(row.position);
    const {data,error}=await supabase.functions.invoke('external-assignments',{body:{action:'live_save',eventId,classId:chosen.id,startVersionId:chosen.versionId,position:row.position,faults:Number(values.faults),seconds:secondsText === '' ? null : Number(secondsText),secondFaults:hasSecond?Number(values.secondFaults):(jumpOff||isDouble&&!qualified)?mark?.phase2_faults??null:null,secondSeconds:hasSecond?Number(secondSeconds):(jumpOff||isDouble&&!qualified)?mark?.phase2_seconds??null:null}});
    if(error || !data?.success) setError('No se pudo guardar. Verificá el acceso y actualizá si cambió el orden de ingreso.');
    else {await load();await getOutcomes(chosen.id);setDrafts(current=>{const next={...current};delete next[row.position];return next;});setMessage('Marca guardada como provisoria.');}
    setBusy(null);
  };
  const saveJumpOff=async(key:string,secondFaults:number,secondSeconds:number)=>{
    if(!chosen || busy!==null || !liveParts(chosen).jumpOff) return false;
    setBusy(-1);setError('');setMessage('');
    try {
      // Re-read the initial mark and checkbox before sending both parts to the existing endpoint.
      const [recent, latestOutcomes] = await Promise.all([
        load(),
        supabase.rpc('equidate_live_outcome',{target_class:chosen.id}),
      ]);
      const fresh=recent?.find(row=>row.id===chosen.id && row.versionId===chosen.versionId && row.started);
      const pair=fresh && liveParts(fresh).jumpOff ? liveJumpOffEntries(fresh,[key])[0] : null;
      if (!pair?.completedFirst || !pair.mark || pair.absent || latestOutcomes.error || !Array.isArray(latestOutcomes.data)
          || (latestOutcomes.data as LiveOutcome[]).some(outcome=>outcome.entry_key===key&&outcome.part===1)) {
        setError('El binomio debe seguir en el desempate y tener un recorrido inicial válido guardado.');
        return false;
      }
      const target=key.startsWith('m:') ? {action:'manual_result_save',manualId:key.slice(2)} : {action:'live_save',position:Number(key.slice(2))};
      const {data,error}=await supabase.functions.invoke('external-assignments',{body:{
        ...target,eventId,classId:chosen.id,startVersionId:chosen.versionId,
        faults:pair.mark.obstacle_faults,seconds:pair.mark.time_seconds,secondFaults,secondSeconds,
      }});
      if(error || !data?.success) throw new Error('jump-off save failed');
      await Promise.all([load(), getOutcomes(chosen.id)]);
      setMessage('Desempate guardado como provisorio.');
      return true;
    } catch {
      setError('No se pudo guardar el desempate. Verificá tu acceso e intentá nuevamente.');
      return false;
    } finally { setBusy(null); }
  };
  const liveActionButton='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 py-2 text-center text-sm font-bold text-white disabled:opacity-50';
  const liveBlueButton=liveActionButton+' bg-[#123E59] hover:bg-[#0d324a]';
  const input='w-full h-10 px-2 border border-neutral-300 rounded-lg text-sm bg-white';
  const ordered=chosen ? combinedLiveKeys(orderLiveEntries(chosen.entries,chosen.tracking?.live_order).map(x=>x.position),(chosen.manual??[]).map(x=>x.id),previewOrder ?? chosen.combined?.entries) : [];
  const filtered=query.trim()!=='';
  const visibleKeys=filtered && chosen ? ordered.filter(key=>{
    const manual=key.startsWith('m:');
    if(manual){
      const row=chosen.manual?.find(item=>`m:${item.id}`===key);
      return row && liveEntryMatches(query,row.rider,row.horse,row.entry_label??String(row.position??''));
    }
    const row=chosen.entries.find(item=>`p:${item.position}`===key);
    return row && liveEntryMatches(query,row.rider,row.horse,String(row.position));
  }) : ordered;
  const dragButton=(key:string,rider:string,index:number)=><button type="button" disabled={busy!==null||filtered} aria-label={`Arrastrar a ${rider}; también podés usar las flechas arriba y abajo`} title={filtered?'Limpiá la búsqueda para reordenar':'Arrastrar para cambiar el orden'} className="min-w-11 min-h-11 inline-flex items-center justify-center text-[#123E59] cursor-grab active:cursor-grabbing touch-none select-none disabled:opacity-50"
    onPointerDown={e=>{if(busy!==null)return; tableRegion.current?.setPointerCapture(e.pointerId); drag.current={position:key,target:key,startX:e.clientX,startY:e.clientY,moved:false};}}
    onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();const target=ordered[index+(e.key==='ArrowUp'?-1:1)];if(target)void move(key,target);}}}><GripVertical aria-hidden="true" size={20}/></button>;
  const { jumpOff, qualifiedSecond: isDouble, twoPhases, firstTimeOptional } = liveParts(chosen ?? {});
  const inlineSecond = twoPhases && !jumpOff;
  const qualifierBox=(key:string,checked:boolean,rider:string)=><label className="flex items-center gap-2 mt-2 text-xs font-semibold text-[#123E59]"><input type="checkbox" checked={checked} disabled={busy!==null} onChange={e=>void setQualified(key,e.target.checked)} aria-label={`${jumpOff?'Pasa al desempate':'Pasa al segundo recorrido'}: ${rider}`} className="h-4 w-4 accent-[#A61E4D]"/>{jumpOff?'Pasa al desempate':'Pasa al segundo recorrido'}</label>;
  return <section className="equidate-container py-6 sm:py-8 space-y-5">
    <button onClick={onBack} className="inline-flex items-center gap-2 text-sm font-semibold text-[#123E59] min-h-11"><ArrowLeft size={18}/>Volver al concurso</button>
    <h1 className="text-2xl font-display font-black text-[#123E59]">Resultados en vivo</h1>
    <p className="text-sm text-neutral-600 break-words">{eventName} · Las marcas se publican como provisorias.</p>
    {loading ? <p>Cargando pruebas…</p> : <>
      <label className="block text-sm font-bold max-w-xl">Prueba<select className={input+' mt-1 max-w-full'} value={classId} disabled={trackBusy} onChange={e=>changeClass(e.target.value)}><option value="">Elegí una prueba</option>{classes.map(c=><option key={c.id} value={c.id}>{c.event_date.split('-').reverse().join('/')} · Prueba {c.number} — {c.name}</option>)}</select></label>
      {chosen && <details key={chosen.id + ':obs'} className="group rounded-xl border border-neutral-200 bg-white">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 font-bold text-[#123E59] [&::-webkit-details-marker]:hidden">
          Transmisión para OBS
          <ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid gap-3 border-t border-neutral-200 p-3">
          {[
            { title:'Orden de ingreso', path:OBS_START_PATH, size:OBS_START_SIZE, preview:'Ver orden de ingreso', hint:`Muestra el orden publicado de a ${OBS_START_PAGE_SIZE}, aunque el vivo todavía no haya empezado.` },
            { title:'Resultados en vivo', path:OBS_PATH, size:OBS_SIZE, preview:'Ver marcador', hint:'Se muestra mientras el vivo está compartido. Aumentá la altura si hay más categorías.' },
          ].map(({title,path,size,preview,hint}) => {
            const url = new URL(path + chosen.id, window.location.origin);
            return <section key={path} aria-label={title} className="rounded-lg border border-neutral-200 p-3">
              <h2 className="text-sm font-bold text-[#123E59]">{title}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#123E59] px-3 text-sm font-bold text-[#123E59] hover:bg-slate-50" onClick={async () => {
                  setCopiedObsUrl(null);
                  try {
                    await navigator.clipboard.writeText(url.href);
                    setCopiedObsUrl(url.href);
                  } catch {
                    window.prompt('Copiá este enlace para OBS', url.href);
                  }
                }}><Copy size={16} aria-hidden="true"/>Copiar enlace</button>
                <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#123E59] px-3 text-sm font-bold text-white hover:bg-[#0d324a]"
                  onClick={() => window.open(url.href + '?vista', '_blank', 'noopener,noreferrer')}>
                  <ExternalLink size={16} aria-hidden="true"/>{preview}
                </button>
                <span className="text-xs font-semibold text-green-700" role="status">{copiedObsUrl === url.href ? 'Enlace copiado' : ''}</span>
              </div>
              <p className="mt-2 text-xs text-neutral-600">Fuente de navegador: {size.width} × {size.height} px. {hint}</p>
            </section>;
          })}
        </div>
      </details>}
      {!classes.length && <p className="text-sm text-neutral-600">No hay pruebas con orden de ingreso publicado.</p>}
      {chosen && !chosen.started && <div className="bg-white border border-neutral-200/80 rounded-2xl p-4 shadow-xs"><button type="button" disabled={starting} onClick={()=>void startLive()} className="inline-flex items-center gap-2 bg-[#A61E4D] text-white px-4 min-h-11 rounded-lg font-bold disabled:opacity-50"><Play size={18}/>{starting?'Iniciando…':'Iniciar carga de resultados en vivo'}</button></div>}
      {chosen && chosen.started && <div className="bg-white border border-neutral-200/80 rounded-2xl p-4 shadow-xs min-w-0">
        <div className="mb-4">
          <div className="flex flex-wrap items-stretch gap-2" role="group" aria-label="Controles de la prueba">
            <button type="button" disabled={visibilityBusy} onClick={()=>void toggleVisibility()} className={chosen.publicVisible ? liveActionButton+' bg-[#A61E4D] hover:bg-[#85163c]' : liveBlueButton}>
              {visibilityBusy?'Guardando…':chosen.publicVisible?'Dejar de compartir resultados en vivo':'Volver a compartir resultados en vivo'}
            </button>
            <button type="button" disabled={!currentTrackStatus || trackBusy} onClick={()=>void toggleTrackMaintenance()} className={liveBlueButton}>
              {currentTrackStatus?.active ? <Play size={16} className="shrink-0" aria-hidden="true" /> : <Pause size={16} className="shrink-0" aria-hidden="true" />}
              {currentTrackStatus?.active ? 'Reanudar prueba' : 'Acondicionamiento de pista'}
            </button>
            <LiveFinishControl key={chosen.id} eventId={eventId} classId={chosen.id} toolbarButtonClass={liveBlueButton}/>
          </div>
          <p className="mt-2 text-sm text-neutral-600">{chosen.publicVisible?'Los resultados en vivo son visibles en el sitio público.':'Los resultados en vivo no se comparten. Los datos siguen guardados.'}</p>
          {currentTrackStatus?.active && <p role="status" className="text-sm font-semibold text-[#A61E4D]">Acondicionamiento activo</p>}
        </div>
        <LiveTimeLimitsForm key={chosen.id} eventId={eventId} classId={chosen.id}
          height={chosen.catalog?.heightCm ?? liveClassHeight(chosen.name, chosen.description)}
          secondHeight={chosen.catalog?.secondHeightCm ?? undefined}
          categories={[...chosen.entries, ...(chosen.manual ?? [])].map(row => liveTimingCategory(chosen.catalog, row.category))}
          firstLabel={jumpOff ? 'Recorrido inicial' : isDouble ? 'Recorrido 1' : twoPhases ? 'Fase 1' : 'Prueba'}
          secondLabel={jumpOff ? 'Desempate' : isDouble ? 'Recorrido 2' : twoPhases ? 'Fase 2' : undefined} />
        <LiveQualificationForm key={chosen.id + ':qualifiers'} eventId={eventId} classId={chosen.id}
          categories={qualificationCategories(chosen.catalog, [...chosen.entries, ...(chosen.manual ?? [])].map(row => row.category))} />
        <div className="flex justify-end mb-4"><button type="button" className="inline-flex items-center gap-2 min-h-11 px-4 rounded-lg bg-[#A61E4D] text-white text-sm font-bold hover:bg-[#85163c]" onClick={()=>setEditing(editing==='new'?null:'new')}><Plus size={18} aria-hidden="true"/>Agregar binomio</button></div>
        {editing==='new' && <ManualEntryForm
          key={chosen.id + ':new'} classId={chosen.id} eventId={eventId} versionId={chosen.versionId}
          cancel={()=>setEditing(current=>current==='new'?null:current)}
          done={()=>{setEditing(current=>current==='new'?null:current);void load();}}
        />}
        <h2 className="font-bold text-[#123E59]">Orden de ingreso</h2>
        <p className="text-xs text-neutral-500 mt-1 mb-4">Arrastrá el ícono para cambiar el orden del vivo. Las marcas sin categoría aparecen en Resultados pendientes.</p>
        <label className="block text-sm font-bold max-w-xl my-3">
          Buscar binomio
          <input type="search" placeholder="Jinete, caballo o número de ingreso" className={input+' mt-1'} value={query}
            disabled={busy!==null || dragging!==null} onChange={e=>setQuery(e.target.value)}/>
        </label>
        {filtered && !visibleKeys.length && <p role="status" className="mb-3 text-sm text-neutral-600">No se encontraron binomios.</p>}
        <div className="overflow-x-hidden md:overflow-auto md:max-h-[70vh] border border-neutral-200 rounded-xl" role="region" aria-label="Tabla de carga de resultados" tabIndex={0}
          onPointerMove={e=>{const d=drag.current;if(!d||!chosen)return;if(Math.hypot(e.clientX-d.startX,e.clientY-d.startY)>5){d.moved=true;setDragging(d.position);} if(!d.moved)return;const el=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-live-key]');const target=el?.getAttribute('data-live-key');if(target && target!==d.position && target!==d.target){d.target=target;setPreviewOrder(current=>moveLivePosition(current ?? ordered,d.position,target));}}}
          onPointerUp={e=>{const d=drag.current;drag.current=null;setDragging(null);if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);if(d?.moved && d.target!==d.position)void move(d.position,d.target).finally(()=>setPreviewOrder(null));else setPreviewOrder(null);}}
          onPointerCancel={()=>{drag.current=null;setDragging(null);setPreviewOrder(null);}} ref={tableRegion}>
          <table className="block w-full md:table md:min-w-[780px] text-sm text-left md:border-separate md:border-spacing-0">
            <thead className="hidden md:table-header-group md:sticky md:top-0 md:z-10 bg-[#123E59] text-white">
              <tr><th rowSpan={2} scope="col" className="p-3">Orden / binomio</th><th colSpan={2} scope="colgroup" className="p-2 text-center border-l border-white/20">{jumpOff?'Recorrido':isDouble?'Recorrido 1':twoPhases?'Fase 1':'Resultado'}</th>{inlineSecond && <th colSpan={2} scope="colgroup" className="p-2 text-center border-l border-white/20">{jumpOff?'Desempate':isDouble?'Recorrido 2':'Fase 2'}</th>}<th rowSpan={2} scope="col" className="p-3">Acción</th></tr>
              <tr><th scope="col" className="px-3 pb-2 border-l border-white/20">Faltas</th><th scope="col" className="px-3 pb-2">Tiempo (seg.)</th>{inlineSecond&&<><th scope="col" className="px-3 pb-2 border-l border-white/20">Faltas</th><th scope="col" className="px-3 pb-2">Tiempo (seg.)</th></>}</tr>
            </thead>
            <tbody className="block divide-y divide-neutral-200 md:table-row-group md:divide-y-0">{visibleKeys.map((key,index)=>{
              if(key.startsWith('m:')) {const row=(chosen.manual??[]).find(m=>`m:${m.id}`===key);const qualified=chosen.roundQualifiers.includes(key);return row ? <ManualLiveRow key={key} row={row} statusControl={statusUI(key,row.rider,twoPhases&&(!isDouble||qualified)&&row.obstacle_faults!=null,chosen.manualTracking?.no_shows?.includes(row.id)??false)} hasOutcome={outcomes.some(o=>o.entry_key===key&&o.part===1)} eventId={eventId} classId={chosen.id} versionId={chosen.versionId??''} twoPhases={inlineSecond} firstTimeOptional={firstTimeOptional} doubleRound={isDouble} jumpOff={jumpOff} secondEnabled={!jumpOff&&(!isDouble||qualified)} qualifierControl={isDouble?qualifierBox(key,qualified,row.rider):null} dragHandle={dragButton(key,row.rider,index)} dragging={dragging===key} current={chosen.manualTracking?.current_manual_id===row.id} absent={chosen.manualTracking?.no_shows?.includes(row.id)??false} disabled={busy!==null} onEdit={()=>setEditing(row)} editor={entryEditor(key)} removeControl={removeButton(row)} onTracking={action=>void setManualTracking(row.id,action)} onSaved={()=>{void load();void getOutcomes(chosen.id);setMessage('Marca guardada como provisoria.');}} /> : null;}
              const row=chosen.entries.find(item=>`p:${item.position}`===key); if(!row)return null;
              const mark=chosen.marks.find(m=>m.position===row.position);
              const draft=drafts[row.position]||{faults:mark?.obstacle_faults?.toString()||'0',seconds:mark?.time_seconds?.toString()||'',secondFaults:mark?.phase2_faults?.toString() ?? '',secondSeconds:mark?.phase2_seconds?.toString() ?? ''};
              const isCurrent=chosen.tracking?.current_position===row.position;
              const isAbsent=chosen.tracking?.no_shows?.includes(row.position);
              const qualified=chosen.roundQualifiers.includes(`p:${chosen.versionId}:${row.position}`);
              return <tr key={key} data-live-key={key} className={'grid grid-cols-2 gap-x-2.5 gap-y-2.5 p-3 md:table-row md:p-0 transition-colors '+(isCurrent?'bg-rose-50 ':'bg-white ')+(dragging===key?'opacity-60 outline-2 outline-[#A61E4D]':'')}>
                <td className="col-span-2 block p-0 md:table-cell md:p-2 md:border-t md:border-neutral-200 md:min-w-72 min-w-0"><div className="flex items-start gap-1">
                  {dragButton(key,row.rider,index)}
                  {removeButton(row)}
                  <button type="button" disabled={busy!==null} onClick={()=>setEditing(row)}
                    aria-label={`Editar binomio de ${row.rider}`} title="Editar binomio"
                    className="min-h-11 min-w-11 inline-flex items-center justify-center text-[#123E59] disabled:opacity-50">
                    <Pencil size={17}/>
                  </button>
                  <div className="min-w-0 flex-1"><span className="font-bold text-[#123E59] break-words">({row.position}) {row.rider}</span><span className="block text-neutral-600 break-words">{row.horse}{row.category?' · '+competitionCategoryLabel(row.category):' · Sin categoría'}</span>{row.club?.trim() && <span className="block text-xs text-neutral-600 break-words">{row.club.trim()}</span>}{entryEditor(key)}<span className="block mt-1 text-xs font-bold text-[#A61E4D]">{isAbsent?'No se presentó':mark?'Resultado cargado':outcomes.some(o=>o.entry_key===key&&o.part===1)?'Estado guardado':'Sin resultado'}</span><div className="flex flex-wrap gap-3 mt-1"><label className="inline-flex min-h-9 items-center gap-2 text-xs font-bold text-[#123E59] has-[:disabled]:opacity-50"><input type="checkbox" checked={isCurrent} disabled={busy!==null||!!isAbsent} onChange={e=>void setTracking(row.position,e.target.checked?'current':'clear')} aria-label={`En pista: ${row.rider}`} className="size-4 accent-[#A61E4D]"/>En pista</label>{!mark&&!outcomes.some(o=>o.entry_key===key&&o.part===1)&&<button disabled={busy!==null} onClick={()=>void setTracking(row.position,isAbsent?'restore':'absent')} className="text-xs font-bold text-[#123E59] underline disabled:opacity-50 min-h-9">{isAbsent?'Volver a pendiente':'No se presentó'}</button>}</div>{isDouble&&qualifierBox(key,qualified,row.rider)}{statusUI(key,row.rider,twoPhases&&(!isDouble||qualified)&&mark?.obstacle_faults!=null,!!isAbsent)}</div>
                </div></td>
                <td className="block p-0 md:table-cell md:p-2 md:border-t md:border-neutral-200 md:min-w-24 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{jumpOff?'Recorrido · Faltas':isDouble?'Recorrido 1 · Faltas':twoPhases?'Fase 1 · Faltas':'Faltas'}</span><input aria-label={`Faltas ${twoPhases?'fase 1 ':''}de ${row.rider}`} className={input} inputMode="numeric" value={draft.faults} onChange={e=>change(row.position,'faults',e.target.value,mark)}/></td>
                <td className="block p-0 md:table-cell md:p-2 md:border-t md:border-neutral-200 md:min-w-28 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{jumpOff?'Recorrido · Tiempo (seg.)':isDouble?'Recorrido 1 · Tiempo (seg.)':twoPhases?'Fase 1 · Tiempo (seg.)':'Tiempo (seg.)'}</span><input aria-label={`Tiempo ${twoPhases?'fase 1 ':''}de ${row.rider}`} className={input} inputMode="decimal" placeholder={firstTimeOptional ? 'Opcional' : undefined} value={draft.seconds} onChange={e=>change(row.position,'seconds',e.target.value,mark)}/></td>
                {inlineSecond&&( !isDouble||qualified ? <><td className="block p-0 md:table-cell md:p-2 md:border-t md:border-neutral-200 md:min-w-24 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{jumpOff?'Desempate · Faltas':isDouble?'Recorrido 2 · Faltas':'Fase 2 · Faltas'}</span><input aria-label={`Faltas fase 2 de ${row.rider}`} className={input} inputMode="numeric" value={draft.secondFaults} onChange={e=>change(row.position,'secondFaults',e.target.value,mark)}/></td><td className="block p-0 md:table-cell md:p-2 md:border-t md:border-neutral-200 md:min-w-28 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{jumpOff?'Desempate · Tiempo (seg.)':isDouble?'Recorrido 2 · Tiempo (seg.)':'Fase 2 · Tiempo (seg.)'}</span><input aria-label={`Tiempo fase 2 de ${row.rider}`} className={input} inputMode="decimal" value={draft.secondSeconds} onChange={e=>change(row.position,'secondSeconds',e.target.value,mark)}/></td></> : <><td className="hidden md:table-cell md:border-t md:border-neutral-200"/><td className="hidden md:table-cell md:border-t md:border-neutral-200"/></>)}
                <td className="col-span-2 block p-0 md:table-cell md:p-2 md:border-t md:border-neutral-200"><button disabled={busy!==null||isAbsent} onClick={()=>void save(row,mark)} className="w-full md:w-auto bg-[#123E59] text-white px-4 h-10 rounded-lg text-sm font-bold disabled:opacity-50">{busy===row.position?'Guardando…':mark?'Corregir':'Guardar'}</button></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {jumpOff && <LiveJumpOffPanel key={chosen.id} rows={liveJumpOffEntries(chosen,ordered)}
          busy={busy!==null || outcomeState?.classId!==classId}
          blocked={key=>outcomes.some(o=>o.entry_key===key&&o.part===1)}
          status={row=>!row.absent && row.completedFirst && !outcomes.some(o=>o.entry_key===row.key&&o.part===1) &&
            <LiveOutcomeControl label={`Estado del desempate: ${row.rider}`}
              value={outcomes.find(o=>o.entry_key===row.key&&o.part===2)}
              disabled={busy!==null || outcomeState?.classId!==classId}
              save={(status,faults)=>saveOutcome(row.key,2,status,faults)}/>}
          save={saveJumpOff}/>}
      </div>}
    </>}
    {error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}{message&&<p role="status" className="text-green-700 text-sm">{message}</p>}
  </section>;
};
