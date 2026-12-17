import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useCompetitionLabels } from '../CompetitionLabels';
import type { DisplayRecord } from '../../utils/displayCatalog';
type Row=DisplayRecord & {id:string};
const empty={id:'',name:'',code:'',aliases:''};
const field='mt-1 block w-full rounded border border-neutral-300 p-2';
export function ClubCatalogManager(){
 const [rows,setRows]=useState<Row[]>([]);
 const [query,setQuery]=useState('');
 const [draft,setDraft]=useState(empty);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const {refresh}=useCompetitionLabels();
 async function load(){
  const r=await supabase.from('equidate_club_catalog').select('id,name,code,aliases').order('name').limit(1000);
  if(r.error){setError('No se pudo abrir el catálogo de clubes.');return;}
  setRows(r.data??[]);
 }
 useEffect(()=>{void load();},[]);
 async function save(event:FormEvent){
  event.preventDefault();
  if(busy)return;
  setBusy(true);setError('');
  const payload={name:draft.name.trim(),code:draft.code.trim().toLocaleUpperCase('es-AR')||null,
    aliases:[...new Set(draft.aliases.split(',').map(x=>x.trim()).filter(Boolean))]};
  try{
   const key=(s:string)=>s.toLocaleLowerCase('es-AR').normalize('NFD').replace(/\p{M}|[^\p{L}\p{N}]/gu,'');
   const proposed=new Set([payload.name,payload.code??'',...payload.aliases].map(key).filter(Boolean));
   if(rows.some(row=>row.id!==draft.id&&[row.name,row.code??'',...row.aliases].some(a=>proposed.has(key(a))))) {
     setError('Ese nombre, sigla o equivalente ya pertenece a otro club. Revisá el catálogo.');
     return;
   }
   const r=draft.id ? await supabase.from('equidate_club_catalog').update(payload).eq('id',draft.id).select('id').single()
    : await supabase.from('equidate_club_catalog').insert(payload).select('id').single();
   if(r.error){setError(r.error.code==='23505'?'Ese nombre o sigla ya existe.':'No se pudo guardar el club.');return;}
   setDraft(empty);await load();refresh();
  }finally{setBusy(false);}
 }
 const search=query.trim().toLocaleLowerCase('es-AR');
 const shown=rows.filter(row=>[row.name,row.code,...row.aliases].join(' ').toLocaleLowerCase('es-AR').includes(search));
 return <section className="space-y-4">
  {error&&<p role="alert" className="text-red-700">{error}</p>}
  <form onSubmit={save} className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
   <fieldset disabled={busy} className="space-y-3">
    <legend className="font-semibold">{draft.id?'Editar club':'Agregar club'}</legend>
    <label className="block text-sm">Nombre oficial<input className={field} required maxLength={200} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    <label className="block text-sm">Sigla para pantallas chicas<input className={field} maxLength={24} value={draft.code} onChange={e=>setDraft({...draft,code:e.target.value})}/></label>
    <label className="block text-sm">Otros nombres o siglas (separados por comas)<input className={field} value={draft.aliases} onChange={e=>setDraft({...draft,aliases:e.target.value})}/></label>
    <div className="flex gap-3"><button className="rounded bg-[#123E59] px-4 py-2 font-semibold text-white" type="submit">Guardar club</button>
    {draft.id&&<button className="px-4 py-2" type="button" onClick={()=>setDraft(empty)}>Cancelar</button>}</div>
   </fieldset>
  </form>
  <label className="block">Buscar club o sigla<input className={field} type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
  <ul className="divide-y rounded-xl border border-neutral-200 bg-white">
    {shown.slice(0,50).map(row=><li className="flex items-center justify-between gap-3 p-3" key={row.id}>
     <span>{row.name}{row.code?' · '+row.code:''}</span><button type="button" className="font-semibold underline" disabled={busy} onClick={()=>setDraft({id:row.id,name:row.name,code:row.code??'',aliases:row.aliases.join(', ')})}>Editar</button>
    </li>)}
  </ul>
  {shown.length>50&&<p className="text-sm text-neutral-600">Se muestran 50 de {shown.length}. Buscá un nombre o una sigla para acotar.</p>}
 </section>;
}
