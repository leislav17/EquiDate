import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { liveEntryMatches } from '../../utils/liveEntryPosition';
import { supabase } from '../../lib/supabase';
import { podiumPlaces, podiumReady, togglePodiumPlace, type PodiumPlace, type PodiumSelection } from '../../utils/championshipFinal';

type CupCategory = { key: string; label: string; entries: string[] };
type CupState = { enabled:boolean; visible:boolean; selections:Record<string,PodiumSelection>; published_category:string|null; published_category_key?:string|null; categories:CupCategory[] };
const blank:CupState={enabled:false,visible:false,selections:{},published_category:null,categories:[]};
const linkButton='inline-flex min-h-10 items-center rounded-lg border border-[#123E59] px-3 text-sm font-bold text-[#123E59] disabled:opacity-50';

function normalize(value: CupState | null | undefined): CupState {
  if(!value)return blank;
  return {enabled:value.enabled===true,visible:value.visible===true,
    selections:value.selections??{},published_category:value.published_category??null,published_category_key:value.published_category_key??null,categories:value.categories??[]};
}

export function ChampionshipFinalCheckbox({classId}:{classId:string}) {
  const [value,setValue]=useState<boolean|null>(null);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const abort=new AbortController();
    supabase.rpc('equidate_championship_final',{target_class:classId}).abortSignal(abort.signal).then(({data,error})=>{
      if(abort.signal.aborted)return;
      if(error){setError('No se pudo consultar si es una final de campeonato.');return;}
      setValue(normalize(data).enabled);
    });
    return ()=>abort.abort();
  },[classId]);
  const update=async(enabled:boolean)=>{
    setWorking(true);setError('');
    try{
      const {data,error}=await supabase.rpc('equidate_championship_final',{target_class:classId,action:'configure',set_enabled:enabled});
      if(error||!data)throw new Error();
      setValue(normalize(data).enabled);
    }catch{setError('No se pudo guardar la opción de campeonato.');}
    finally{setWorking(false);}
  };
  return <div className="rounded-xl border border-neutral-200 bg-white px-3 py-2">
    <label className="inline-flex min-h-9 items-center gap-2 text-sm font-bold text-[#123E59]"><input className="size-4 accent-[#A61E4D]" type="checkbox"
      checked={value===true} disabled={value===null||working} onChange={e=>void update(e.target.checked)}/>Final de campeonato</label>
    <p className="text-xs text-neutral-600">Habilita la selección manual del podio y su placa para OBS. Se guarda al cambiar la casilla.</p>
    {error&&<p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
  </div>;
}

export function useLiveChampionship(classId:string, revisionHint:string) {
  const [saved,setSaved]=useState<{classId:string; state:CupState}|null>(null);
  const [draft,setDraft]=useState<{classId:string; selections:Record<string,PodiumSelection>}|null>(null);
  const [categoryPick,selectCategory]=useState<{classId:string; key:string}|null>(null);
  const [change,setChange]=useState<{classId:string; busy:boolean; message:string; error:boolean}|null>(null);
  const currentClass=useRef(classId);
  currentClass.current=classId;
  const cup=saved?.classId===classId?saved.state:blank;
  const selections=draft?.classId===classId?{...cup.selections,...draft.selections}:cup.selections;
  const chosenCategory=cup.categories.find(category=>categoryPick?.classId===classId&&category.key===categoryPick.key)
    ?? cup.categories.find(category=>category.key===cup.published_category_key||category.label===cup.published_category) ?? cup.categories[0];
  const selectionFor=(key:string)=>selections[key]??{};
  const eligibleSelection=(category:CupCategory|undefined, selectionsByCategory = selections) => {
    if(!category)return {};
    const entries=new Set(category.entries);
    return Object.fromEntries(Object.entries(selectionsByCategory[category.key]??{}).filter(([,key])=>entries.has(key)));
  };
  const active=change?.classId===classId?change:null;
  useEffect(()=>{
    if(!classId)return;
    const abort=new AbortController();
    supabase.rpc('equidate_championship_final',{target_class:classId}).abortSignal(abort.signal).then(({data,error})=>{
      if(!abort.signal.aborted&&!error)setSaved({classId,state:normalize(data)});
    });
    return ()=>abort.abort();
  },[classId,revisionHint]);
  const categoryForEntry=(entryKey:string)=>cup.categories.find(category=>category.entries.includes(entryKey));
  const setPlace=(category:CupCategory,place:PodiumPlace,key:string,checked:boolean)=>{
    if(!cup.enabled||active?.busy||!category.entries.includes(key))return;
    setDraft(current=>{
      const next=current?.classId===classId?current.selections:{};
      const base=eligibleSelection(category,{...cup.selections,...next});
      return {classId,selections:{...next,[category.key]:togglePodiumPlace(base,place,key,checked)}};
    });
    selectCategory({classId,key:category.key});
    setChange(null);
  };
  const write=async(action:'save'|'publish'|'hide')=>{
    const selection=eligibleSelection(chosenCategory);
    if(!cup.enabled||active?.busy||(action!=='hide'&&!chosenCategory)||(action==='publish'&&!podiumReady(selection)))return;
    setChange({classId,busy:true,message:'',error:false});
    try{
      const {data,error}=await supabase.rpc('equidate_championship_final',{
        target_class:classId,action,...(action==='hide'?{}:{selection,category_key:chosenCategory!.key}),
      });
      if(error||!data)throw new Error();
      if(currentClass.current!==classId)return;
      setSaved({classId,state:normalize(data)});
      if(action!=='hide')setDraft(current=>{
        if(current?.classId!==classId)return current;
        const next={...current.selections};
        delete next[chosenCategory!.key];
        return {classId,selections:next};
      });
      setChange({classId,busy:false,message:action==='publish'?'Podio visible en OBS.':action==='hide'?'Podio oculto en OBS.':'Borrador guardado.',error:false});
    }catch{
      if(currentClass.current===classId)setChange({classId,busy:false,message:'No se guardó el podio. Revisá los binomios seleccionados y volvé a intentar.',error:true});
    }
  };
  return {classId,enabled:cup.enabled,visible:cup.visible,publishedCategory:cup.published_category,
    categories:cup.categories,chosenCategory,chooseCategory:(key:string)=>selectCategory({classId,key}),
    selectionFor,selection:eligibleSelection(chosenCategory),categoryForEntry,setPlace,write,
    busy:active?.busy===true,message:active?.message??'',error:active?.error===true};
}

type ChampionshipController=ReturnType<typeof useLiveChampionship>;

type PodiumBinomio={key:string;rider:string;horse:string;label:string};

function PodiumPicker({label,choices,selected,busy,pick,clear}:{
  label:string; choices:PodiumBinomio[]; selected?:PodiumBinomio; busy:boolean;
  pick:(key:string)=>void; clear:()=>void;
}){
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(12);
  const details=useRef<HTMLDetailsElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const summary=useRef<HTMLElement>(null);
  const filtered=choices.filter(row=>liveEntryMatches(query,row.rider,row.horse,row.label));
  return <div className="rounded-lg border border-neutral-200 p-2">
    <details ref={details} onToggle={e=>{
      if(e.currentTarget.open){setQuery('');setLimit(12);input.current?.focus({preventScroll:true});}
    }}>
      <summary ref={summary} className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded px-2 text-sm font-bold text-[#123E59] [&::-webkit-details-marker]:hidden">
        <span>{label}<span className="block text-xs font-normal text-neutral-600">{selected?`${selected.rider} · ${selected.horse}`:'Elegir binomio'}</span></span>
        <ChevronDown size={16} aria-hidden="true"/>
      </summary>
      <label className="mt-2 flex items-center gap-2 rounded border border-neutral-300 px-2">
        <Search size={16} aria-hidden="true"/>
        <input ref={input} type="search" className="min-h-10 w-full min-w-0 text-sm" placeholder="Jinete, caballo o número"
          aria-label={'Buscar binomio para '+label.toLocaleLowerCase('es-AR')} value={query} disabled={busy}
          onChange={e=>{setQuery(e.target.value);setLimit(12);}} onKeyDown={e=>{
            if(e.key==='Escape'){if(details.current)details.current.open=false;summary.current?.focus();}
          }}/>
      </label>
      <ul className="mt-1 max-h-52 divide-y divide-neutral-100 overflow-auto">
        {filtered.slice(0,limit).map(row=><li key={row.key}>
          <button type="button" disabled={busy} className="w-full rounded px-2 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50"
            onClick={()=>{pick(row.key);if(details.current)details.current.open=false;summary.current?.focus({preventScroll:true});}}>
            <span className="block font-semibold">{row.label?'#'+row.label+' · ':''}{row.rider}</span>
            <span className="block text-xs text-neutral-600">{row.horse}</span>
          </button>
        </li>)}
      </ul>
      {!filtered.length&&<p role="status" className="p-2 text-xs text-neutral-600">No se encontraron binomios.</p>}
      {filtered.length>limit&&<button type="button" className="min-h-9 px-2 text-sm font-bold text-[#123E59]" onClick={()=>setLimit(limit+12)}>Ver más</button>}
    </details>
    {selected&&<button type="button" disabled={busy} onClick={clear} className="min-h-8 px-2 text-xs font-bold text-[#A61E4D]">Quitar {label.toLocaleLowerCase('es-AR')}</button>}
  </div>;
}

export function ChampionshipPlateControls({championship,entryByKey,jumpOff=false}:{championship:ChampionshipController;entryByKey:ReadonlyMap<string,PodiumBinomio>;jumpOff?:boolean}){
  const href='/obs/campeonato/'+championship.classId;
  const [copy,setCopy]=useState(false);
  if(!championship.enabled)return null;
  const category=championship.chosenCategory;
  const choices=(category?.entries??[]).flatMap(key=>{const row=entryByKey.get(key);return row?[row]:[];});
  return <section id="podio-campeonato" className="mt-4 space-y-3 rounded-xl border border-neutral-200 bg-white p-3" aria-label="Resultado del campeonato">
    <h3 className="font-bold text-[#123E59]">Resultado del campeonato</h3>
    <p className="text-xs text-neutral-600">Elegí el binomio para cada puesto. {jumpOff&&'Podés elegir un binomio aunque no haya pasado al desempate.'} Esto no cambia los resultados de la prueba.</p>
    {championship.categories.length ? <label className="block max-w-sm text-sm font-semibold text-[#123E59]">Categoría para OBS
      <select className="mt-1 block min-h-10 w-full rounded-lg border border-neutral-300 bg-white px-2"
        value={championship.chosenCategory?.key??''} disabled={championship.busy}
        onChange={e=>championship.chooseCategory(e.target.value)}>
        {championship.categories.map(category=><option key={category.key} value={category.key}>{category.label}</option>)}
      </select>
    </label> : <p className="text-xs text-neutral-600">Todavía no hay binomios habilitados para marcar el podio.</p>}
    {category&&choices.length>0&&<div key={category.key} className="grid gap-2">
      {podiumPlaces.map(([place,label])=><PodiumPicker key={place} label={label} choices={choices}
        selected={entryByKey.get(championship.selection[place]??'')} busy={championship.busy}
        pick={key=>championship.setPlace(category,place,key,true)}
        clear={()=>{const key=championship.selection[place];if(key)championship.setPlace(category,place,key,false);}} />)}
    </div>}
    {category&&!choices.length&&<p className="text-xs text-neutral-600">Todavía no hay binomios habilitados en esta categoría.</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={linkButton} onClick={async()=>{
        const url=window.location.origin+href;
        try{await navigator.clipboard.writeText(url);setCopy(true);}
        catch{window.prompt('Copiá este enlace para OBS',url);}
      }}>{copy?'Enlace copiado':'Copiar enlace para OBS'}</button>
      <a className={linkButton} href={href+'?vista'} target="_blank" rel="noreferrer">Ver placa</a>
      <button type="button" disabled={championship.busy||!championship.chosenCategory} className={linkButton} onClick={()=>void championship.write('save')}>Guardar borrador</button>
      <button type="button" disabled={championship.busy||!podiumReady(championship.selection)} className="min-h-10 rounded-lg bg-[#A61E4D] px-3 text-sm font-bold text-white disabled:opacity-50"
        onClick={()=>void championship.write('publish')}>{championship.visible?'Actualizar placa en OBS':'Mostrar en OBS'}</button>
      {championship.visible&&<button type="button" disabled={championship.busy} className={linkButton} onClick={()=>void championship.write('hide')}>Ocultar de OBS</button>}
    </div>
    <p className="text-xs text-neutral-600">Fuente de navegador: 1920 × 1080 px. {championship.visible?`En OBS: ${championship.publishedCategory??'podio publicado'}.`:'La placa está oculta.'}</p>
    {championship.message&&<p role={championship.error?'alert':'status'} className={championship.error?'text-sm text-red-700':'text-sm text-green-700'}>{championship.message}</p>}
  </section>;
}
