import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useCompetitionLabels } from '../CompetitionLabels';
import { displayCatalogKey, type DisplayRecord } from '../../utils/displayCatalog';
import { blankClubDraft, clubAliasArrayLiteral, clubCatalogMatches, clubCatalogPayload, draftForClub, type ClubCatalogRow } from '../../utils/clubCatalogEditor';
import type { ClubRef } from '../../utils/registryClubs';
import { RosterDialog, rosterButton, rosterInput, rosterPrimary } from './RosterControls';

type EditableClub=DisplayRecord & {id?:string};
const PAGE=50;
export function ClubCatalogManager({discovered=[]}:{discovered?:readonly ClubRef[]}={}){
 const [rows,setRows]=useState<ClubCatalogRow[]>([]);
 const [query,setQuery]=useState('');
 const [page,setPage]=useState(0);
 const [draft,setDraft]=useState<typeof blankClubDraft|null>(null);
 const [original,setOriginal]=useState<EditableClub>();
 const [error,setError]=useState('');
 const [formError,setFormError]=useState('');
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const {refresh}=useCompetitionLabels();
 async function load(){
  setLoading(true);setError('');
  try{
   const all:ClubCatalogRow[]=[];
   for(let i=0;;i+=500){
    const r=await supabase.from('equidate_club_catalog').select('id,name,code,aliases').order('name').order('id').range(i,i+499);
    if(r.error)throw r.error;
    all.push(...r.data);
    if(r.data.length<500)break;
   }
   setRows(all);
  }catch{setError('No se pudo abrir el catálogo de clubes.');}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 function edit(row?:EditableClub){
  setOriginal(row);setDraft(row?draftForClub(row):blankClubDraft);setFormError('');setNotice('');
 }
 async function save(event:FormEvent){
  event.preventDefault();
  if(!draft||busy||loading||error)return;
  setBusy(true);setFormError('');
  try{
   const payload=clubCatalogPayload(draft,rows,original);
   let r;
   if(draft.id&&original){
    const update=supabase.from('equidate_club_catalog').update(payload)
      .eq('id',draft.id).eq('name',original.name).filter('aliases','eq',clubAliasArrayLiteral(original.aliases));
    r=await (original.code===null?update.is('code',null):update.eq('code',original.code)).select('id').maybeSingle();
   }else r=await supabase.from('equidate_club_catalog').insert(payload).select('id').maybeSingle();
   if(r.error)throw new Error(r.error.code==='23505'?'Ese nombre o sigla ya existe.':'No se pudo guardar el club.');
   if(!r.data){await load();throw new Error('El club cambió mientras lo editabas. Cerrá y volvé a abrirlo.');}
   setDraft(null);refresh();await load();setNotice('Club guardado.');
  }catch(e){setFormError((e as Error).message||'No se pudo guardar el club.');}
  finally{setBusy(false);}
 }
 const all=useMemo(()=>{
  const catalogKeys=new Set(rows.flatMap(row=>[row.name,row.code??'',...row.aliases].map(displayCatalogKey).filter(Boolean)));
  const inferred=new Map<string,EditableClub>();
  for(const row of discovered){
   const k=displayCatalogKey(row.name);
   if(k&&!catalogKeys.has(k)&&!inferred.has(k))inferred.set(k,{name:row.name,code:row.abbreviation,aliases:[]});
  }
  return [...rows,...inferred.values()].sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'}));
 },[rows,discovered]);
 const shown=all.filter(row=>clubCatalogMatches(row,query));
 const pageIndex=Math.min(page,Math.max(0,Math.ceil(shown.length/PAGE)-1));
 return <section aria-label="Clubes" className="space-y-4">
  <div className="flex flex-wrap items-end justify-between gap-3">
   <label className="block min-w-56 flex-1 font-semibold">Buscar club por nombre, sigla o variante<input type="search" className={rosterInput} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label>
   <button type="button" className={rosterButton} disabled={loading||!!error} onClick={()=>edit()}><Plus size={16}/> Agregar club</button>
  </div>
  {error&&<div role="alert"><p className="text-red-700">{error}</p><button type="button" className={rosterButton} onClick={()=>void load()}>Reintentar</button></div>}
  {notice&&<p role="status">{notice}</p>}
  {loading&&<p role="status">Cargando clubes…</p>}
  {!loading&&!error&&<>
   <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
    <table className="w-full text-left text-sm">
     <thead className="bg-[#123E59] text-white"><tr>
      <th scope="col" className="px-3 py-2">Club</th><th scope="col" className="px-3 py-2">Sigla</th>
      <th scope="col" className="px-3 py-2">Variantes</th><th scope="col" className="px-3 py-2">Editar</th>
     </tr></thead>
     <tbody className="divide-y divide-neutral-200">{shown.slice(pageIndex*PAGE,(pageIndex+1)*PAGE).map(row=><tr key={row.id??displayCatalogKey(row.name)}>
      <td className="px-3 py-2 font-semibold uppercase">{row.name}</td>
      <td className="px-3 py-2">{row.code??'—'}</td>
      <td className="px-3 py-2">{row.aliases.join(' · ')||'—'}</td>
      <td className="px-3 py-2"><button type="button" className={rosterButton} aria-label={'Editar '+row.name} onClick={()=>edit(row)}><Pencil size={16}/></button></td>
     </tr>)}</tbody>
    </table>
    {!shown.length&&<p className="p-3 text-sm text-neutral-600">No encontré clubes con esa búsqueda.</p>}
   </div>
   <div className="flex items-center justify-between gap-2">
    <button type="button" className={rosterButton} disabled={!pageIndex} onClick={()=>setPage(pageIndex-1)}>Anterior</button>
    <p role="status">{shown.length} clubes</p>
    <button type="button" className={rosterButton} disabled={(pageIndex+1)*PAGE>=shown.length} onClick={()=>setPage(pageIndex+1)}>Siguiente</button>
   </div>
  </>}
  {draft&&<RosterDialog title={original?'Editar club · '+original.name:'Agregar club'} close={()=>setDraft(null)} busy={busy}>
   <form onSubmit={e=>void save(e)} className="space-y-4">
    <fieldset disabled={busy} className="space-y-3">
     <label className="block font-semibold">Nombre oficial<input className={rosterInput} required maxLength={200} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
     <label className="block font-semibold">Sigla para pantallas chicas<input className={rosterInput} maxLength={24} value={draft.code} onChange={e=>setDraft({...draft,code:e.target.value})}/></label>
     <label className="block font-semibold">Variantes del nombre o la sigla
      <textarea className={rosterInput+' py-2'} rows={4} value={draft.aliases} onChange={e=>setDraft({...draft,aliases:e.target.value})}/></label>
     <p className="text-sm text-neutral-600">Una por línea. Los nombres y siglas anteriores quedan como variantes si los reemplazás.</p>
     {formError&&<p role="alert" className="text-red-700">{formError}</p>}
     <button className={rosterPrimary} type="submit">Guardar club</button>
    </fieldset>
   </form>
  </RosterDialog>}
 </section>;
}
