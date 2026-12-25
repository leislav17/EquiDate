import { useEffect, useMemo, useState } from 'react';
import { useEquestrian } from '../context/EquestrianContext';
import { publicReadClient } from '../lib/supabase';
import { PUBLIC_REFRESH_EVENT } from '../utils/publicRefresh';
import { SUMMER_EVENT_ID, summerSeriesFor, startedSummerSeries } from '../utils/summerChampionship';

// Poll only identifiers, only while the Copa de Verano view is open and visible.
export function useSummerChampionshipAvailability(eventId?:string|null,classNumber?:string,enabled=true) {
  const {classes,resultHeads,documents}=useEquestrian();
  const series=classNumber?summerSeriesFor(eventId??'',classNumber):undefined;
  const relevant=useMemo(()=>eventId===SUMMER_EVENT_ID&&enabled?classes.filter(c=>c.eventId===eventId&&summerSeriesFor(c.eventId,c.number)&&(!classNumber||!!series&&(series[1] as readonly string[]).includes(c.number))):[],[eventId,enabled,classes,classNumber,series]);
  const ids=relevant.map(c=>c.id).sort().join(',');
  const [snapshot,setSnapshot]=useState<{ids:string;started:string[]}>({ids:'',started:[]});
  useEffect(()=>{
    if(!ids)return;
    let active=true;let request:AbortController|undefined;let timer:ReturnType<typeof setTimeout>;
    const refresh=async()=>{
      clearTimeout(timer);if(!active||request||document.hidden||navigator.onLine===false)return;
      request=new AbortController();
      const timeout=setTimeout(()=>request?.abort(),8000);
      const client=publicReadClient();const values=ids.split(',');
      try{
        const [live,official]=await Promise.all([
          client.from('live_result_starts').select('class_id').eq('public_visible',true).in('class_id',values).abortSignal(request.signal),
          client.from('championship_stage_points').select('class_id').eq('published',true).in('class_id',values).abortSignal(request.signal),
        ]);
        if(active&&!live.error&&!official.error)setSnapshot({ids,started:[...(live.data??[]),...(official.data??[])].map(r=>r.class_id)});
      }catch{/* On a transient failure keep the previous confirmed state. */}
      finally {clearTimeout(timeout);request=undefined;if(active&&!document.hidden)timer=setTimeout(refresh,30000);}
    };
    void refresh();document.addEventListener('visibilitychange',refresh);window.addEventListener(PUBLIC_REFRESH_EVENT,refresh);
    return()=>{active=false;clearTimeout(timer);request?.abort();document.removeEventListener('visibilitychange',refresh);window.removeEventListener(PUBLIC_REFRESH_EVENT,refresh);};
  },[ids]);
  return useMemo(()=>{
    const known=new Set(snapshot.ids===ids?snapshot.started:[]);
    resultHeads.forEach(r=>{if(r.version_id)known.add(r.class_id);});
    documents.forEach(d=>{if(d.eventId===eventId&&d.type==='RESULT'&&d.classId)known.add(d.classId);});
    return startedSummerSeries(relevant,known);
  },[snapshot,ids,relevant,resultHeads,documents,eventId]);
}
