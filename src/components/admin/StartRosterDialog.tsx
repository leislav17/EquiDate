import { useMemo, useState } from 'react';
import type { StartEntry } from '../../utils/startLists';
import type { RegistryKind } from '../../utils/registry';
import { findProfiles, profileLabel, rosterFields, rosterNormalize, type Profile, type RegistryFields } from '../../utils/numberedRegistry';
import { RosterDialog, rosterButton, rosterInput, rosterPrimary } from './RosterControls';

export type LinkRequest={kind:RegistryKind; profile?:Profile; profileChanges?:Partial<RegistryFields>; add?:RegistryFields};
const labels={name:'Nombre',club:'Club',category:'Categoría'};
export function StartRosterDialog({entry,kind,records,linked,busy,error,close,save}:{entry:StartEntry;kind:RegistryKind;records:Profile[];linked?:Profile;busy:boolean;error:string;close:()=>void;save:(entry:StartEntry, request:LinkRequest)=>void}){
 const [query,setQuery]=useState('');
 const [noMatch,setNoMatch]=useState(false);
 const [selected,setSelected]=useState<Profile|undefined>(linked);
 const [mode,setMode]=useState<'link'|'use'|'update'|'add'>('link');
 const [fields,setFields]=useState<(keyof RegistryFields)[]>([]);
 const original={name:entry[kind],club:kind==='rider'?entry.club??null:null,category:kind==='rider'?entry.category??null:null};
 const [added,setAdded]=useState(original);
 const suggestions=useMemo(()=>{
   if(!query.trim())return findProfiles(records,[entry[kind]],kind).map(x=>x.profile);
   const term=query.trim();
   if(/^#?\d+$/.test(term))return records.filter(x=>x.kind===kind && x.merged_into==null && x.number===Number(term.replace('#','')));
   const parts=rosterNormalize(term).split(/\s+/);
   return records.filter(r=>r.kind===kind && r.merged_into==null && parts.every(w=>rosterNormalize(r.name).includes(w))).slice(0,12);
 },[records,kind,entry,query]);
 const available:(keyof RegistryFields)[]=kind==='rider'?[...rosterFields]:['name'];
 const differences=selected?available.filter(k=>(original[k]?.trim()||'')!==(selected[k]?.trim()||'')):[];
 const from=mode==='update'?original:selected;
 const to=mode==='update'?selected:original;
 const copyable=differences.filter(k=>!!from?.[k]?.trim());
 const canAdd=!linked&&!selected&&(!suggestions.length||noMatch);
 const changeMode=(next:typeof mode)=>{
   if(next==='add'&&!canAdd)return;
   const source=next==='update'?original:selected;
   setMode(next);setFields(next==='use'||next==='update'?differences.filter(k=>!!source?.[k]?.trim()):[]);
 };
 const choose=(row:Profile)=>{setSelected(row);setNoMatch(false);changeMode('link');};
 function submit(){
   if(mode==='add'){if(canAdd&&added.name.trim())save(entry,{kind,add:added});return;}
   if(!selected)return;
   if(mode==='link'){save(entry,{kind,profile:selected});return;}
   const marked=fields.filter(k=>copyable.includes(k));
   if(!marked.length)return;
   if(mode==='update'){save(entry,{kind,profile:selected,profileChanges:Object.fromEntries(marked.map(k=>[k,original[k]]))});return;}
   const draft={...entry};
   if(marked.includes('name'))draft[kind]=selected.name;
   if(kind==='rider'&&marked.includes('club'))draft.club=selected.club;
   if(kind==='rider'&&marked.includes('category'))draft.category=selected.category??'';
   save(draft,{kind,profile:selected});
 }
 return <RosterDialog title={`Padrón · ${kind==='rider'?'Jinete':'Caballo'} · Orden ${entry.position}`} close={close} busy={busy}>
  <p className="mb-4 break-words">En el orden: <strong>{original.name||'No informado'}</strong></p>
  {mode==='add'?<>
   <button type="button" className={rosterButton} disabled={busy} onClick={()=>changeMode('link')}>Volver a buscar</button>
   <div className="mt-3 grid gap-3 sm:grid-cols-3">{rosterFields.map(k=><label key={k}>{labels[k]}<input className={rosterInput} maxLength={k==='category'?100:300} value={added[k]??''} disabled={busy} onChange={e=>setAdded({...added,[k]:e.target.value})}/></label>)}</div>
  </>:<>
   <label className="block text-sm font-semibold">Buscar ficha por nombre o número<input className={rosterInput} value={query} disabled={busy} onChange={e=>{setQuery(e.target.value);setNoMatch(false);}}/></label>
   <div className="mt-2 grid max-h-44 gap-2 overflow-auto sm:grid-cols-2">{suggestions.map(r=><button type="button" className={(selected?.number===r.number?rosterPrimary:rosterButton)+' !justify-start break-words text-left'} key={r.number} aria-pressed={selected?.number===r.number} disabled={busy} onClick={()=>choose(r)}><span className="min-w-0">{profileLabel(r)}{r.club?' · '+r.club:''}</span></button>)}</div>
   {!suggestions.length&&<p className="mt-2 text-sm">No hay coincidencias. Probá otra búsqueda o creá una ficha.</p>}
   {selected&&<section className="mt-4 space-y-3 rounded-xl border border-neutral-200 bg-slate-50 p-3">
    <h3 className="break-words font-bold text-[#123E59]">{profileLabel(selected)}</h3>
    <dl className="grid gap-2 text-sm sm:grid-cols-3" aria-label="Datos de la ficha del padrón">{available.map(k=><div key={k} className="min-w-0 break-words"><dt className="font-medium text-neutral-600">{labels[k]}</dt><dd>{selected[k]||'Sin dato'}</dd></div>)}</dl>
    {!differences.length?<p className="text-sm">Los datos coinciden. Podés vincular la ficha sin cambiar nada.</p>:<>
     <p className="text-sm">{mode==='link'?'Hay datos distintos. Podés vincular sin cambiarlos o elegir qué dato copiar.':mode==='use'?'Confirmá los campos del padrón que van a reemplazar los datos de esta prueba.':'Confirmá los campos del orden de ingreso que van a reemplazar los datos de la ficha del padrón. No cambia la referencia FEA.'}</p>
     <div className="grid gap-2 sm:grid-cols-2">
      <button type="button" className={mode==='use'?rosterPrimary:rosterButton} aria-pressed={mode==='use'} disabled={busy||!differences.some(k=>selected[k]?.trim())} onClick={()=>changeMode(mode==='use'?'link':'use')}>Usar ficha del padrón</button>
      <button type="button" className={mode==='update'?rosterPrimary:rosterButton} aria-pressed={mode==='update'} disabled={busy||!differences.some(k=>original[k]?.trim())} onClick={()=>changeMode(mode==='update'?'link':'update')}>Actualizar el padrón</button>
     </div>
     <ul className="grid gap-2">{differences.map(k=><li key={k} className="rounded-lg border border-neutral-200 bg-white p-3">
      <div className="mb-2 font-semibold">{labels[k]}</div>
      <dl className="grid min-w-0 grid-cols-2 gap-3 text-sm"><div className="min-w-0 break-words"><dt className="font-medium text-neutral-600">En la prueba</dt><dd>{original[k]||'Sin dato'}</dd></div><div className="min-w-0 break-words"><dt className="font-medium text-neutral-600">En el padrón</dt><dd>{selected[k]||'Sin dato'}</dd></div></dl>
      {mode!=='link'&&(copyable.includes(k)?<label className="mt-2 flex min-h-11 items-center gap-2 border-t border-neutral-100"><input type="checkbox" disabled={busy} checked={fields.includes(k)} onChange={e=>setFields(e.target.checked?[...fields,k]:fields.filter(x=>x!==k))}/>Copiar {labels[k].toLowerCase()}</label>:<p className="mt-2 text-xs text-neutral-600">No hay un dato de origen para copiar. Se conserva {to?.[k]? 'el valor que ya está cargado':'el campo vacío'}.</p>)}
     </li>)}</ul>
    </>}
   </section>}
  </>}
  {error&&<p role="alert" className="mt-3 text-red-700">{error}</p>}
  <div className="mt-4 grid gap-2 sm:flex sm:flex-wrap">
   {(selected||mode==='add')&&<button type="button" className={rosterPrimary} disabled={busy||(mode==='add'?!canAdd||!added.name.trim():mode!=='link'&&!fields.some(k=>copyable.includes(k)))} onClick={submit}>{busy?'Guardando…':mode==='add'?'Agregar y vincular':mode==='link'?'Vincular sin cambios':mode==='update'?'Confirmar actualización del padrón':'Confirmar cambios en el orden'}</button>}
   {selected&&(mode==='use'||mode==='update')&&<button type="button" className={rosterButton} disabled={busy} onClick={()=>save(entry,{kind,profile:selected})}>Vincular sin cambios</button>}
   {!linked&&!noMatch&&mode!=='add'&&(suggestions.length>0||selected)&&<button type="button" className={rosterButton} disabled={busy} onClick={()=>{setSelected(undefined);changeMode('link');setNoMatch(true);}}>Ninguna ficha corresponde</button>}
   {canAdd&&mode!=='add'&&<button type="button" className={rosterButton} disabled={busy} onClick={()=>changeMode('add')}>Agregar al padrón</button>}
  </div>
 </RosterDialog>;
}
