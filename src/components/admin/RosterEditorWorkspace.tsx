import { ClubCategoryLine } from '../CompetitionLabels';
import { useEffect,useState,type FormEvent } from 'react';
import { useEquestrian } from '../../context/EquestrianContext';
import { supabase } from '../../lib/supabase';
import { rosterButton,rosterPrimary,rosterInput,RosterDialog } from './RosterControls';
import type { Profile,RegistryFields } from '../../utils/numberedRegistry';
import type { RegistryKind } from '../../utils/registry';

const PAGE=30;
const blank:RegistryFields={name:'',club:null,category:null};
const labels={name:'Nombre',club:'Club',category:'Categoría'};
export function RosterEditorWorkspace() {
 const {logoutAdmin}=useEquestrian();
 const [kind,setKind]=useState<RegistryKind>('rider');
 const [term,setTerm]=useState('');
 const [page,setPage]=useState(0);
 const [epoch,setEpoch]=useState(0);
 const [rows,setRows]=useState<Profile[]>([]);
 const [total,setTotal]=useState(0);
 const [canEdit,setCanEdit]=useState<boolean|null>(null);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [selected,setSelected]=useState<Profile|null>(null);
 const [draft,setDraft]=useState<RegistryFields|null>(null);
 const [draftError,setDraftError]=useState('');
 useEffect(()=>{
  const ctrl=new AbortController();
  void supabase.rpc('equidate_can_edit_roster').abortSignal(ctrl.signal).then(({data,error})=>{
   if(!ctrl.signal.aborted)setCanEdit(!error&&data===true);
  });
  return ()=>ctrl.abort();
 },[epoch]);
 useEffect(()=>{
  if(!canEdit)return;
  setLoading(true);setError('');
  const ctrl=new AbortController();
  const key=term.trim().replace(/[%_]/g,'');
  let q=supabase.from('equidate_roster_profiles').select('number,kind,name,club,category,revision,source_key,edited,merged_into',{count:'exact'})
      .eq('kind',kind).is('merged_into',null);
  if(key)q=/^#?\d+$/.test(key)?q.eq('number',key.replace(/^#/,'')):q.ilike('name','%'+key+'%');
  const timer=window.setTimeout(()=>void q.order('number').range(page*PAGE,(page+1)*PAGE-1).abortSignal(ctrl.signal).then(({data,error,count})=>{
   if(ctrl.signal.aborted)return;
   setLoading(false);
   if(error){setError(error.message);setRows([]);return;}
   setRows((data??[]) as Profile[]);setTotal(count??0);
  }),200);
  return ()=>{clearTimeout(timer);ctrl.abort();};
 },[kind,canEdit,term,page,epoch]);
 function open(row:Profile|null) {
  setSelected(row);setDraft(row?{name:row.name,club:row.club,category:row.category}:blank);setDraftError('');setNotice('');
 }
 async function save(e:FormEvent) {
  e.preventDefault();
  if(!draft||!draft.name.trim()||busy)return;
  setBusy(true);setDraftError('');
  try {
   const fields={name:draft.name.trim(),club:draft.club?.trim()||null,category:kind==='rider'?draft.category?.trim()||null:undefined};
   const response=selected
     ? await supabase.rpc('equidate_roster_edit',{profile_number:selected.number,expected_revision:selected.revision,proposed:fields})
     : await supabase.from('equidate_roster_profiles').insert({...fields,kind,source_key:'local:'+crypto.randomUUID()});
   if(response.error)throw response.error;
   setDraft(null);setNotice('Ficha guardada.');setEpoch(n=>n+1);
  } catch(e){setDraftError((e as Error).message||'No se pudo guardar.');}
  finally{setBusy(false);}
 }
 return <section className="equidate-container space-y-4 py-6">
   <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="font-display text-2xl font-black text-[#123E59]">Padrón</h1><p className="text-sm text-slate-600">Editor de padrón</p></div><button className={rosterButton} onClick={()=>void logoutAdmin().catch(e=>setError(e.message))}>Cerrar sesión</button></header>
   {canEdit===null&&<p role="status">Verificando permiso…</p>}
   {canEdit===false&&<p role="alert">Esta cuenta ya no tiene acceso de edición al padrón.</p>}
   {error&&<p role="alert" className="text-red-700">{error}</p>}
   {canEdit&&<>
    <div className="flex flex-wrap gap-2">{(['rider','horse'] as const).map(k=><button key={k} aria-pressed={kind===k} className={kind===k?rosterPrimary:rosterButton} onClick={()=>{setKind(k);setPage(0);setTerm('');}}>{k==='rider'?'Jinetes':'Caballos'}</button>)}<button className={rosterButton} onClick={()=>open(null)}>Agregar {kind==='rider'?'jinete':'caballo'}</button></div>
    <label className="block font-semibold">Buscar por nombre o número<input className={rosterInput} type="search" value={term} onChange={e=>{setTerm(e.target.value);setPage(0);}}/></label>
    {loading&&<p role="status">Cargando fichas…</p>}{notice&&<p role="status">{notice}</p>}
    {!loading&&!rows.length&&<p>No se encontraron fichas.</p>}
    {!loading&&<ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">{rows.map(row=><li key={row.number} className="flex flex-wrap justify-between gap-2 p-3">
     <div><p className="font-semibold">#{row.number} · {row.name}</p><p className="text-sm text-slate-600"><ClubCategoryLine club={row.club} category={kind==='rider'?row.category:null} clubFirst/></p></div><button type="button" aria-label={'Editar '+row.name} className={rosterButton} onClick={()=>open(row)}>Editar</button>
    </li>)}</ul>}
    {total>PAGE&&<nav className="flex justify-between" aria-label="Páginas de fichas"><button className={rosterButton} disabled={page===0||loading} onClick={()=>setPage(p=>p-1)}>Anterior</button><button className={rosterButton} disabled={(page+1)*PAGE>=total||loading} onClick={()=>setPage(p=>p+1)}>Siguiente</button></nav>}
   </>}
   {canEdit&&draft&&<RosterDialog title={selected?'Editar ficha':'Nueva ficha'} close={()=>setDraft(null)} busy={busy}>
    <form className="space-y-3" onSubmit={save}>
     {(kind==='rider'?['name','club','category'] as const:['name','club'] as const).map(k=><label className="block" key={k}>{labels[k]}<input value={draft[k]??''} required={k==='name'} disabled={busy} maxLength={k==='category'?100:300} className={rosterInput} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>)}
     {draftError&&<p role="alert" className="text-red-700">{draftError}</p>}
     <button disabled={busy} className={rosterPrimary} type="submit">{busy?'Guardando…':'Guardar ficha'}</button>
    </form>
   </RosterDialog>}
 </section>;
}
