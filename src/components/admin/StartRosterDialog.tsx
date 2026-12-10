import { useMemo, useState } from 'react';
import type { StartEntry } from '../../utils/startLists';
import type { RegistryKind } from '../../utils/registry';
import { compareRegistryFields, findProfiles, profileLabel, rosterFields, type Profile, type RegistryFields } from '../../utils/numberedRegistry';
import { RosterDialog, rosterButton, rosterInput, rosterPrimary } from './RosterControls';

export type LinkRequest={kind:RegistryKind; profile?:Profile; profileChanges?:Partial<RegistryFields>; add?:RegistryFields};
const labels={name:'Nombre',club:'Club',category:'Categoría'};
export function StartRosterDialog({entry,kind,records,linked,busy,error,close,save}:{entry:StartEntry;kind:RegistryKind;records:Profile[];linked?:Profile;busy:boolean;error:string;close:()=>void;save:(entry:StartEntry, request:LinkRequest)=>void}){
 const [query,setQuery]=useState('');
 const [selected,setSelected]=useState<Profile|undefined>(linked);
 const [mode,setMode]=useState<'use'|'update'|'add'>('use');
 const [fields,setFields]=useState<(keyof RegistryFields)[]>([]);
 const original={name:entry[kind],club:kind==='rider'?entry.club??null:null,category:kind==='rider'?entry.category??null:null};
 const [added,setAdded]=useState(original);
 const suggestions=useMemo(()=>{
   if(!query.trim())return findProfiles(records,[entry[kind]],kind).map(x=>x.profile);
   const term=query.trim();
   if(/^#?\d+$/.test(term))return records.filter(x=>x.kind===kind && x.merged_into==null && x.number===Number(term.replace('#','')));
   const parts=term.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/\s+/);
   return records.filter(r=>r.kind===kind && r.merged_into==null && parts.every(w=>r.name.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes(w))).slice(0,12);
 },[records,kind,entry,query]);
 const keepable=kind==='rider' ? rosterFields : ['name'] as const;
 const differences=selected?compareRegistryFields(original,selected).filter(k=>keepable.includes(k as never)):[];
 function submit(){
   if(mode==='add'){if(added.name.trim())save(entry,{kind,add:added});return;}
   if(!selected)return;
   if(mode==='update'){save(entry,{kind,profile:selected,profileChanges:Object.fromEntries(fields.map(k=>[k,original[k]]))});return;}
   const draft={...entry};
   if(fields.includes('name'))draft[kind]=selected.name;
   if(kind==='rider'&&fields.includes('club'))draft.club=selected.club;
   if(kind==='rider'&&fields.includes('category'))draft.category=selected.category??'';
   save(draft,{kind,profile:selected});
 }
 return <RosterDialog title={`Padrón · ${kind==='rider'?'Jinete':'Caballo'} · Orden ${entry.position}`} close={close} busy={busy}>
  <p className="mb-3">En el orden: <strong>{original.name||'No informado'}</strong></p>
  <div className="flex flex-wrap gap-2">
   {[['use','Usar ficha del padrón'],['update','Actualizar el padrón'],['add','Agregar al padrón']].map(([key,label])=><button key={key} type="button" aria-pressed={mode===key} className={mode===key?rosterPrimary:rosterButton} disabled={busy} onClick={()=>{setMode(key as typeof mode);setFields([]);}}>{label}</button>)}
  </div>
  {mode==='add'?<div className="mt-3 grid gap-2 sm:grid-cols-3">{rosterFields.map(k=><label key={k}>{labels[k]}<input className={rosterInput} maxLength={k==='category'?100:300} value={added[k]??''} onChange={e=>setAdded({...added,[k]:e.target.value})}/></label>)}</div>:
  <><label className="mt-3 block">Buscar ficha por nombre o número<input className={rosterInput} value={query} onChange={e=>setQuery(e.target.value)}/></label>
  <div className="mt-2 flex max-h-48 flex-wrap gap-2 overflow-auto">{suggestions.map(r=><button className={selected?.number===r.number?rosterPrimary:rosterButton} key={r.number} aria-pressed={selected?.number===r.number} disabled={busy} onClick={()=>{setSelected(r);setFields([]);}}>{profileLabel(r)}{r.club?' · '+r.club:''}</button>)}</div>
  {!suggestions.length&&<p className="mt-2 text-sm">No hay coincidencias. Podés buscar otra ficha o agregarla.</p>}
  {selected&&<div className="mt-3 rounded-lg border p-3">
   <p className="font-bold">{profileLabel(selected)}</p>
   <p className="text-sm">{mode==='use'?'Marcá qué campos copiar a esta prueba. Si no marcás ninguno, solo se vincula la ficha.':'Marcá qué campos del orden querés guardar en la ficha general. No cambia la referencia FEA.'}</p>
   <table className="mt-2 w-full text-left text-sm"><thead><tr><th>Campo</th><th>En el orden</th><th>En el padrón</th></tr></thead><tbody>
    {keepable.map(k=><tr key={k} className="border-t align-top"><td className="py-2"><label className="inline-flex items-center gap-2"><input type="checkbox" disabled={busy||!differences.includes(k as never)} checked={fields.includes(k)} onChange={e=>setFields(e.target.checked?[...fields,k]:fields.filter(x=>x!==k))}/>{labels[k]}</label></td><td className="py-2 pr-2">{original[k]||'—'}</td><td className="py-2">{selected[k]||'—'}</td></tr>)}
   </tbody></table>
   {kind==='horse'&&<p className="text-xs text-neutral-600">Club y categoría de esta fila corresponden al binomio. No se usan para actualizar la ficha general del caballo.</p>}
  </div>}</>}
  {error&&<p role="alert" className="mt-3 text-red-700">{error}</p>}
  <button type="button" className={rosterPrimary+' mt-4'} disabled={busy||(mode==='add'?!added.name.trim():!selected||(mode==='update'&&!fields.length))} onClick={submit}>{busy?'Guardando…':mode==='add'?'Agregar y vincular':mode==='update'?'Actualizar y vincular':'Vincular ficha'}</button>
 </RosterDialog>;
}
