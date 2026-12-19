import { CompactLabel,useCompetitionLabels } from '../CompetitionLabels';
import { ArrowDown,ArrowUp,ArrowUpDown } from 'lucide-react';
import { nextRosterSort,rosterEditorOrder,rosterSortColumns,type RosterSort } from '../../utils/rosterTable';
import { useEffect,useState,type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { rosterButton,rosterPrimary,rosterInput,RosterDialog } from './RosterControls';
import type { Profile,NumberedRosterFields } from '../../utils/numberedRegistry';
import { RosterCategoryFields,RosterCategoryLabels } from './RosterCategoryFields';
import { saveRosterCategories } from '../../utils/rosterCategories';
import { ClubCatalogManager } from './ClubCatalogManager';
import type { RegistryKind } from '../../utils/registry';

const PAGE=30;
const blank:NumberedRosterFields={name:'',club:null,category:null};
const labels={name:'Nombre',club:'Club',category:'Categoría'};
export function RosterEditorWorkspace() {
 const [tab,setTab]=useState<RegistryKind|'clubs'>('rider');
 const kind:RegistryKind=tab==='horse'?'horse':'rider';
 const [term,setTerm]=useState('');
 const [page,setPage]=useState(0);
 const [sort,setSort]=useState<RosterSort>(null);
 const display=useCompetitionLabels();
 const [epoch,setEpoch]=useState(0);
 const [rows,setRows]=useState<Profile[]>([]);
 const [total,setTotal]=useState(0);
 const [canEdit,setCanEdit]=useState<boolean|null>(null);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [selected,setSelected]=useState<Profile|null>(null);
 const [draft,setDraft]=useState<NumberedRosterFields|null>(null);
 const [draftError,setDraftError]=useState('');
 useEffect(()=>{
  const ctrl=new AbortController();
  void supabase.rpc('equidate_can_edit_roster').abortSignal(ctrl.signal).then(({data,error})=>{
   if(!ctrl.signal.aborted)setCanEdit(!error&&data===true);
  });
  return ()=>ctrl.abort();
 },[epoch]);
 useEffect(()=>{
  if(!canEdit||tab==='clubs')return;
  setLoading(true);setError('');
  const ctrl=new AbortController();
  const key=term.trim().replace(/[%_]/g,'');
  let q=supabase.from('equidate_roster_profiles').select('number,kind,name,club,category,extra_categories,revision,source_key,edited,merged_into',{count:'exact'})
      .eq('kind',kind).is('merged_into',null);
  if(key)q=/^#?\d+$/.test(key)?q.eq('number',key.replace(/^#/,'')):q.ilike('name','%'+key+'%');
  for(const {column,...options} of rosterEditorOrder(sort,kind))q=q.order(column,options);
  const timer=window.setTimeout(()=>void q.range(page*PAGE,(page+1)*PAGE-1).abortSignal(ctrl.signal).then(({data,error,count})=>{
   if(ctrl.signal.aborted)return;
   setLoading(false);
   if(error){setError(error.message);setRows([]);return;}
   setRows((data??[]) as Profile[]);setTotal(count??0);
  }),200);
  return ()=>{clearTimeout(timer);ctrl.abort();};
 },[kind,tab,canEdit,term,page,epoch,sort]);
 function open(row:Profile|null) {
  setSelected(row);setDraft(row?{name:row.name,club:row.club,category:row.category,extra_categories:row.extra_categories}:blank);setDraftError('');setNotice('');
 }
 async function save(e:FormEvent) {
  e.preventDefault();
  if(!draft||!draft.name.trim()||busy)return;
  setBusy(true);setDraftError('');
  try {
   const fields={name:draft.name.trim(),club:draft.club?.trim()||null,...(kind==='rider'?saveRosterCategories(draft,display.category):{})};
   const response=selected
     ? await supabase.rpc('equidate_roster_edit',{profile_number:selected.number,expected_revision:selected.revision,proposed:fields})
     : await supabase.from('equidate_roster_profiles').insert({...fields,kind,source_key:'local:'+crypto.randomUUID()});
   if(response.error)throw response.error;
   setDraft(null);setNotice('Ficha guardada.');setEpoch(n=>n+1);
  } catch(e){setDraftError((e as Error).message||'No se pudo guardar.');}
  finally{setBusy(false);}
 }
 const columns=kind==='rider'?['number','name','club','category'] as const:['number','name','club'] as const;
 return <section className="equidate-container space-y-4 py-6">
   <header><h1 className="font-display text-2xl font-black text-[#123E59]">Padrón</h1><p className="text-sm text-slate-600">Editor de padrón</p></header>
   {canEdit===null&&<p role="status">Verificando permiso…</p>}
   {canEdit===false&&<p role="alert">Esta cuenta ya no tiene acceso de edición al padrón.</p>}
   {error&&<p role="alert" className="text-red-700">{error}</p>}
   {canEdit&&<>
    <div className="flex flex-wrap gap-2">{(['rider','horse','clubs'] as const).map(k=><button key={k} type="button" aria-pressed={tab===k} className={tab===k?rosterPrimary:rosterButton} onClick={()=>{setTab(k);setPage(0);setTerm('');setSort(null);setError('');}}>{k==='rider'?'Jinetes':k==='horse'?'Caballos':'Clubes'}</button>)}{tab!=='clubs'&&<button className={rosterButton} onClick={()=>open(null)}>Agregar {kind==='rider'?'jinete':'caballo'}</button>}</div>
    {tab==='clubs'?<ClubCatalogManager/>:<>
    <label className="block font-semibold">Buscar por nombre o número<input className={rosterInput} type="search" value={term} onChange={e=>{setTerm(e.target.value);setPage(0);}}/></label>
    {notice&&<p role="status">{notice}</p>}
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
     <table className="w-full text-left text-sm" aria-busy={loading}>
      <thead className="bg-[#123E59] text-white"><tr>
       {columns.map(column=>{
        const direction=sort?.column===column?sort.direction:undefined;
        const Icon=direction==='ascending'?ArrowUp:direction==='descending'?ArrowDown:ArrowUpDown;
        const next=nextRosterSort(sort,column);
        const action=next?.direction==='ascending'?'orden ascendente':next?.direction==='descending'?'orden descendente':'quitar orden';
        const label=rosterSortColumns[column];
        return <th key={column} scope="col" aria-sort={direction} className="px-3">
         <button type="button" className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded px-1 font-semibold hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          aria-label={label+': '+action} title={action} onClick={()=>{setSort(current=>nextRosterSort(current,column));setPage(0);}}>
          {label}<Icon size={14} aria-hidden="true" className={direction?'':'opacity-60'}/>
         </button>
        </th>;
       })}
       <th scope="col" className="px-3">Editar</th>
      </tr></thead>
      <tbody className="divide-y divide-slate-200">
       {(loading||!rows.length)&&<tr><td colSpan={columns.length+1} className="p-3"><span role="status">{loading?'Cargando fichas…':'No se encontraron fichas.'}</span></td></tr>}
       {!loading&&rows.map(row=><tr key={row.number}>
        <td className="px-3 py-2">#{row.number}</td>
        <td className="px-3 py-2 font-semibold uppercase">{row.name}</td>
        <td className="px-3 py-2 uppercase"><CompactLabel label={display.club(row.club)} /></td>
        {kind==='rider'&&<td className="px-3 py-2 uppercase"><RosterCategoryLabels row={row}/></td>}
        <td className="px-3 py-2"><button type="button" aria-label={'Editar '+row.name} className={rosterButton} onClick={()=>open(row)}>Editar</button></td>
       </tr>)}
      </tbody>
     </table>
    </div>
    {total>PAGE&&<nav className="flex justify-between" aria-label="Páginas de fichas"><button className={rosterButton} disabled={page===0||loading} onClick={()=>setPage(p=>p-1)}>Anterior</button><button className={rosterButton} disabled={(page+1)*PAGE>=total||loading} onClick={()=>setPage(p=>p+1)}>Siguiente</button></nav>}
    </>}
   </>}
   {canEdit&&draft&&<RosterDialog title={selected?'Editar ficha':'Nueva ficha'} close={()=>setDraft(null)} busy={busy}>
    <form className="space-y-3" onSubmit={save}>
     {(['name','club'] as const).map(k=><label className="block" key={k}>{labels[k]}<input value={draft[k]??''} required={k==='name'} disabled={busy} maxLength={300} className={rosterInput} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>)}
     {kind==='rider'&&<RosterCategoryFields value={draft} disabled={busy} onChange={next=>setDraft({...draft,...next})}/>}
     {draftError&&<p role="alert" className="text-red-700">{draftError}</p>}
     <button disabled={busy} className={rosterPrimary} type="submit">{busy?'Guardando…':'Guardar ficha'}</button>
    </form>
   </RosterDialog>}
 </section>;
}
