import { LiveResultsView } from '../public/LiveResultsView';
import { LiveMetricHeading, LiveStageHeading } from '../LiveMetricHeading';
import { CompactLabel, useCompetitionLabels } from '../CompetitionLabels';
import { DoubleRoundCut } from './DoubleRoundCut';
import { obsEntryCategoryHint } from '../../utils/obsEntry';
import { isLiveTrackState, liveTrackStateLabel, type LiveTrackState } from '../../utils/liveTrackState';
import { ObsEventLogoControls } from './ObsEventLogoControls';
import { ObsEntryControls } from './ObsEntryControls';
import { LiveJumpOffPanel } from './LiveJumpOffPanel';
import { ChampionshipPlateControls, useLiveChampionship } from './LiveChampionshipControls';
import { liveJumpOffEntries } from '../../utils/liveJumpOffEntry';
import { LiveOutcomeControl, phaseWrite, type PhaseWrite, type MarkDraft, type OutcomeChoice } from './LiveOutcomeControl';
import { liveStandings, type LiveOutcome, type StandingsEntry } from '../../utils/liveStandings';
import { LiveQualificationForm } from './LiveQualificationForm';
import { qualificationCategories } from '../../utils/liveQualificationLimits';
import { LiveTimeLimitsForm } from './LiveTimeLimitsForm';
import { liveClassHeight, type LiveTimeLimits } from '../../utils/liveTimeLimits';
import {LiveRosterSuggestion, useLiveRosterSuggestions} from './LiveRosterSuggestion';
import {LiveEntryImport} from './LiveEntryImport';
import {ManualLiveRow} from './ManualLiveRow';
import {ManualEntryForm, type LiveEntryEdit} from './ManualEntryForm';
import {type ManualEntry} from '../../utils/liveMatches';
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ChevronDown, Copy, ExternalLink, FileUp, GripVertical, RefreshCw, Image as ImageIcon, Pencil, Play, Pause, Plus, Trash2 } from 'lucide-react';
import { LiveFinishControl } from './LiveFinishControl';
import { supabase } from '../../lib/supabase';
import { liveParts } from '../../utils/livePhases';
import { liveTimingCategory, type ClassCatalog } from '../../utils/competitionCatalog';
import { OBS_FULL_RESULTS_PATH, OBS_START_SIZE } from '../../utils/obsStartOrder';
import { OBS_JUMP_OFF_SIZE, OBS_PATH, OBS_SIZE } from '../../utils/obsLive';
import { liveEntryMatches } from '../../utils/liveEntryPosition';
import { combinedLiveKeys, mergeSecondRoundOrder, moveLivePosition, orderLiveEntries } from '../../utils/liveOrder';

type Participant = {position:number; entry_label?:string|null; rider:string; horse:string; category?:string; club?:string|null};
type Mark = {position:number; obstacle_faults:number; time_seconds:number|null; phase2_faults:number|null; phase2_seconds:number|null};
type LiveClass = {catalog?: ClassCatalog | null; started:boolean;publicVisible:boolean;liveFormat:'double_round'|null;roundQualifiers:string[];manual?:ManualEntry[];manualTracking:{current_manual_id:string|null;no_shows:string[]}|null;combined:{entries:string[];revision:number}|null;id:string; number:string; name:string; description:string; event_date:string; versionId:string; entries:Participant[]; marks:Mark[]; tracking:{current_position:number|null; no_shows:number[]; live_order:number[]|null}|null};
const desktopPreviewQuery = '(min-width: 1280px) and (hover: hover) and (pointer: fine)';
const isDesktopPreview = () => window.matchMedia(desktopPreviewQuery).matches;
function subscribeDesktopPreview(change: () => void) {
  const query = window.matchMedia(desktopPreviewQuery);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}

export const ExternalLiveResults: React.FC<{eventId:string; eventName:string; onBack:()=>void}> = ({eventId,eventName,onBack}) => {
  const labels=useCompetitionLabels();
  const showDesktopPreview=useSyncExternalStore(subscribeDesktopPreview,isDesktopPreview,()=>false);
  const [classes,setClasses]=useState<LiveClass[]>([]);
  const [obsLogoScreen,setObsLogoScreen]=useState(false);
  const [obsLogoVisited,setObsLogoVisited]=useState(false);
  const obsLogoHeading=useRef<HTMLHeadingElement>(null);
  const obsLogoButton=useRef<HTMLButtonElement>(null);
  const liveScroll=useRef(0);
  useEffect(()=>{
    if(!obsLogoVisited)return;
    if(obsLogoScreen){
      window.scrollTo(0,0);
      obsLogoHeading.current?.focus({preventScroll:true});
    }else{
      window.scrollTo(0,liveScroll.current);
      obsLogoButton.current?.focus({preventScroll:true});
    }
  },[obsLogoScreen,obsLogoVisited]);
  const [classId,setClassId]=useState('');
  const [query,setQuery]=useState('');
  const [statusDrafts, setStatusDrafts] = useState<Record<string, OutcomeChoice>>({});
  const [trackStatus,setTrackStatus]=useState<{classId:string;state:LiveTrackState}|null>(null);
  const [trackBusy,setTrackBusy]=useState(false);
  const [outcomeState,setOutcomeState]=useState<{classId:string;rows:LiveOutcome[]}|null>(null);
  const [drafts,setDrafts]=useState<Record<number,{faults:string;seconds:string;secondFaults:string;secondSeconds:string}>>({});
  const [loading,setLoading]=useState(true), [busy,setBusy]=useState<number|null>(null);
  const [error,setError]=useState(''), [message,setMessage]=useState('');
  const [dragging,setDragging]=useState<string|null>(null);
  const [previewOrder,setPreviewOrder]=useState<string[]|null>(null);
  const [copiedObsUrl, setCopiedObsUrl] = useState<string | null>(null);
  const [editing,setEditing]=useState<LiveEntryEdit|'new'|null>(null);
  const [importOpen,setImportOpen]=useState(false);
  const tableRegion=useRef<HTMLDivElement>(null);
  const drag=useRef<{position:string;target:string;startX:number;startY:number;moved:boolean}|null>(null);
  const loadGeneration=useRef(0);
  const readClasses=useCallback(async(signal?:AbortSignal,onlyClassId?:string)=>{
    const scope=onlyClassId?{classId:onlyClassId}:{};
    const [result,sharing,rounds]=await Promise.all([supabase.functions.invoke('external-assignments',{body:{action:'live_list',eventId,...scope},signal}),supabase.functions.invoke('live-visibility',{body:{action:'list',eventId,...scope},signal}),supabase.functions.invoke('double-round',{body:{action:'list',eventId,...scope},signal})]);
    if(result.error || !Array.isArray(result.data?.classes) || sharing.error || !Array.isArray(sharing.data?.classes) || rounds.error || !Array.isArray(rounds.data?.classes) || !Array.isArray(rounds.data?.qualifiers)) return null;
    const visibility=new Map<string,boolean>(sharing.data.classes.map((c:{class_id:string;public_visible:boolean})=>[c.class_id,c.public_visible]));
    const formats=new Map<string,'double_round'|null>(rounds.data.classes.map((c:{id:string;live_format:'double_round'|null})=>[c.id,c.live_format]));
    const next: LiveClass[] = result.data.classes.map((c:LiveClass)=>({...c,publicVisible:visibility.get(c.id)??false,liveFormat:formats.get(c.id)??null,roundQualifiers:rounds.data.qualifiers.filter((q:{class_id:string})=>q.class_id===c.id).map((q:{entry_key:string})=>q.entry_key)}));
    return next;
  },[eventId]);
  const load=async()=>{
    const generation=++loadGeneration.current;
    const next=await readClasses();
    if(generation!==loadGeneration.current)return;
    setLoading(false);
    if(!next){setError('No se pudieron cargar las pruebas. Verificá que tu acceso siga vigente.');return;}
    setClasses(next);
    return next;
  };
  useEffect(()=>{void load();},[eventId]);
  const chosen=classes.find(c=>c.id===classId);
  const started=chosen?.started===true;
  const rosterSuggestions=useLiveRosterSuggestions({
    eventId,classId:started?classId:'',versionId:chosen?.versionId??'',
    sourceSignature:JSON.stringify([chosen?.entries.map(row=>[row.position,row.rider,row.horse,row.club]),chosen?.manual?.map(row=>[row.id,row.rider,row.horse,row.club])]),
  });
  const [rosterBusy,setRosterBusy]=useState(false);
  const rosterLock=useRef(false);
  const rosterSuggestion=(key:string)=>rosterSuggestions.rows.filter(row=>row.entry_key===key&&row.suggestions.length>0)
    .map(row=><LiveRosterSuggestion key={row.kind+':'+row.name} row={row} disabled={rosterBusy||busy!==null||dragging!==null} decide={async profile=>{
      if(rosterLock.current)return false;
      rosterLock.current=true;setRosterBusy(true);setMessage('');
      try {
        const ok=await rosterSuggestions.decide(row,profile);
        if(ok&&profile!==null){await load();setMessage('Nombre corregido y vinculado al padrón.');}
        return ok;
      } finally {rosterLock.current=false;setRosterBusy(false);}
    }}/>);
  const [championshipRefresh,setChampionshipRefresh]=useState(0);
  const championship=useLiveChampionship(classId,chosen?JSON.stringify([
    chosen.versionId, started, championshipRefresh, chosen.entries.map(row=>[row.position,row.category,row.rider,row.horse]),
    chosen.manual?.map(row=>[row.id,row.category,row.rider,row.horse,row.time_seconds!=null]), chosen.roundQualifiers,
    chosen.marks.map(row=>[row.position,row.time_seconds!=null]), chosen.tracking?.no_shows, chosen.manualTracking?.no_shows,
  ]):'');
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
        const { data,error }=await supabase.rpc('equidate_live_track_state',{target_class:classId});
        if(!active) return;
        if(error || !isLiveTrackState(data)) throw new Error('maintenance read failed');
        setTrackStatus({classId,state:data});
      } catch {if(active) setError('No se pudo consultar el estado de la pista.');}
    })();
    return ()=>{active=false;};
  },[classId,started]);
  const setTrackState=async(state:LiveTrackState)=>{
    if(!currentTrackStatus || trackBusy) return;
    setTrackBusy(true);setError('');setMessage('');
    try {
      const { data,error }=await supabase.rpc('equidate_live_track_state',{target_class:classId,new_state:state});
      if(error || !isLiveTrackState(data)) throw new Error('maintenance write failed');
      setTrackStatus({classId,state:data});
      setMessage(data==='active'?'Prueba reanudada.':liveTrackStateLabel(data)+'.');
    } catch {setError('No se pudo cambiar el estado de la pista. Intentá nuevamente.');}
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
  const existingOutcome = (key: string, part: 1|2) => outcomes.find(row => row.entry_key === key && row.part === part);
  const outcomeChoice = (key: string, part: 1|2): OutcomeChoice =>
    statusDrafts[key+':'+part] ?? existingOutcome(key,part)?.status ?? '';
  const chooseOutcome = (key: string, part: 1|2, status: OutcomeChoice) =>
    setStatusDrafts(current=>({...current,[key+':'+part]:status}));
  const savePhases = async (key: string, first: PhaseWrite|null, second: PhaseWrite|null, busyKey = -1, stageOrder?: string[]) => {
    if (!chosen || busy !== null || outcomeState?.classId !== chosen.id) return false;
    setBusy(busyKey);setError('');setMessage('');
    try {
      const target={ target_class: chosen.id, start_version: chosen.versionId || null, target_key: key };
      const {data,error}=await (stageOrder && second && !first
        ? supabase.rpc('equidate_save_second_round_and_advance',{...target,second_phase:second,stage_order:stageOrder})
        : supabase.rpc('equidate_save_live_row',{...target,first_phase:first,second_phase:second}));
      if(error?.message?.includes('Borrá primero el resultado')) {setError('Borrá primero el resultado de la segunda parte.');return false;}
      if(error || !Array.isArray(data)) throw Error('Save failed');
      setOutcomeState({classId:chosen.id,rows:data as LiveOutcome[]});
      setStatusDrafts(current=>{const next={...current}; if(first)delete next[key+':1']; if(second)delete next[key+':2']; return next;});
      await load();
      const partial=[first,second].some(phase=>phase && 'status' in phase && phase.status==='pending' && phase.faults!=null);
      setMessage(partial?'Faltas guardadas. El recorrido sigue abierto.':(first&&'clear' in first)||(second&&'clear' in second)?'Marca provisoria quitada.':'Resultado provisorio guardado.');
      return true;
    } catch {
      setError('No se pudo confirmar el guardado. Revisá el resultado antes de volver a intentar.');
      return false;
    } finally {setBusy(null);}
  };
  const saveEntry = async (key: string, values: MarkDraft, canSaveSecond: boolean, optionalFirstTime: boolean,
      stored: StandingsEntry['mark'], busyKey?: number) => {
    try {
      const choice = outcomeChoice(key,1);
      const first = phaseWrite(choice, values.faults, values.seconds,{
        partialFaults:!liveParts(chosen??{}).tableC, optionalTime:optionalFirstTime, hasStoredStatus:!!existingOutcome(key,1),
        hasStoredMark:stored?.obstacle_faults!=null || stored?.time_seconds!=null,
      });
      if(first && 'clear' in first) return await savePhases(key,first,null,busyKey);
      const second = canSaveSecond && !choice && !(first && 'status' in first) ? phaseWrite(outcomeChoice(key,2), values.secondFaults, values.secondSeconds,
        {partialFaults:true,optionalPhase:true,hasStoredStatus:!!existingOutcome(key,2),
          hasStoredMark:stored?.phase2_faults!=null || stored?.phase2_seconds!=null}) : null;
      if(second && 'clear' in second) return await savePhases(key,null,second,busyKey);
      if(!first&&!second)return true;
      // Never re-save an unchanged first phase when only the second is pending:
      // the combined numeric save would advance tracking.
      if(second && 'status' in second && second.status==='pending' && second.faults!=null &&
        first && 'seconds' in first && first.faults===stored?.obstacle_faults && first.seconds===(stored?.time_seconds??null)) {
        return await savePhases(key,null,second,busyKey);
      }
      return await savePhases(key, first, second, busyKey);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Revisá las faltas y los tiempos.');
      return false;
    }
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
  const changeClass=(id:string)=>{setCopiedObsUrl(null);setTableRefreshError('');setTableRefreshStatus('');setQuery('');setStatusDrafts({});setTrackStatus(null);setPreviewOrder(null);setClassId(id);setImportOpen(false);setEditing(null);setDrafts({});setError('');setMessage('');};
  const change=(pos:number,key:keyof MarkDraft,value:string,initial:MarkDraft)=>setDrafts(current=>({...current,[pos]:{...(current[pos] || initial),[key]:value}}));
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
    return row && liveEntryMatches(query,row.rider,row.horse,row.entry_label??String(row.position));
  }) : ordered;
  const dragButton=(key:string,rider:string,index:number)=><button type="button" disabled={busy!==null||filtered} aria-label={`Arrastrar a ${rider}; también podés usar las flechas arriba y abajo`} title={filtered?'Limpiá la búsqueda para reordenar':'Arrastrar para cambiar el orden'} className="min-w-11 min-h-11 inline-flex items-center justify-center text-[#123E59] cursor-grab active:cursor-grabbing touch-none select-none disabled:opacity-50"
    onPointerDown={e=>{if(busy!==null)return; tableRegion.current?.setPointerCapture(e.pointerId); drag.current={position:key,target:key,startX:e.clientX,startY:e.clientY,moved:false};}}
    onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();const target=ordered[index+(e.key==='ArrowUp'?-1:1)];if(target)void move(key,target);}}}><GripVertical aria-hidden="true" size={20}/></button>;
  const { jumpOff, qualifiedSecond: isDouble, twoPhases, tableC, firstTimeOptional } = liveParts(chosen ?? {});
  const inlineSecond = twoPhases && !isDouble;
  const [orderTimeLimits, setOrderTimeLimits] = useState<{ classId: string; limits: LiveTimeLimits } | null>(null);
  const faultsOnlyRound= !jumpOff && isDouble && orderTimeLimits?.classId===classId && orderTimeLimits?.limits.doubleRoundMode==='faults_only';
  const onLimitsChange=useCallback((id:string,limits:LiveTimeLimits)=>setOrderTimeLimits({classId:id,limits}),[]);
  const [manualRoundOrder, setManualRoundOrder] = useState<{ classId:string; version:string; entries:string[]; revision:number }|null>(null);
  const roundOrderClass=isDouble&&!jumpOff&&started ? classId : '';
  const roundOrderVersion=chosen?.versionId??'';
  useEffect(()=>{
    if(!roundOrderClass)return;
    let active=true;
    void supabase.rpc('equidate_double_round_order',{target_class:roundOrderClass,start_version:roundOrderVersion||null}).then(({data,error})=>{
      if(!active)return;
      if(error || !Array.isArray(data?.entries) || !Number.isInteger(data?.revision)) {
        setError('No se pudo consultar el orden del segundo recorrido.');
        return;
      }
      setManualRoundOrder({classId:roundOrderClass,version:roundOrderVersion,entries:data.entries,revision:data.revision});
    });
    return ()=>{active=false;};
  },[roundOrderClass,roundOrderVersion]);
  const [manualRefreshing,setManualRefreshing]=useState(false);
  const [tableRefreshError,setTableRefreshError]=useState('');
  const [tableRefreshStatus,setTableRefreshStatus]=useState('');
  const [tableReadRevision,setTableReadRevision]=useState(0);
  const refreshTable=useRef<(() => void)|null>(null);
  const refreshPaused=busy!==null || trackBusy || visibilityBusy || rosterBusy || dragging!==null;
  useEffect(()=>{
    if(!classId || !started || obsLogoScreen || refreshPaused)return;
    let request:AbortController|undefined;
    let active=true;
    let last:{token:string;at:number}|undefined;
    const refresh=async(force=false)=>{
      if(!active || document.hidden || drag.current)return;
      const prior=request;
      if(prior && !force)return;
      prior?.abort();
      if(force){setManualRefreshing(true);setTableRefreshError('');setTableRefreshStatus('');}
      const call=new AbortController();
      request=call;
      const generation=loadGeneration.current;
      const stillCurrent=()=>active && request===call && !call.signal.aborted && generation===loadGeneration.current && !drag.current;
      const timeout=window.setTimeout(()=>call.abort(),9000);
      try {
        let token:string|undefined;
        if(!force){
          const {data,error}=await supabase.from('live_view_revisions').select('revision').eq('class_id',classId).abortSignal(call.signal).maybeSingle();
          if(!error && typeof data?.revision==='string') token=data.revision;
          if(!stillCurrent() || (token && last?.token===token && Date.now()-last.at<60000))return;
        }
        const [fresh,status,track]=await Promise.all([
          readClasses(call.signal,classId),
          supabase.rpc('equidate_live_outcome',{target_class:classId}).abortSignal(call.signal),
          supabase.rpc('equidate_live_track_state',{target_class:classId}).abortSignal(call.signal),
        ]);
        if(!stillCurrent())return;
        const current=fresh?.find(row=>row.id===classId);
        if(!current || status.error || !Array.isArray(status.data) || track.error || !isLiveTrackState(track.data))
          throw new Error('Live table refresh failed');
        const parts=liveParts(current);
        const version=current.versionId ?? '';
        if(current.started && parts.qualifiedSecond && !parts.jumpOff){
          const round=await supabase.rpc('equidate_double_round_order',{target_class:classId,start_version:version||null}).abortSignal(call.signal);
          if(!stillCurrent())return;
          if(round.error || !Array.isArray(round.data?.entries) || !Number.isInteger(round.data?.revision))
            throw new Error('Second round refresh failed');
          setManualRoundOrder({classId,version,entries:round.data.entries,revision:round.data.revision});
        }
        setClasses(previous=>previous.map(row=>row.id===classId?current:row));
        setOutcomeState({classId,rows:status.data as LiveOutcome[]});
        setTrackStatus({classId,state:track.data});
        setTableReadRevision(n=>n+1);
        last=token?{token,at:Date.now()}:undefined;
        setTableRefreshError('');
        if(force)setTableRefreshStatus('Tabla actualizada.');
      } catch {
        if(active && request===call && generation===loadGeneration.current)
          setTableRefreshError('No se pudo actualizar la tabla. Se mantienen los últimos datos.');
      } finally {
        clearTimeout(timeout);
        if(request===call){request=undefined;if(active)setManualRefreshing(false);}
      }
    };
    refreshTable.current=()=>void refresh(true);
    const timer=window.setInterval(()=>void refresh(),5000);
    const onVisible=()=>{if(!document.hidden)void refresh();};
    document.addEventListener('visibilitychange',onVisible);
    window.addEventListener('online',onVisible);
    return ()=>{
      active=false;
      request?.abort();
      setManualRefreshing(false);
      refreshTable.current=null;
      clearInterval(timer);
      document.removeEventListener('visibilitychange',onVisible);
      window.removeEventListener('online',onVisible);
    };
  },[classId,started,obsLogoScreen,refreshPaused,readClasses]);
  const savedRoundOrder = manualRoundOrder?.classId===roundOrderClass && manualRoundOrder.version===roundOrderVersion ? manualRoundOrder : null;
  const saveRoundOrder = async(entries:string[])=>{
    if(!savedRoundOrder || !roundOrderClass || busy!==null)return false;
    setBusy(-1);setError('');setMessage('');
    try {
      const args={target_class:roundOrderClass,start_version:roundOrderVersion||null};
      const {data,error}=await supabase.rpc('equidate_double_round_order',{
        ...args,expected_revision:savedRoundOrder.revision,new_entries:entries,
      });
      if(error || !Array.isArray(data?.entries) || !Number.isInteger(data?.revision)){
        const fresh=await supabase.rpc('equidate_double_round_order',args);
        if(Array.isArray(fresh.data?.entries) && Number.isInteger(fresh.data?.revision))
          setManualRoundOrder({classId:roundOrderClass,version:roundOrderVersion,entries:fresh.data.entries,revision:fresh.data.revision});
        setError('No se pudo guardar el orden del segundo recorrido. Volvé a intentarlo.');
        return false;
      }
      setManualRoundOrder({classId:roundOrderClass,version:roundOrderVersion,entries:data.entries,revision:data.revision});
      setMessage('Orden del segundo recorrido guardado.');
      return true;
    } catch {
      setError('No se pudo confirmar el orden del segundo recorrido.');
      return false;
    } finally {setBusy(null);}
  };
  const confirmedKeys = new Set(chosen?.roundQualifiers ?? []);
  const byPosition = new Map(chosen?.entries.map(row=>[String(row.position),row]) ?? []);
  const byManualId = new Map((chosen?.manual ?? []).map(row=>[row.id,row]));
  const markByPosition = new Map(chosen?.marks.map(row=>[row.position,row]) ?? []);
  const secondStageStandings = chosen && isDouble ? liveStandings(chosen,
    ordered.flatMap<StandingsEntry>(key=>{
      if(key.startsWith('m:')){
        const row=byManualId.get(key.slice(2));
        return row ? [{...row,key,mark:row,qualified:confirmedKeys.has(key),absent:chosen.manualTracking?.no_shows.includes(row.id)}] : [];
      }
      const row=byPosition.get(key.slice(2));
      return row ? [{...row,key,mark:markByPosition.get(row.position),qualified:confirmedKeys.has(`p:${chosen.versionId}:${row.position}`),
        absent:chosen.tracking?.no_shows.includes(row.position)}] : [];
    }),outcomes,orderTimeLimits?.classId===chosen.id ? orderTimeLimits.limits : {},{rankDoubleRound:!jumpOff}) : null;
  const roundStandings = jumpOff ? null : secondStageStandings;
  const confirmRoundCut=async(entries:string[])=>{
    if(!savedRoundOrder || !roundOrderClass || busy!==null) return false;
    const args={target_class:roundOrderClass,start_version:roundOrderVersion||null};
    setBusy(-1);setError('');setMessage('');
    try {
      const {data,error}=await supabase.rpc('equidate_confirm_double_round_cut',{
        ...args,expected_revision:savedRoundOrder.revision,new_entries:entries,
      });
      if(error || !Array.isArray(data?.entries) || !Number.isInteger(data?.revision)){
        const fresh=await supabase.rpc('equidate_double_round_order',args);
        if(Array.isArray(fresh.data?.entries) && Number.isInteger(fresh.data?.revision))
          setManualRoundOrder({classId:roundOrderClass,version:roundOrderVersion,entries:fresh.data.entries,revision:fresh.data.revision});
        await load();
        setError('No se pudo confirmar el corte. Revisá si cambió el listado o si ya hay resultados del segundo recorrido.');
        return false;
      }
      setManualRoundOrder({classId:roundOrderClass,version:roundOrderVersion,entries:data.entries,revision:data.revision});
      await load();
      setMessage('Clasificados del segundo recorrido guardados.');
      return true;
    } catch {
      setError('No se pudo confirmar el corte. Volvé a intentarlo.');
      return false;
    } finally {setBusy(null);}
  };
  const roundRows = chosen && isDouble ? liveJumpOffEntries(chosen,ordered) : [];
  if (roundStandings) {
    const index = new Map(roundStandings.secondRoundOrder.map((row,i)=>[row.key,i]));
    roundRows.sort((a,b)=>(index.get(a.key)??roundRows.length)-(index.get(b.key)??roundRows.length));
  }
  const shownRoundRows = jumpOff ? roundRows : mergeSecondRoundOrder(roundRows,savedRoundOrder?.entries);
  const qualifierBox=(key:string,checked:boolean,rider:string)=><label className="flex items-center gap-2 mt-2 text-xs font-semibold text-[#123E59]"><input type="checkbox" checked={checked} disabled={busy!==null} onChange={e=>void setQualified(key,e.target.checked)} aria-label={`${jumpOff?'Pasa al desempate':'Pasa al segundo recorrido'}: ${rider}`} className="h-4 w-4 accent-[#A61E4D]"/>{jumpOff?'Pasa al desempate':'Pasa al segundo recorrido'}</label>;
  return <>
  {obsLogoVisited&&<section hidden={!obsLogoScreen} aria-label="Logos para OBS" className="equidate-container py-6 sm:py-8 space-y-4">
    <button type="button" onClick={()=>setObsLogoScreen(false)} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#123E59]">
      <ArrowLeft size={18} aria-hidden="true"/>Volver a resultados en vivo
    </button>
    <h1 ref={obsLogoHeading} tabIndex={-1} className="text-2xl font-display font-black text-[#123E59]">Logos para OBS</h1>
    <p className="text-sm text-neutral-600 break-words">{eventName}</p>
    <ObsEventLogoControls key={eventId} eventId={eventId} />
  </section>}
  <section hidden={obsLogoScreen} className={`equidate-container py-6 sm:py-8 space-y-5${showDesktopPreview && started ? ' !max-w-none' : ''}`}>
    <button onClick={onBack} className="inline-flex items-center gap-2 text-sm font-semibold text-[#123E59] min-h-11"><ArrowLeft size={18}/>Volver al concurso</button>
    <h1 className="text-2xl font-display font-black text-[#123E59]">Resultados en vivo</h1>
    <p className="text-sm text-neutral-600 break-words">{eventName} · Las marcas se publican como provisorias.</p>
    {loading ? <p>Cargando pruebas…</p> : <>
      <label className="block text-sm font-bold max-w-xl">Prueba<select className={input+' mt-1 max-w-full'} value={classId} disabled={trackBusy} onChange={e=>changeClass(e.target.value)}><option value="">Elegí una prueba</option>{classes.map(c=><option key={c.id} value={c.id}>{c.event_date.split('-').reverse().join('/')} · Prueba {c.number} — {c.name}</option>)}</select></label>
      <details className="group/obs-panel rounded-xl border border-neutral-200 bg-white">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 font-bold text-[#A61E4D] [&::-webkit-details-marker]:hidden">
          Transmisión para OBS
          <ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform group-open/obs-panel:rotate-180" />
        </summary>
        <div className="grid gap-3 border-t border-neutral-200 p-3">
          <button type="button" ref={obsLogoButton} onClick={()=>{liveScroll.current=window.scrollY;setObsLogoVisited(true);setObsLogoScreen(true);}}
            className="inline-flex w-fit min-h-11 items-center gap-2 rounded-lg bg-[#123E59] px-3 text-sm font-bold text-white hover:bg-[#0d324a]">
            <ImageIcon size={17} aria-hidden="true"/>Logos para OBS
          </button>
          {chosen ? <>
          {championship.enabled&&chosen.started&&<a href="#podio-campeonato" className="text-sm font-semibold text-[#123E59] underline">Ir al podio del campeonato</a>}
          <ObsEntryControls key={chosen.id+':start'} classId={chosen.id} className={chosen.name} eventName={eventName} startOrder />
          <ObsEntryControls key={chosen.id} classId={chosen.id} className={chosen.name} eventName={eventName} categoryHint={obsEntryCategoryHint([...chosen.entries,...(chosen.manual??[])].map(row=>row.category))} />
          {[
            { title:'Resultados en vivo', path:OBS_PATH, size:(jumpOff||isDouble)?OBS_JUMP_OFF_SIZE:OBS_SIZE, preview:'Ver marcador', hint:'Se muestra mientras el vivo está compartido. Aumentá la altura si hay más categorías.' },
            { title:'Resultados completos', path:OBS_FULL_RESULTS_PATH, size:OBS_START_SIZE, preview:'Ver resultados', hint:'Vista aparte, de ancho completo. Muestra las marcas cargadas en vivo al marcar la prueba como terminada, siempre que el vivo esté compartido.' },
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
          </> : <p className="text-sm text-neutral-600">Elegí una prueba para ver sus fuentes de OBS.</p>}
        </div>
      </details>
      {!classes.length && <p className="text-sm text-neutral-600">No hay pruebas con orden de ingreso publicado.</p>}
      {chosen && !chosen.started && <div className="bg-white border border-neutral-200/80 rounded-2xl p-4 shadow-xs"><button type="button" disabled={starting} onClick={()=>void startLive()} className="inline-flex items-center gap-2 bg-[#A61E4D] text-white px-4 min-h-11 rounded-lg font-bold disabled:opacity-50"><Play size={18}/>{starting?'Iniciando…':'Iniciar carga de resultados en vivo'}</button></div>}
      {chosen && chosen.started && <div className={showDesktopPreview
        ? 'grid grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] items-start gap-4' : ''}>
      <div className="bg-white border border-neutral-200/80 rounded-2xl p-4 shadow-xs min-w-0">
        {showDesktopPreview && <h2 className="mb-4 font-display text-xl font-extrabold text-[#123E59]">Carga en vivo</h2>}
        <div className="mb-4">
          <div className="flex flex-wrap items-stretch gap-2" role="group" aria-label="Controles de la prueba">
            <button type="button" disabled={visibilityBusy} onClick={()=>void toggleVisibility()} className={chosen.publicVisible ? liveActionButton+' bg-[#A61E4D] hover:bg-[#85163c]' : liveBlueButton}>
              {visibilityBusy?'Guardando…':chosen.publicVisible?'Dejar de compartir resultados en vivo':'Volver a compartir resultados en vivo'}
            </button>
            {(['maintenance','stopped'] as const).map(state=><button key={state} type="button"
              disabled={!currentTrackStatus||trackBusy} aria-pressed={currentTrackStatus?.state===state}
              onClick={()=>void setTrackState(currentTrackStatus?.state===state?'active':state)} className={liveBlueButton}>
              {currentTrackStatus?.state===state?<Play size={16} aria-hidden="true"/>:<Pause size={16} aria-hidden="true"/>}
              {currentTrackStatus?.state===state?'Reanudar prueba':liveTrackStateLabel(state)}
            </button>)}
            <LiveFinishControl key={chosen.id} eventId={eventId} classId={chosen.id} toolbarButtonClass={liveBlueButton} refreshRevision={tableReadRevision} onFinishedChange={()=>setChampionshipRefresh(v=>v+1)}
              adjacentAction={<button type="button" className={liveBlueButton} aria-label="Actualizar tabla de resultados"
              title="Actualizar tabla de resultados" disabled={manualRefreshing || refreshPaused}
              onClick={()=>refreshTable.current?.()}>
              <RefreshCw size={18} aria-hidden="true" className={manualRefreshing?'motion-safe:animate-spin':''}/>
            </button>}/>
            <span className="sr-only" role="status">{manualRefreshing?'Actualizando tabla…':tableRefreshStatus}</span>
          </div>
          <p className="mt-2 text-sm text-neutral-600">{chosen.publicVisible?'Los resultados en vivo son visibles en el sitio público.':'Los resultados en vivo no se comparten. Los datos siguen guardados.'}</p>
          {currentTrackStatus && currentTrackStatus.state!=='active' && <p role="status" className="text-sm font-semibold text-[#A61E4D]">{liveTrackStateLabel(currentTrackStatus.state)}</p>}
          {tableRefreshError && <p className="mt-2 text-xs text-red-700" role="status">{tableRefreshError}</p>}
        </div>
        <LiveTimeLimitsForm key={chosen.id} eventId={eventId} classId={chosen.id} tableC={tableC} onLimitsChange={onLimitsChange}
          doubleRound={!jumpOff && isDouble} doubleRoundLocked={busy!==null || confirmedKeys.size>0
            || [...chosen.marks,...(chosen.manual??[])].some(mark=>mark.phase2_faults!=null || mark.phase2_seconds!=null)
            || outcomes.some(o=>o.part===2)}
          height={chosen.catalog?.heightCm ?? liveClassHeight(chosen.name, chosen.description)}
          secondHeight={chosen.catalog?.secondHeightCm ?? undefined}
          categories={[...chosen.entries, ...(chosen.manual ?? [])].map(row => liveTimingCategory(chosen.catalog, row.category))}
          firstLabel={jumpOff ? 'Recorrido inicial' : isDouble ? 'Recorrido 1' : twoPhases ? 'Fase 1' : 'Prueba'}
          secondLabel={jumpOff ? 'Desempate' : isDouble ? 'Recorrido 2' : twoPhases ? 'Fase 2' : undefined} />
        <LiveQualificationForm key={chosen.id + ':qualifiers'} eventId={eventId} classId={chosen.id}
          categories={qualificationCategories(chosen.catalog, [...chosen.entries, ...(chosen.manual ?? [])].map(row => row.category))} />
        <div className="mb-4 flex flex-wrap justify-end gap-2"><button type="button" className={liveBlueButton} aria-expanded={importOpen} disabled={busy!==null} onClick={()=>{if(!importOpen){setEditing(null);setError('');setMessage('');}setImportOpen(!importOpen);}}><FileUp size={17} aria-hidden="true"/>Importar binomios</button><button type="button" className="inline-flex items-center gap-2 min-h-11 px-4 rounded-lg bg-[#A61E4D] text-white text-sm font-bold hover:bg-[#85163c]" onClick={()=>{setImportOpen(false);setEditing(editing==='new'?null:'new');}}><Plus size={18} aria-hidden="true"/>Agregar binomio</button></div>
        {importOpen && <LiveEntryImport key={chosen.id + ':' + chosen.versionId} classId={chosen.id} eventId={eventId}
          versionId={chosen.versionId} existing={[...chosen.entries,...(chosen.manual??[])].map(row=>row.entry_label??row.position)}
          disabled={busy!==null || dragging!==null} onCancel={()=>setImportOpen(false)}
          onImported={async count=>{setImportOpen(false);setQuery('');await load();setMessage(count===1?'Se importó 1 binomio al vivo.':`Se importaron ${count} binomios al vivo.`);}} />}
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
          <table className={`block w-full md:table text-sm text-left md:border-separate md:border-spacing-0 ${showDesktopPreview && !inlineSecond ? 'md:min-w-[585px]' : 'md:min-w-[780px]'}`}>
            <thead className="hidden md:table-header-group md:sticky md:top-0 md:z-10 bg-[#123E59] text-white">
              <tr><th rowSpan={2} scope="col" className="p-3">Orden / binomio</th><th colSpan={2} scope="colgroup" className="p-2 text-center border-l border-white/20"><LiveStageHeading label={jumpOff?'Recorrido':isDouble?'Recorrido 1':twoPhases?'Fase 1':'Resultado'} /></th>{inlineSecond && <th colSpan={2} scope="colgroup" className="p-2 text-center border-l border-white/20"><LiveStageHeading label={jumpOff?'Desempate':isDouble?'Recorrido 2':'Fase 2'} /></th>}<th rowSpan={2} scope="col" className="p-3">Acción</th></tr>
              <tr><th scope="col" className="px-3 pb-2 border-l border-white/20">{tableC ? 'Derribos' : <LiveMetricHeading metric="faults" />}</th><th scope="col" className="px-3 pb-2"><LiveMetricHeading metric="time" /></th>{inlineSecond&&<><th scope="col" className="px-3 pb-2 border-l border-white/20"><LiveMetricHeading metric="faults" /></th><th scope="col" className="px-3 pb-2"><LiveMetricHeading metric="time" /></th></>}</tr>
            </thead>
            <tbody className="block divide-y divide-neutral-200 md:table-row-group md:divide-y-0">{visibleKeys.map((key,index)=>{
              if(key.startsWith('m:')) {const row=(chosen.manual??[]).find(m=>`m:${m.id}`===key);const qualified=chosen.roundQualifiers.includes(key);return row ? <ManualLiveRow key={key} row={row} firstOutcome={existingOutcome(key,1)} secondOutcome={existingOutcome(key,2)} firstChoice={outcomeChoice(key,1)} secondChoice={outcomeChoice(key,2)} onOutcome={(part,status)=>chooseOutcome(key,part,status)} onResultSave={values=>saveEntry(key,values,inlineSecond&&(!isDouble||qualified),firstTimeOptional,row)} onPartialFirstSave={async values=>{try{const phase=phaseWrite('pending',values.faults,'');return phase?await savePhases(key,phase,null):false;}catch(error){setError(error instanceof Error?error.message:'Revisá las faltas.');return false;}}} hasOutcome={outcomes.some(o=>o.entry_key===key&&o.part===1)} twoPhases={inlineSecond} tableC={tableC} firstTimeOptional={firstTimeOptional} doubleRound={isDouble} jumpOff={jumpOff} secondEnabled={!jumpOff&&(!isDouble||qualified)} qualifierControl={<>{jumpOff&&qualifierBox(key,qualified,row.rider)}</>} dragHandle={dragButton(key,row.rider,index)} dragging={dragging===key} current={chosen.manualTracking?.current_manual_id===row.id} absent={chosen.manualTracking?.no_shows?.includes(row.id)??false} disabled={busy!==null || outcomeState?.classId!==classId} onEdit={()=>setEditing(row)} editor={entryEditor(key)} suggestion={rosterSuggestion(key)} removeControl={removeButton(row)} onTracking={action=>void setManualTracking(row.id,action)} /> : null;}
              const row=chosen.entries.find(item=>`p:${item.position}`===key); if(!row)return null;
              const mark=chosen.marks.find(m=>m.position===row.position);
              const firstChoice = outcomeChoice(key,1), secondChoice = outcomeChoice(key,2);
              const savedFirst = existingOutcome(key,1), savedSecond = existingOutcome(key,2);
              const draft=drafts[row.position]||{faults:savedFirst ? savedFirst.known_faults?.toString() ?? '' : mark?.obstacle_faults?.toString()||'0',seconds:savedFirst ? '' : mark?.time_seconds?.toString()||'',secondFaults:savedSecond ? savedSecond.known_faults?.toString() ?? '' : mark?.phase2_faults?.toString() ?? '',secondSeconds:savedSecond ? '' : mark?.phase2_seconds?.toString() ?? ''};
              const outcomeDisabled = busy!==null || outcomeState?.classId!==classId;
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
                  <div className="min-w-0 flex-1">{entryEditor(key) ?? <><span className="uppercase font-bold text-[#123E59] break-words">({row.entry_label ?? row.position}) {row.rider}</span><span className="uppercase block text-neutral-600 break-words"><span className="font-bold italic">{row.horse}</span>{row.category?' · '+labels.category(row.category).name.toLocaleUpperCase('es-AR'):' · Sin categoría'}</span>{row.club?.trim() && <span className="uppercase block text-xs text-neutral-600 break-words"><CompactLabel label={labels.club(row.club)}/></span>}{rosterSuggestion(key)}</>}<span className="block mt-1 text-xs font-bold text-[#A61E4D]">{isAbsent?'NSP · No se presentó':mark?'Resultado cargado':outcomes.some(o=>o.entry_key===key&&o.part===1)?'Estado guardado':'Sin resultado'}</span><div className="flex flex-wrap gap-3 mt-1"><label className="inline-flex min-h-9 items-center gap-2 text-xs font-bold text-[#123E59] has-[:disabled]:opacity-50"><input type="checkbox" checked={isCurrent} disabled={busy!==null||!!isAbsent} onChange={e=>void setTracking(row.position,e.target.checked?'current':'clear')} aria-label={`En pista: ${row.rider}`} className="size-4 accent-[#A61E4D]"/>En pista</label>{!mark&&!outcomes.some(o=>o.entry_key===key&&o.part===1)&&<button disabled={busy!==null} onClick={()=>void setTracking(row.position,isAbsent?'restore':'absent')} className="text-xs font-bold text-[#123E59] underline disabled:opacity-50 min-h-9">{isAbsent?'Volver a pendiente':'No se presentó'}</button>}</div>{jumpOff&&qualifierBox(key,qualified,row.rider)}</div>
                </div></td>
                <td className="block p-0 md:table-cell md:align-top md:p-2 md:border-t md:border-neutral-200 md:min-w-24 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{tableC?'Derribos':jumpOff?'Recorrido · Faltas':isDouble?'Recorrido 1 · Faltas':twoPhases?'Fase 1 · Faltas':'Faltas'}</span><input aria-label={`${tableC?'Derribos':'Faltas'} ${twoPhases?'fase 1 ':''}de ${row.rider}`} className={input} disabled={outcomeDisabled||!!isAbsent||firstChoice==='retired'||firstChoice==='eliminated'||firstChoice==='no_show'} inputMode="numeric" value={draft.faults} onChange={e=>change(row.position,'faults',e.target.value,draft)}/></td>
                <td className="block p-0 md:table-cell md:align-top md:p-2 md:border-t md:border-neutral-200 md:min-w-28 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{jumpOff?'Recorrido · Tiempo (seg.)':isDouble?'Recorrido 1 · Tiempo (seg.)':twoPhases?'Fase 1 · Tiempo (seg.)':'Tiempo (seg.)'}</span><input aria-label={`Tiempo ${twoPhases?'fase 1 ':''}de ${row.rider}`} className={input} disabled={outcomeDisabled||!!isAbsent||(!!firstChoice&&firstChoice!=='pending')} inputMode="decimal" placeholder={firstTimeOptional ? 'Opcional' : undefined} value={draft.seconds} onChange={e=>{if(firstChoice==='pending'&&e.target.value.trim())chooseOutcome(key,1,'');change(row.position,'seconds',e.target.value,draft);}}/><LiveOutcomeControl label={`Estado del recorrido inicial: ${row.rider}`} value={firstChoice} disabled={outcomeDisabled||!!isAbsent} onChange={choice=>{chooseOutcome(key,1,choice);if(choice==='pending'&&!mark&&!drafts[row.position]&&!savedFirst)change(row.position,'faults','',draft);}}/></td>
                {inlineSecond&&( !isDouble||qualified ? <><td className="block p-0 md:table-cell md:align-top md:p-2 md:border-t md:border-neutral-200 md:min-w-24 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{jumpOff?'Desempate · Faltas':isDouble?'Recorrido 2 · Faltas':'Fase 2 · Faltas'}</span><input aria-label={`Faltas fase 2 de ${row.rider}`} className={input} disabled={outcomeDisabled||!!isAbsent||!!firstChoice||secondChoice==='retired'||secondChoice==='eliminated'||secondChoice==='no_show'} inputMode="numeric" value={draft.secondFaults} onChange={e=>change(row.position,'secondFaults',e.target.value,draft)}/></td><td className="block p-0 md:table-cell md:align-top md:p-2 md:border-t md:border-neutral-200 md:min-w-28 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{jumpOff?'Desempate · Tiempo (seg.)':isDouble?'Recorrido 2 · Tiempo (seg.)':'Fase 2 · Tiempo (seg.)'}</span><input aria-label={`Tiempo fase 2 de ${row.rider}`} className={input} disabled={outcomeDisabled||!!isAbsent||!!firstChoice||(!!secondChoice&&secondChoice!=='pending')} inputMode="decimal" value={draft.secondSeconds} onChange={e=>{if(secondChoice==='pending'&&e.target.value.trim())chooseOutcome(key,2,'');change(row.position,'secondSeconds',e.target.value,draft);}}/><LiveOutcomeControl label={`Estado de la segunda parte: ${row.rider}`} value={secondChoice} disabled={outcomeDisabled||!!isAbsent||!!firstChoice} onChange={choice=>chooseOutcome(key,2,choice)}/></td></> : <><td className="hidden md:table-cell md:border-t md:border-neutral-200"/><td className="hidden md:table-cell md:border-t md:border-neutral-200"/></>)}
                <td className="col-span-2 block p-0 md:table-cell md:p-2 md:border-t md:border-neutral-200"><button disabled={outcomeDisabled||isAbsent} onClick={()=>void saveEntry(key,draft,inlineSecond&&(!isDouble||qualified),firstTimeOptional,mark,row.position).then(ok=>{if(ok)setDrafts(current=>{const next={...current};delete next[row.position];return next;});})} className="w-full md:w-auto bg-[#123E59] text-white px-4 h-10 rounded-lg text-sm font-bold disabled:opacity-50">{busy===row.position?'Guardando…':mark?'Corregir':'Guardar'}</button>{firstTimeOptional&&isCurrent&&!isAbsent&&!draft.seconds.trim()&&!draft.secondFaults.trim()&&!draft.secondSeconds.trim()&&(!firstChoice||firstChoice==='pending')&&<button type="button" disabled={outcomeDisabled||!/^\d{1,3}$/.test(draft.faults.trim())} className="mt-2 w-full text-sm font-bold text-[#123E59] underline disabled:opacity-50" onClick={()=>{const phase=phaseWrite('pending',draft.faults,'');if(phase)void savePhases(key,phase,null,row.position).then(ok=>{if(ok)setDrafts(current=>{const next={...current};delete next[row.position];return next;});});}}>Guardar solo faltas</button>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {roundStandings && <DoubleRoundCut key={chosen.id + ':double-round-cut'} rows={roundStandings.doubleRoundCandidates} savedCount={confirmedKeys.size} savedOrder={shownRoundRows.map(row=>row.key)} firstRoundOrder={ordered} faultsOnly={faultsOnlyRound}
          importScope={chosen.id + ':' + (chosen.versionId || 'manual')}
          importRows={ordered.flatMap(key=>{
            const row=key.startsWith('m:')?byManualId.get(key.slice(2)):byPosition.get(key.slice(2));
            return row?[{key,label:row.entry_label??row.position?.toString()??null,rider:row.rider,horse:row.horse}]:[];
          })}
          locked={[...chosen.marks,...(chosen.manual??[])].some(mark=>mark.phase2_faults!=null || mark.phase2_seconds!=null)
            || outcomes.some(o=>o.part===2)}
          pendingCount={roundStandings.pending.filter(row=>row.first.faults==null || row.first.seconds==null).length}
          busy={busy!==null || !savedRoundOrder || outcomeState?.classId!==classId || orderTimeLimits?.classId!==classId} onConfirm={confirmRoundCut}/>}
        {isDouble && <LiveJumpOffPanel key={chosen.id + ':second-round-results'} rows={shownRoundRows} doubleRound={!jumpOff} firstScores={secondStageStandings?.firstScores} rosterSuggestion={rosterSuggestion}
          onReorder={!jumpOff && savedRoundOrder ? saveRoundOrder : undefined}
          busy={busy!==null || outcomeState?.classId!==classId}
          currentKey={chosen.manualTracking?.current_manual_id ? 'm:'+chosen.manualTracking.current_manual_id
            : chosen.tracking?.current_position != null ? 'p:'+chosen.tracking.current_position : null}
          onTracking={(key,checked)=>{
            const action=checked?'current':'clear';
            if(key.startsWith('m:')) void setManualTracking(key.slice(2),action);
            else void setTracking(Number(key.slice(2)),action);
          }}
          blocked={key=>outcomes.some(o=>o.entry_key===key&&o.part===1)}
          outcome={key=>existingOutcome(key,2)}
          save={(key,second)=>savePhases(key,null,second,-1,shownRoundRows.map(row=>row.key))}/>}
        {championship.enabled&&<ChampionshipPlateControls key={chosen.id+':championship'} championship={championship} jumpOff={jumpOff}
          entryByKey={new Map(ordered.flatMap(key=>{
            const row=key.startsWith('m:')?byManualId.get(key.slice(2)):byPosition.get(key.slice(2));
            return row?[[key,{key,rider:row.rider,horse:row.horse,label:row.entry_label??row.position?.toString()??''}] as const]:[];
          }))} />}
      </div>
      {showDesktopPreview && !obsLogoScreen && <aside aria-label="Vista del público" className="sticky top-20 max-h-[calc(100dvh-6rem)] min-w-0 space-y-3 overflow-y-auto [scrollbar-gutter:stable]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 className="font-display text-xl font-extrabold text-[#123E59]">Vista del público</h2>
          {chosen.publicVisible && <a href={`/${encodeURIComponent(eventId)}/live-results/${encodeURIComponent(chosen.id)}`}
            target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-bold text-[#123E59] hover:underline">
            Abrir vista pública <ExternalLink size={15} aria-hidden="true"/>
          </a>}
        </div>
        {chosen.publicVisible
          ? <LiveResultsView key={chosen.id} classId={chosen.id} embedded hideBack operatorPreview/>
          : <p className="rounded-2xl border border-neutral-200 bg-white p-4 text-sm text-neutral-700">
            Los resultados de esta prueba no se están compartiendo.
          </p>}
      </aside>}
      </div>}
    </>}
    {error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}{message&&<p role="status" className="text-green-700 text-sm">{message}</p>}
  </section>
  </>;
};
