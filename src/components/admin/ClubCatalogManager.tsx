import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { clubLogoUrl, uploadClubLogo } from '../../lib/clubLogoUpload';
import type { ClubWithImage } from '../../utils/clubImages';
import { supabase } from '../../lib/supabase';
import { useCompetitionLabels } from '../CompetitionLabels';
import { displayCatalogKey, type DisplayRecord } from '../../utils/displayCatalog';
import { blankClubDraft, clubAliasArrayLiteral, clubCatalogMatches, clubCatalogOverlaps, draftForClub, makeClubCatalogPayload, type ClubCatalogRow } from '../../utils/clubCatalogEditor';
import type { ClubRef } from '../../utils/registryClubs';
import { RosterDialog, rosterButton, rosterInput, rosterPrimary } from './RosterControls';

type EditableClub=ClubWithImage;
type ClubSave=DisplayRecord & {image_path?:string|null};
const PAGE=50;
const snapshot=(row:EditableClub)=>({name:row.name,code:row.code,aliases:row.aliases,image_path:row.image_path??null});
const danger=rosterButton+' !text-[#A61E4D] hover:!bg-rose-50';
type MergeReview={payload:ClubSave; matches:EditableClub[]; source?:EditableClub};
export function ClubCatalogManager({discovered=[]}:{discovered?:readonly ClubRef[]}={}){
 const [rows,setRows]=useState<ClubCatalogRow[]>([]);
 const [deletedKeys,setDeletedKeys]=useState<string[]>([]);
 const [merge,setMerge]=useState<MergeReview|null>(null);
 const [deleting,setDeleting]=useState<EditableClub|null>(null);
 const mutationLock=useRef(false);
 const [query,setQuery]=useState('');
 const [page,setPage]=useState(0);
 const [draft,setDraft]=useState<typeof blankClubDraft|null>(null);
 const [original,setOriginal]=useState<EditableClub>();
 const [error,setError]=useState('');
 const [formError,setFormError]=useState('');
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);
 const [logoPath,setLogoPath]=useState<string|null>(null);
 const [logoTouched,setLogoTouched]=useState(false);
 const [uploadingLogo,setUploadingLogo]=useState(false);
 const logoInput=useRef<HTMLInputElement>(null);
 const [loading,setLoading]=useState(true);
 const {refresh}=useCompetitionLabels();
 async function load(){
  setLoading(true);setError('');
  try{
   const all:ClubCatalogRow[]=[];
   for(let i=0;;i+=500){
    const r=await supabase.from('equidate_club_catalog').select('id,name,code,aliases,image_path').order('name').order('id').range(i,i+499);
    if(r.error)throw r.error;
    all.push(...r.data);
    if(r.data.length<500)break;
   }
   const hidden=await supabase.rpc('equidate_deleted_club_catalog_keys');
   if(hidden.error||!Array.isArray(hidden.data))throw hidden.error??new Error();
   setDeletedKeys(hidden.data);
   setRows(all);
  }catch{setError('No se pudo abrir el catálogo de clubes.');}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 function edit(row?:EditableClub){
  setMerge(null);setDeleting(null);setOriginal(row);setDraft(row?draftForClub(row):blankClubDraft);setFormError('');setNotice('');
  setLogoPath(row?.image_path??null);setLogoTouched(false);
 }
 async function mutate(operation:'save'|'merge'|'delete'|'hide_inferred',payload?:ClubSave,source?:EditableClub){
  if(mutationLock.current)return;
  mutationLock.current=true;setBusy(true);setFormError('');
  try{
   if(operation==='save'&&payload){
    let r;
    if(original?.id){
     const update=supabase.from('equidate_club_catalog').update(payload)
       .eq('id',original.id).eq('name',original.name).filter('aliases','eq',clubAliasArrayLiteral(original.aliases));
     const currentLogo=original.image_path?update.eq('image_path',original.image_path):update.is('image_path',null);
     r=await (original.code===null?currentLogo.is('code',null):currentLogo.eq('code',original.code)).select('id').maybeSingle();
    }else r=await supabase.from('equidate_club_catalog').insert(payload).select('id').maybeSingle();
    if(r.error)throw new Error(r.error.code==='23505'?'Ese nombre, sigla o variante ya existe.':'No se pudo guardar el club.');
    if(!r.data){await load();throw new Error('El club cambió mientras lo editabas. Cerrá y volvé a abrirlo.');}
   }else{
    const target=operation==='merge'?original:deleting;
    if(!target)throw new Error('No se encontró la ficha.');
    const {data,error}=await supabase.rpc('equidate_manage_club_catalog',{
     operation,target_id:target.id??null,expected_target:snapshot(target),
     edited_club:payload??null,source_id:source?.id??null,expected_source:source?snapshot(source):null,
    });
    if(error?.code==='40001'){await load();throw new Error('El catálogo cambió. Cerrá y volvé a abrir el club.');}
    if(error?.code==='23505'||error?.code==='22023')throw new Error(error.message);
    if(error||data!==true)throw new Error('No se pudo confirmar el cambio. Volvé a abrir el catálogo antes de reintentar.');
   }
   const wasMerge=operation==='merge'||merge!==null;
   setDraft(null);setMerge(null);setDeleting(null);refresh();await load();
   setNotice(wasMerge?'Clubes unificados.':operation==='save'?'Club guardado.':'Club eliminado del padrón.');
  }catch(e){setFormError((e as Error).message||'No se pudo guardar el cambio.');}
  finally{mutationLock.current=false;setBusy(false);}
 }
 async function changeLogo(file?:File){
  if(!file||busy||uploadingLogo)return;
  setUploadingLogo(true);setFormError('');
  try{setLogoPath(await uploadClubLogo(file));setLogoTouched(true);}
  catch(e){setFormError((e as Error).message||'No se pudo subir la imagen.');}
  finally{setUploadingLogo(false);}
 }
 const withLogo=(payload:DisplayRecord):ClubSave=>logoTouched?{...payload,image_path:logoPath}:payload;
 function save(event:FormEvent){
  event.preventDefault();
  if(!draft||busy||uploadingLogo||loading||error)return;
  setFormError('');
  try{
   const visiblePeers=all.filter(row=>row.id?row.id!==draft.id:row.name!==original?.name);
   let payload=withLogo(makeClubCatalogPayload(draft,original));
   const overlaps=clubCatalogOverlaps(payload,visiblePeers);
   if(!overlaps.length){void mutate('save',payload);return;}
   const inferredNames=overlaps.filter(row=>!row.id).map(row=>row.name);
   payload=withLogo(makeClubCatalogPayload({...draft,aliases:[draft.aliases,...inferredNames].join('\n')},original));
   const configured=clubCatalogOverlaps(payload,visiblePeers.filter(row=>row.id));
   const reviewRows=[...configured,...overlaps.filter(row=>!row.id)];
   if(configured.length>1)throw new Error('Coincide con más de un club. Uní de a una ficha: '+configured.map(row=>row.name).join(', ')+'.');
   if(configured.length&&!original?.id)throw new Error('Abrí la ficha existente de '+configured[0].name+' y agregá ahí la variante.');
   setMerge({payload,matches:reviewRows,source:configured[0]});
  }catch(e){setFormError((e as Error).message);}
 }
 const all=useMemo(()=>{
  const catalogKeys=new Set(rows.flatMap(row=>[row.name,row.code??'',...row.aliases].map(displayCatalogKey).filter(Boolean)));
  const hidden=new Set(deletedKeys);
  const inferred=new Map<string,EditableClub>();
  for(const row of discovered){
   const k=displayCatalogKey(row.name);
   if(k&&!catalogKeys.has(k)&&!inferred.has(k)&&!hidden.has(k))inferred.set(k,{name:row.name,code:row.abbreviation,aliases:[]});
  }
  return [...rows,...inferred.values()].sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'}));
 },[rows,discovered,deletedKeys]);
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
      <th scope="col" className="px-3 py-2">Variantes</th><th scope="col" className="px-3 py-2">Acciones</th>
     </tr></thead>
     <tbody className="divide-y divide-neutral-200">{shown.slice(pageIndex*PAGE,(pageIndex+1)*PAGE).map(row=><tr key={row.id??displayCatalogKey(row.name)}>
      <td className="px-3 py-2 font-semibold uppercase"><div className="flex items-center gap-2">{row.image_path&&<img src={clubLogoUrl(row.image_path)} alt="" loading="lazy" className="size-9 shrink-0 rounded border border-neutral-200 bg-white object-contain"/>}{row.name}</div></td>
      <td className="px-3 py-2">{row.code??'—'}</td>
      <td className="px-3 py-2">{row.aliases.join(' · ')||'—'}</td>
      <td className="px-3 py-2"><div className="flex gap-2">
       <button type="button" className={rosterButton} aria-label={'Editar '+row.name} onClick={()=>edit(row)}><Pencil size={16}/></button>
       <button type="button" className={danger} aria-label={'Eliminar '+row.name} onClick={()=>{setFormError('');setNotice('');setDeleting(row);}}><Trash2 size={16}/></button>
      </div></td>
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
  {draft&&<RosterDialog title={merge?'Confirmar unión de clubes':original?'Editar club · '+original.name:'Agregar club'} close={()=>{setDraft(null);setMerge(null);}} busy={busy||uploadingLogo}>
   {merge?<div className="space-y-3">
    <p>Vas a conservar la ficha de <strong>{merge.payload.name}</strong>. Los otros nombres van a quedar como variantes:</p>
    <ul className="list-disc pl-6">{merge.matches.map(row=><li key={row.id??row.name}>{row.name}</li>)}</ul>
    <p className="text-sm text-neutral-600">No se borran participantes ni resultados. Los nombres anteriores se siguen reconociendo.</p>
    {formError&&<p role="alert" className="text-red-700">{formError}</p>}
    <div className="flex flex-wrap gap-2">
     <button type="button" disabled={busy} className={rosterPrimary} onClick={()=>void mutate(merge.source?'merge':'save',merge.payload,merge.source)}>Confirmar unión</button>
     <button type="button" disabled={busy} className={rosterButton} onClick={()=>{setMerge(null);setFormError('');}}>Volver a editar</button>
    </div>
   </div>:<form onSubmit={save} className="space-y-4">
    <fieldset disabled={busy||uploadingLogo} className="space-y-3">
     <label className="block font-semibold">Nombre oficial<input className={rosterInput} required maxLength={200} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
     <label className="block font-semibold">Sigla para pantallas chicas<input className={rosterInput} maxLength={24} value={draft.code} onChange={e=>setDraft({...draft,code:e.target.value})}/></label>
     <label className="block font-semibold">Variantes del nombre o la sigla
      <textarea className={rosterInput+' py-2'} rows={4} value={draft.aliases} onChange={e=>setDraft({...draft,aliases:e.target.value})}/></label>
     <p className="text-sm text-neutral-600">Una por línea. Los nombres y siglas anteriores quedan como variantes si los reemplazás.</p>
     <div className="space-y-2">
      <p className="font-semibold">Imagen del club (opcional)</p>
      <div className="flex items-center gap-3 rounded-lg border border-neutral-200 bg-white p-3">
       {logoPath&&<img src={clubLogoUrl(logoPath)} alt="Imagen del club" className="size-20 shrink-0 rounded border border-neutral-200 object-contain"/>}
       <div className="flex flex-wrap gap-2">
        <input ref={logoInput} type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" className="hidden" onChange={e=>{const file=e.target.files?.[0];e.target.value='';void changeLogo(file);}}/>
        <button type="button" className={rosterButton} onClick={()=>logoInput.current?.click()}><Upload size={16}/>{uploadingLogo?'Subiendo…':logoPath?'Reemplazar imagen':'Subir imagen'}</button>
        {logoPath&&<button type="button" className={danger} onClick={()=>{setLogoPath(null);setLogoTouched(true);}}><Trash2 size={16}/> Quitar</button>}
       </div>
      </div>
      <p className="text-xs text-neutral-600">JPG, PNG o WebP, hasta 5 MB. Se usa por defecto en los nuevos concursos del club.</p>
     </div>
     {formError&&<p role="alert" className="text-red-700">{formError}</p>}
     <button className={rosterPrimary} type="submit">Guardar club</button>
    </fieldset>
   </form>}
  </RosterDialog>}
  {deleting&&<RosterDialog title="Eliminar club" close={()=>setDeleting(null)} busy={busy}>
   <div className="space-y-3">
    <p>¿Eliminar <strong>{deleting.name}</strong> del padrón de clubes?</p>
    <p className="text-sm text-neutral-600">No se eliminan fichas de jinetes, órdenes de ingreso ni resultados. El nombre original se conserva en los registros que ya lo usaban.</p>
    {formError&&<p role="alert" className="text-red-700">{formError}</p>}
    <div className="flex flex-wrap gap-2">
     <button type="button" disabled={busy} className={danger} onClick={()=>void mutate(deleting.id?'delete':'hide_inferred')}><Trash2 size={16}/> Eliminar club</button>
     <button type="button" disabled={busy} className={rosterButton} onClick={()=>setDeleting(null)}>Cancelar</button>
    </div>
   </div>
  </RosterDialog>}
 </section>;
}
