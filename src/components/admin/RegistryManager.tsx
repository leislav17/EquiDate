import { useCompetitionLabels } from '../CompetitionLabels';
import { competitionCategoryLabel } from '../../utils/competitionCategories';
import { useMemo, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Check, Pencil, Plus, X } from 'lucide-react';
import { navigate } from '../../utils/navigation';
import { supabase } from '../../lib/supabase';
import { useNumberedRegistry } from '../../hooks/useNumberedRegistry';
import { findProfiles, mainProfile, pairKey, profileLabel, rosterFields, rosterNormalize, type Profile, type RegistryFields } from '../../utils/numberedRegistry';
import { nextFeaFilter, nextRosterSort, passesFeaFilter, rosterSortColumns, sortRosterTable, type FeaFilter, type RosterSort, type RosterSortColumn } from '../../utils/rosterTable';
import { clubDirectory, registryClubSearch } from '../../utils/registryClubs';
import { matchKey } from '../../utils/feaVerification';
import { type RegistryKind } from '../../utils/registry';
import { RiderSearch } from '../public/RiderSearch';
import { RosterPending } from './RosterPending';
import { RosterDialog, rosterButton, rosterInput, rosterPrimary } from './RosterControls';

const names={name:'Nombre',club:'Club',category:'Categoría'};
const PAGE=30;
const headerButton='inline-flex min-h-11 items-center gap-1.5 rounded px-1 text-left font-semibold hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
const feaLabel={all:'Todos',checked:'Con tilde',unchecked:'Sin tilde'};
const sortColumns=Object.entries(rosterSortColumns) as [RosterSortColumn,string][];
export function RegistryManager(){
 const labels=useCompetitionLabels();
 const {records,rejected,info,reference,horseFacts,error,busy:reading,refresh}=useNumberedRegistry();
 const [tab,setTab]=useState<RegistryKind|'clubs'>('rider');
 const kind:RegistryKind=tab==='horse'?'horse':'rider';
 const [clubQuery,setClubQuery]=useState('');
 const [query,setQuery]=useState('');
 const [page,setPage]=useState(0);
 const [feaFilter,setFeaFilter]=useState<FeaFilter>('all');
 const [sort,setSort]=useState<RosterSort>(null);
 const [active,setActive]=useState<Profile|null>(null);
 const [draft,setDraft]=useState<RegistryFields|null>(null);
 const [target,setTarget]=useState<Profile|null>(null);
 const [number,setNumber]=useState('');
 const [keepOther,setKeepOther]=useState(false);
 const [copyFields,setCopyFields]=useState<(keyof RegistryFields)[]>([]);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [failure,setFailure]=useState('');
 const [showLegacy,setShowLegacy]=useState(false);
 const [showPending,setShowPending]=useState(false);
 const [showHistory,setShowHistory]=useState(false);
 const [history,setHistory]=useState<{id:number;action:string;source:number;target:number;created_at:string}[]>([]);
 const byNumber=useMemo(()=>new Map(records.map(r=>[r.number,r])),[records]);
 const aliases=useMemo(()=>{
   const map=new Map<number,Profile[]>();
   for(const r of records) {const root=mainProfile(byNumber,r.number); if(!root)continue; const items=map.get(root.number)??[];items.push(r);map.set(root.number,items);}
   return map;
 },[records,byNumber]);
 const feaRoots=useMemo(()=>{
   const roots=new Set<number>();
   const localKeys=new Map<string,Set<number>>();
   const feaKeys=new Map<string,number>();
   for(const r of records){
     const root=mainProfile(byNumber,r.number);
     if(!root)continue;
     const raw=reference.get(r.source_key);
     const key=matchKey(r,r.kind);
     if(r.source_key.startsWith('fea:')&&info.has(r.source_key)){
       const rawKey=raw ? matchKey(raw,r.kind):null;
       if(rawKey && rawKey===matchKey(root,r.kind))roots.add(root.number);
       else if(!root.edited && !r.edited && root.number===r.number) roots.add(root.number);
       if(rawKey)feaKeys.set(rawKey,(feaKeys.get(rawKey)??0)+1);
     }else if(key){
       const numbers=localKeys.get(key)??new Set<number>();numbers.add(root.number);localKeys.set(key,numbers);
     }
   }
   for(const [k,numbers] of localKeys)if(numbers.size===1&&feaKeys.get(k)===1)for(const n of numbers)roots.add(n);
   return roots;
 },[records,info,reference,byNumber]);
 const directory=useMemo(()=>{
   const clubs=[...labels.clubRows.map(c=>c.name),...records.map(r=>r.club),
      ...[...reference.values()].map(r=>r.club),...[...horseFacts.values()].map(f=>f.club)];
   const unique=new Map(clubDirectory(clubs).map(c=>{
       const match=labels.club(c.name);
       return [rosterNormalize(match.name),{name:match.name,abbreviation:match.short===match.name?null:match.short}];
   }));
   return [...unique.values()].sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'}));
 },[records,reference,horseFacts,labels]);
 const shownClubs=useMemo(()=>{const words=rosterNormalize(clubQuery).split(' ').filter(Boolean);const exact=labels.club(clubQuery).name;return directory.filter(c=>rosterNormalize(c.name)===rosterNormalize(exact)||words.every(w=>rosterNormalize([c.name,c.abbreviation,registryClubSearch(c.name)].filter(Boolean).join(' ')).includes(w)));},[directory,clubQuery,labels]);
 const filtered=useMemo(()=>{
   const tokens=rosterNormalize(query).split(' ').filter(Boolean);
   const label=labels.club(query);
   const exactClub=label.name&&directory.some(c=>rosterNormalize(c.name)===rosterNormalize(label.name))?label:null;
   const rows=records.filter(r=>{
     if(r.kind!==kind||r.merged_into!=null||!passesFeaFilter(feaFilter,feaRoots.has(r.number)))return false;
     const linked=aliases.get(r.number)??[r];
     const fallbackClub=r.club ? undefined : horseFacts.get(r.source_key)?.club;
     if(exactClub)return linked.some(x=>labels.club(x.club).name===exactClub.name)||labels.club(fallbackClub).name===exactClub.name;
     const fields=linked.flatMap(x=>[x.name,registryClubSearch(x.club),labels.club(x.club).name,labels.club(x.club).short,x.category,labels.category(x.category).name,labels.category(x.category).short,String(x.number)]);
     const haystack=rosterNormalize([...fields,registryClubSearch(fallbackClub),labels.club(fallbackClub).name,labels.club(fallbackClub).short].join(' '));
     return tokens.every(t=>haystack.includes(t));
   }).map(r=>{
     const club=labels.club(r.club||horseFacts.get(r.source_key)?.club);
     return {record:r,number:r.number,name:r.name,club:club.name,clubAbbreviation:club.short===club.name?null:club.short,
       category:labels.category(r.category||horseFacts.get(r.source_key)?.category).name,origin:info.get(r.source_key)||'EquiDate'};
   });
   return sortRosterTable(rows,sort);
 },[query,aliases,records,kind,feaFilter,feaRoots,horseFacts,info,sort,labels,directory]);
 const current=active ? byNumber.get(active.number) ?? active : null;
 const matches=useMemo(()=>current ? findProfiles(records,(aliases.get(current.number)??[current]).map(x=>x.name),kind,current.number,new Set(rejected.map(x=>pairKey(x.lo,x.hi)))):[],[records,current,kind,rejected,aliases]);
 function open(row:Profile|null){setActive(row);setDraft(row?{name:row.name,club:row.club,category:row.category}:{name:'',club:null,category:null});setNumber('');setFailure('');setTarget(null);setKeepOther(false);setCopyFields([]);}
 function close(){setDraft(null);setActive(null);setTarget(null);setFailure('');}
 async function action(fn:()=>Promise<void>){setBusy(true);setFailure('');setNotice('');try{await fn();}catch(e){setFailure((e as Error).message || 'No se pudo guardar.');}finally{setBusy(false);}}
 async function save(e:FormEvent){e.preventDefault();if(!draft)return;await action(async()=>{
   const changes={name:draft.name.trim(),club:draft.club?.trim()||null,category:draft.category?.trim()||null};
   const res=current ? await supabase.rpc('equidate_roster_edit',{profile_number:current.number,expected_revision:current.revision,proposed:changes})
    : await supabase.from('equidate_roster_profiles').insert({...changes,kind,source_key:'local:'+crypto.randomUUID()});
   if(res.error)throw res.error;close();refresh();setNotice('Ficha guardada.');
 });}
 async function decide(s:Profile,t:Profile,decision:'merge'|'reject'|'undo'){await action(async()=>{
   const {error}=await supabase.rpc('equidate_roster_decide',{source_number:s.number,target_number:t.number,source_revision:s.revision,target_revision:t.revision,decision,selected_fields:decision==='merge'?Object.fromEntries(copyFields.map(k=>[k,s[k]])):null});
   if(error)throw error;
   if(decision==='merge')close();
   if(decision==='undo')setShowHistory(false);
   setTarget(null);refresh();setNotice(decision==='reject'?'Las fichas quedaron separadas.':decision==='undo'?'Unión deshecha.':'Fichas unidas. Se conservan los nombres alternativos.');
 });}
 const pageIndex=Math.min(page,Math.max(0,Math.ceil(filtered.length/PAGE)-1));
 const possibleNumber=Number(number);
 const manual=Number.isSafeInteger(possibleNumber) ? mainProfile(byNumber,possibleNumber):undefined;
 return <section className="equidate-container space-y-4 py-6">
   <button type="button" className={rosterButton} onClick={()=>navigate('/admin')}><ArrowLeft size={16}/> Volver al panel</button>
   <h1 className="font-display text-2xl font-black text-[#123E59]">Padrón</h1>
   <div className="flex flex-wrap gap-2">
    {(['rider','horse','clubs'] as const).map(k=><button type="button" key={k} aria-pressed={tab===k} className={k===tab?rosterPrimary:rosterButton} onClick={()=>{setTab(k);setPage(0);}}>{k==='rider'?'Jinetes':k==='horse'?'Caballos':'Clubes'}</button>)}
    <button type="button" className={showPending?rosterPrimary:rosterButton} aria-expanded={showPending} onClick={()=>setShowPending(v=>!v)}>Pendientes de vincular</button>
    {tab!=='clubs'&&<>
    <button type="button" className={rosterButton} disabled={reading||!!error} onClick={()=>open(null)}><Plus size={16}/> Agregar {kind==='rider'?'jinete':'caballo'}</button>
    <button type="button" className={rosterButton} onClick={()=>void action(async()=>{const r=await supabase.from('equidate_roster_history').select('id,action,source,target,created_at').order('id',{ascending:false}).limit(50);if(r.error)throw r.error;setHistory(r.data);setShowHistory(true);})}>Historial de uniones</button>
    {kind==='rider'&&<button type="button" className={rosterButton} onClick={()=>setShowLegacy(true)}>Asociaciones anteriores</button>}
    </>}
   </div>
   {showPending&&<RosterPending records={records} refreshRoster={refresh}/>}
   {showLegacy&&<RosterDialog title="Asociaciones anteriores de jinetes" close={()=>{setShowLegacy(false);refresh();}}><RiderSearch admin /></RosterDialog>}
   {tab==='clubs'? <label className="block font-semibold">Buscar club por nombre o sigla<input type="search" className={rosterInput} value={clubQuery} onChange={e=>setClubQuery(e.target.value)}/></label>
    :<label className="block font-semibold">Buscar por nombre, club, categoría o número<input type="search" className={rosterInput} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label>}
   {reading&&<p role="status">Cargando padrón…</p>}
   {error&&<div role="alert" className="space-y-2"><p>{error}</p><button className={rosterButton} onClick={refresh}>Reintentar</button></div>}
   {notice&&<p role="status">{notice}</p>}{failure&&!draft&&!showHistory&&<p role="alert">{failure}</p>}
   {!reading&&!error&&tab==='clubs'&&<section aria-label="Clubes" className="space-y-3">
    <div className="overflow-auto rounded-xl border border-neutral-200 bg-white">
     <table className="w-full text-left text-sm">
      <thead className="bg-[#123E59] text-white"><tr><th scope="col" className="px-3 py-2">Club</th><th scope="col" className="px-3 py-2">Sigla</th></tr></thead>
      <tbody className="divide-y divide-neutral-200">{shownClubs.map(c=><tr key={c.name}><td className="uppercase px-3 py-2 font-semibold">{c.name}</td><td className="px-3 py-2">{c.abbreviation??<span className="text-neutral-500">Sin confirmar</span>}</td></tr>)}</tbody>
     </table>
     {!shownClubs.length&&<p className="p-3 text-sm text-neutral-600">No encontré clubes con esa búsqueda.</p>}
    </div>
    <p role="status" className="text-sm text-neutral-600">{shownClubs.length} clubes</p>
   </section>}
   {!reading&&!error&&tab!=='clubs'&&<><div className="overflow-auto rounded-xl border border-neutral-200 bg-white"><table className="w-full text-left text-sm">
    <thead className="bg-[#123E59] text-white"><tr>
     {sortColumns.map(([column,label])=>{
       const direction=sort?.column===column?sort.direction:undefined;
       const Icon=direction==='ascending'?ArrowUp:direction==='descending'?ArrowDown:ArrowUpDown;
       const next=nextRosterSort(sort,column);
       const action=next?.direction==='ascending'?'orden ascendente':next?.direction==='descending'?'orden descendente':'quitar orden';
       return <th key={column} className="px-2" scope="col" aria-sort={direction}>
        <button type="button" className={headerButton} aria-label={label+': '+action} title={action} onClick={()=>{setSort(current=>nextRosterSort(current,column));setPage(0);}}>
         {label}<Icon size={14} aria-hidden="true" className={direction?'':'opacity-60'}/>
        </button>
       </th>;
     })}
     <th className="px-2" scope="col">
      <button type="button" className={headerButton} aria-label={'FEA: '+feaLabel[feaFilter]+'. Mostrar '+feaLabel[nextFeaFilter(feaFilter)].toLowerCase()} onClick={()=>{setFeaFilter(current=>nextFeaFilter(current));setPage(0);}}>
       FEA <span aria-hidden="true" className="inline-flex items-center gap-1 whitespace-nowrap">
        {feaFilter!=='unchecked'&&<Check size={14}/>}
        {feaFilter!=='checked'&&<span className="size-2.5 rounded-full border border-current"/>}
       </span>
      </button>
     </th>
     <th className="px-3 py-2" scope="col">Editar</th>
    </tr></thead>
    <tbody className="divide-y divide-neutral-200">{filtered.slice(pageIndex*PAGE,(pageIndex+1)*PAGE).map(({record:r,club,clubAbbreviation,category,origin})=><tr key={r.number}>
     <td className="px-3 py-2">#{r.number}</td><td className="uppercase px-3 py-2 font-semibold">{r.name}</td><td className="px-3 py-2">{clubAbbreviation?<><span className="uppercase hidden sm:inline">{club}</span><span className="sm:hidden" title={club}><span aria-hidden="true"><span className="uppercase">{clubAbbreviation}</span></span><span className="uppercase sr-only">{club}</span></span></>:<span className="uppercase">{club}</span>}{!r.club&&horseFacts.get(r.source_key)?.club&&<small className="block text-neutral-500">Del binomio</small>}</td><td className="px-3 py-2"><span className="uppercase">{category}</span>{!r.category&&horseFacts.get(r.source_key)?.category&&<small className="block text-neutral-500">Del binomio</small>}</td>
     <td className="px-3 py-2">{origin}</td>
     <td className="px-3 py-2">{feaRoots.has(r.number)&&<span role="img" aria-label="Referencia FEA"><Check size={16}/></span>}</td>
     <td className="px-3 py-2"><button type="button" className={rosterButton} aria-label={'Editar '+r.name} onClick={()=>open(r)}><Pencil size={16}/></button></td>
    </tr>)}</tbody></table>{!filtered.length&&<p className="p-3 text-sm text-neutral-600">No hay fichas con estos filtros.</p>}</div>
    <div className="flex items-center justify-between gap-2"><button className={rosterButton} disabled={!pageIndex} onClick={()=>setPage(pageIndex-1)}>Anterior</button><p role="status">{filtered.length} fichas</p><button className={rosterButton} disabled={(pageIndex+1)*PAGE>=filtered.length} onClick={()=>setPage(pageIndex+1)}>Siguiente</button></div></>}
   {draft&&<RosterDialog title={current?'Editar '+profileLabel(current):'Nueva ficha'} close={close} busy={busy}>
     <form onSubmit={e=>void save(e)} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">{rosterFields.map(k=><label key={k}>{names[k]}<input className={rosterInput} value={draft[k]??''} required={k==='name'} maxLength={k==='category'?100:300} onChange={e=>setDraft({...draft,[k]:e.target.value})} disabled={busy}/></label>)}</div>
      <button type="submit" className={rosterPrimary} disabled={busy||!draft.name.trim()}>Guardar ficha</button>
     </form>
     {current&&<div className="mt-5 space-y-3 border-t pt-4"><h3 className="font-bold text-[#123E59]">Posibles duplicados</h3>
      {matches.length===0&&<p className="text-sm">No hay coincidencias sugeridas.</p>}
      {matches.map(({profile:r,score})=><div key={r.number} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"><div><strong className="uppercase">{profileLabel(r)}</strong><p className="uppercase text-sm">{[r.club,r.category].filter(Boolean).join(' · ')}</p><p className="text-xs text-neutral-600">{score===3?'Mismo nombre':score===2?'Mismo nombre en otro orden':'Nombre parecido'}</p></div>
       <div className="flex flex-wrap gap-2"><button className={rosterButton} disabled={busy} onClick={()=>{setTarget(r);setKeepOther(false);setCopyFields([]);}}><Check size={16}/> Revisar unión</button><button className={rosterButton} disabled={busy} onClick={()=>void decide(current,r,'reject')}><X size={16}/> No es el mismo</button></div></div>)}
      <label className="block">Vincular por número<input className={rosterInput} inputMode="numeric" value={number} onChange={e=>setNumber(e.target.value)}/></label>
      <button className={rosterButton} disabled={busy||!manual||manual.kind!==kind||manual.number===current.number} onClick={()=>{if(manual){setTarget(manual);setKeepOther(false);setCopyFields([]);}}}>Ver ficha {manual&&manual.kind===kind&&manual.number!==current.number?profileLabel(manual):''}</button>
      {target&&<div className="space-y-2 rounded-lg border border-[#123E59]/40 bg-slate-50 p-3"><h4 className="font-bold">Confirmar unión</h4>
       {[current,target].map((r,i)=><label className="flex min-h-11 items-center gap-2" key={r.number}><input type="radio" name="keep-roster" checked={keepOther===(i===1)} onChange={()=>{setKeepOther(i===1);setCopyFields([]);}}/><span>Conservar {profileLabel(r)}{r.club?' · '+r.club:''}{r.category?' · '+competitionCategoryLabel(r.category):''}</span></label>)}
       <p className="text-sm">Si querés tomar algún dato de la otra ficha, marcalo acá:</p>
       {rosterFields.filter(k=>(keepOther?current:target)[k] !== (keepOther?target:current)[k]).map(k=><label className="flex min-h-11 items-center gap-2 text-sm" key={k}><input type="checkbox" checked={copyFields.includes(k)} onChange={e=>setCopyFields(e.target.checked?[...copyFields,k]:copyFields.filter(x=>x!==k))}/>{names[k]}: {(k==='category'?competitionCategoryLabel((keepOther?target:current)[k]):(keepOther?target:current)[k])||'—'} → {(k==='category'?competitionCategoryLabel((keepOther?current:target)[k]):(keepOther?current:target)[k])||'—'}</label>)}
       <button className={rosterPrimary} disabled={busy} onClick={()=>void decide(keepOther?current:target,keepOther?target:current,'merge')}>Confirmar unión</button>
      </div>}
      {(aliases.get(current.number)??[]).length>1&&<p className="text-sm">Nombres alternativos: {(aliases.get(current.number)??[]).filter(x=>x.number!==current.number).map(x=>x.name).join(' · ')}</p>}
     </div>}
     {failure&&<p role="alert" className="mt-2 text-red-700">{failure}</p>}
   </RosterDialog>}
   {showHistory&&<RosterDialog title="Historial de uniones" close={()=>setShowHistory(false)} busy={busy}>
    {history.length===0&&<p>No hay uniones registradas todavía.</p>}
    {history.map(h=>{const s=byNumber.get(h.source),t=byNumber.get(h.target);return <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-3"><span>{h.action==='merge'?'Unión':'Reversión'} · {s?profileLabel(s):h.source} → {t?profileLabel(t):h.target}</span>{h.action==='merge'&&s&&t&&s.merged_into===t.number&&t.merged_into==null&&history.find(x=>x.source===h.source)?.id===h.id&&<button className={rosterButton} disabled={busy} onClick={()=>{if(window.confirm('¿Volver a separar estas fichas?'))void decide(s,t,'undo');}}>Deshacer unión</button>}</div>;})}
    {failure&&<p role="alert" className="mt-2 text-red-700">{failure}</p>}
   </RosterDialog>}
 </section>;
}
