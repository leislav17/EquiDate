import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { makeDisplayCatalog, type DisplayCatalog, type DisplayLabel } from '../utils/displayCatalog';
const fallback=makeDisplayCatalog();
const Labels=createContext({...fallback, refresh:()=>{}});
export function CompetitionLabelsProvider({children}:{children:ReactNode}){
 const [catalog,setCatalog]=useState<DisplayCatalog|null>(null);
 const [epoch,setEpoch]=useState(0);
 const refresh=useCallback(()=>setEpoch(x=>x+1),[]);
 useEffect(()=>{
  if(!isSupabaseConfigured())return;
  const stop=new AbortController();
  void supabase.rpc('equidate_display_catalog').abortSignal(stop.signal).then(({data,error})=>{
    if(!stop.signal.aborted&&!error&&data&&Array.isArray(data.clubs)&&Array.isArray(data.categories))setCatalog(data);
  },()=>{});
  return ()=>stop.abort();
 },[epoch]);
 const labels=useMemo(()=>({...makeDisplayCatalog(catalog),refresh}),[catalog,refresh]);
 return <Labels.Provider value={labels}>{children}</Labels.Provider>;
}
export const useCompetitionLabels=()=>useContext(Labels);

export function CompactLabel({label,compact=true,container=false}:{label:DisplayLabel;compact?:boolean;container?:boolean}){
 if(!compact||label.name===label.short)return <>{label.name}</>;
 return <><span className={container?'hidden @min-[36rem]:inline':'hidden sm:inline'}>{label.name}</span>
 <abbr title={label.name} className={container?'no-underline @min-[36rem]:hidden':'no-underline sm:hidden'}>{label.short}</abbr></>;
}
export function ClubCategoryLine({club,category,compact=true,container=false,clubFirst=false,fullCategory=false}:{
 club?:string|null;category?:string|null;compact?:boolean;container?:boolean;clubFirst?:boolean;fullCategory?:boolean;
}){
 const labels=useCompetitionLabels();
 const c=labels.club(club), k=labels.category(category);
 const clubText=c.name?<CompactLabel label={c} compact={compact} container={container}/>:null;
 const categoryText=k.name?<CompactLabel label={k} compact={compact&&!fullCategory} container={container}/>:null;
 return <>{clubFirst?clubText:categoryText}{c.name&&k.name?' · ':null}{clubFirst?categoryText:clubText}</>;
}
