import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEquestrian } from '../context/EquestrianContext';
import { supabase } from '../lib/supabase';
import { useRiderAssociations } from './useRiderAssociations';
import { riderDirectory } from '../utils/riders';
import { registryCandidates, type RegistryKind, type RegistryRecord } from '../utils/registry';
import { type Profile, type RejectedPair, type Seed } from '../utils/numberedRegistry';
import type { FeaEntry } from '../utils/feaVerification';

export async function registryPages<T>(table:string, columns:string, order:string, filters:Record<string,unknown> = {}, signal?:AbortSignal) {
  const all:T[]=[];
  for(let i=0;;i+=500) {
    let q=supabase.from(table).select(columns);
    for(const key of order.split(','))q=q.order(key);
    q=q.range(i,i+499);
    for(const [k,v] of Object.entries(filters)) q=q.eq(k,v);
    if(signal) q=q.abortSignal(signal);
    const {data,error}=await q;
    if(error) throw error;
    all.push(...((data ?? []) as T[]));
    if(!data || data.length<500) return all;
  }
}
type FeaSeed=FeaEntry & {kind:RegistryKind;snapshot_id:string};
const fields='number,kind,source_key,name,club,category,extra_categories,merged_into,revision,edited';
function loadRegistrySources(signal: AbortSignal) {
  const official=(async()=>{
    const {data,error}=await supabase.from('fea_registry_snapshots').select('id').eq('active',true).abortSignal(signal).maybeSingle();
    if(error) throw error;
    return data ? registryPages<FeaSeed>('fea_registry_entries','ordinal,name,club,category,kind,discipline,snapshot_id','ordinal',{snapshot_id:data.id},signal) : [];
  })();
  return Promise.all([
    registryPages<RegistryRecord>('equidate_registry','id,kind,name,club,category,equidate_key,revision','id',{},signal),
    official,
    registryPages<Profile>('equidate_roster_profiles',fields,'number',{},signal),
    registryPages<RejectedPair>('equidate_roster_rejected','lo,hi','lo,hi',{},signal),
  ]);
}
export function useNumberedRegistry(enabled=true) {
  const data=useEquestrian();
  const {associations,loading:loadingAssociations,error:associationError}=useRiderAssociations(enabled?'admin-numbered-registry':'disabled-numbered-registry');
  const [records,setRecords]=useState<Profile[]>([]);
  const [reference,setReference]=useState<Map<string,Seed>>(new Map());
  const [horseFacts,setHorseFacts]=useState<Map<string,{club?:string;category?:string}>>(new Map());
  const [rejected,setRejected]=useState<RejectedPair[]>([]);
  const [info,setInfo]=useState<Map<string,string>>(new Map());
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const [epoch,bump]=useState(0);
  const refresh=useCallback(()=>bump(n=>n+1),[]);
  const sourceRead=useRef<{controller:AbortController;promise:ReturnType<typeof loadRegistrySources>}|null>(null);
  useEffect(()=>{
    if(!enabled) return;
    const controller=new AbortController();
    const promise=loadRegistrySources(controller.signal);
    // The consumer waits for contest data; handle early rejections until it attaches.
    void promise.catch(()=>{});
    sourceRead.current={controller,promise};
    return ()=>{controller.abort();sourceRead.current=null;};
  },[enabled,epoch]);

  const directory=useMemo(()=>enabled && !loadingAssociations && !associationError && !data.isLoading
    ? riderDirectory(data.events,data.classes,data.startHeads,data.startVersions,data.resultHeads,data.resultVersions,associations):[],
    [enabled,loadingAssociations,associationError,data.isLoading,data.events,data.classes,data.startHeads,data.startVersions,data.resultHeads,data.resultVersions,associations]);
  const seedDirectory=useMemo(()=>{
    if(!enabled || data.isLoading || data.rosterTrackedVersions===null)return [];
    const tracked=data.rosterTrackedVersions;
    return riderDirectory(data.events,data.classes,
      data.startHeads.filter(h=>!h.version_id||!tracked.has(h.version_id)),data.startVersions,
      data.resultHeads.filter(h=>!h.version_id||!tracked.has(h.version_id)),data.resultVersions,associations);
  },[enabled,data.isLoading,data.rosterTrackedVersions,data.events,data.classes,data.startHeads,data.startVersions,data.resultHeads,data.resultVersions,associations]);
  const contests=useMemo(()=>{
    const dates=new Map(data.classes.map(c=>[c.id,c.date]));
    return (['rider','horse'] as const).flatMap(kind=>registryCandidates(seedDirectory,kind,dates).map(c=>({kind,c})));
  },[seedDirectory,data.classes]);
  const knownHorseFacts=useMemo(()=>new Map(registryCandidates(directory,'horse',new Map(data.classes.map(c=>[c.id,c.date]))).map(c=>[
    'contest:horse:'+c.key,{club:c.resultClub?.value,category:c.resultCategory?.value}
  ])),[directory,data.classes]);
  useEffect(()=>{
    if(!enabled) return;
    if(associationError || data.dataError || data.startListsError || data.resultsError) {setError(associationError || data.dataError || data.startListsError || data.resultsError || 'No pudimos leer los concursos.');setBusy(false);return;}
    if(loadingAssociations || data.isLoading) return;
    const controller=new AbortController();
    const signal=controller.signal;
    setBusy(true);setError('');
    void (async()=>{
      const snapshot=sourceRead.current;
      sourceRead.current=null; // Use the overlap once; subsequent reloads must read fresh data.
      const [old,fea,current,denied]=await (snapshot?.promise ?? loadRegistrySources(signal));
      if(signal.aborted || snapshot?.controller.signal.aborted) return;
      const seeds=new Map<string,Seed>();
      const labels=new Map<string,string>();
      const facts=new Map(knownHorseFacts);
      for(const {kind,c} of contests) {
        const key=`contest:${kind}:${c.key}`;
        seeds.set(key,{source_key:key,kind,name:c.name,club:kind==='rider' ? c.resultClub?.value ?? null : null,category:kind==='rider' ? c.resultCategory?.value ?? null : null});
        labels.set(key,'EquiDate');
        if(kind==='horse')facts.set(key,{club:c.resultClub?.value,category:c.resultCategory?.value});
      }
      for(const e of old) {
        const key=e.equidate_key ? `contest:${e.kind}:${e.equidate_key}` : `local:${e.id}`;
        seeds.set(key,{source_key:key,kind:e.kind,name:e.name,club:e.club,category:e.category}); labels.set(key,'EquiDate');
      }
      for(const f of fea) {
        const key=`fea:${f.snapshot_id}:${f.ordinal}`;
        seeds.set(key,{source_key:key,kind:f.kind,name:f.name,club:f.club,category:f.category});labels.set(key,`FEA · ${f.discipline}`);
      }
      const existing=new Set(current.map(r=>r.source_key));
      const pending=[...seeds.values()].filter(r=>!existing.has(r.source_key));
      for(let i=0;i<pending.length;i+=400){
        if(signal.aborted) return;
        const {error}=await supabase.from('equidate_roster_profiles').upsert(pending.slice(i,i+400),{onConflict:'source_key',ignoreDuplicates:true}).abortSignal(signal);
        if(error) throw error;
      }
      const all=pending.length ? await registryPages<Profile>('equidate_roster_profiles',fields,'number',{},signal):current;
      if(!signal.aborted){setRecords(all.map(r=>!r.edited && seeds.has(r.source_key) ? {...r,...seeds.get(r.source_key)!}:r));setRejected(denied);setInfo(labels);setReference(seeds);setHorseFacts(facts);}
    })().catch(e=>{if(!signal.aborted)setError(e.message ?? 'No pudimos cargar el padrón.');}).finally(()=>{if(!signal.aborted)setBusy(false);});
    return ()=>controller.abort();
  },[enabled,contests,knownHorseFacts,epoch,loadingAssociations,associationError,data.isLoading,data.dataError,data.startListsError,data.resultsError]);
  return {records,rejected,info,reference,horseFacts,busy:enabled&&busy,error,refresh};
}
