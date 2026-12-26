import {useEffect,useState} from 'react';
import {publicReadClient} from '../lib/supabase';
import {PUBLIC_REFRESH_EVENT} from '../utils/publicRefresh';
import type {LiveChampionshipDefinition} from '../utils/summerChampionship';

export function useLiveChampionshipDefinitions(eventId?:string|null, enabled=true){
 const [state,setState]=useState<{eventId:string;definitions:LiveChampionshipDefinition[]}>({eventId:'',definitions:[]});
 useEffect(()=>{
  if(!eventId||!enabled)return;
  let active=true;let controller:AbortController|undefined;let timer:ReturnType<typeof setTimeout>;
  const refresh=async()=>{
   clearTimeout(timer);if(!active||controller||document.hidden||navigator.onLine===false)return;
   controller=new AbortController();
   const timeout=setTimeout(()=>controller?.abort(),8000);
   try{
    const {data,error}=await publicReadClient().rpc('equidate_live_championships',{p_event_id:eventId}).abortSignal(controller.signal);
    if(active&&!error)setState({eventId,definitions:(data??[]) as LiveChampionshipDefinition[]});
   }catch{/* Preserve last confirmed definition. */}
   finally{clearTimeout(timeout);controller=undefined;if(active&&!document.hidden)timer=setTimeout(refresh,30000);}
  };
  void refresh();document.addEventListener('visibilitychange',refresh);window.addEventListener(PUBLIC_REFRESH_EVENT,refresh);
  return()=>{active=false;clearTimeout(timer);controller?.abort();document.removeEventListener('visibilitychange',refresh);window.removeEventListener(PUBLIC_REFRESH_EVENT,refresh);};
 },[eventId,enabled]);
 return state.eventId===eventId&&enabled?state.definitions:[];
}
