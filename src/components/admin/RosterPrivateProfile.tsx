import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { privateRiderPath } from '../../utils/privateRiderProfile';
import { rosterButton, rosterPrimary } from './RosterControls';

type Action = 'status' | 'create' | 'rotate' | 'disable';
type Status = {exists: boolean; enabled: boolean; slug?: string; password?: string};

export function RosterPrivateProfile({riderNumber,riderName}: {riderNumber: number; riderName: string}) {
 const [open,setOpen] = useState(false);
 const [state,setState] = useState<Status | null>(null);
 const [error,setError] = useState('');
 const [copied,setCopied] = useState(false);
 const [busy,setBusy] = useState(false);
 const [confirm,setConfirm] = useState<'rotate'|'disable'|null>(null);

 async function request(action: Action, signal?: AbortSignal) {
  setBusy(true);
  setError('');
  setCopied(false);
  setConfirm(null);
  try {
   const rpc = supabase.rpc('equidate_private_profile_manage_rider',{ rider_number:riderNumber, action });
   const {data,error} = await (signal ? rpc.abortSignal(signal) : rpc);
   if (signal?.aborted) return;
   if (error || !data || typeof data.enabled !== 'boolean' || typeof data.exists !== 'boolean' ||
       (data.exists && (typeof data.slug !== 'string' || !privateRiderPath(data.slug)))) throw new Error('profile admin');
   setState({exists:data.exists,enabled:data.enabled,slug:data.slug, password:action==='rotate' && typeof data.password==='string' ? data.password : undefined});
  } catch {
   if (!signal?.aborted) {
    setState(null);
    setError('No se pudo gestionar el acceso. Volvé a consultar el estado antes de intentar de nuevo.');
   }
  } finally {
   if (!signal?.aborted) setBusy(false);
  }
 }

 useEffect(() => {
  if (!open) return;
  const controller = new AbortController();
  void request('status',controller.signal);
  return () => controller.abort();
 },[open,riderNumber]);

 const path = state?.exists && state.slug ? privateRiderPath(state.slug) : undefined;
 const url = path ? new URL(path,window.location.origin).href : '';

 async function copyLink() {
  try {await navigator.clipboard.writeText(url);setCopied(true);}
  catch {setError('No se pudo copiar automáticamente. Seleccioná y copiá el enlace.');}
 }

 if (!open) return <button type="button" className={rosterButton} onClick={()=>setOpen(true)}>Gestionar acceso al perfil privado</button>;

 return <fieldset className="mt-5 space-y-2 rounded-lg border border-slate-200 p-3" aria-busy={busy}>
  <legend className="px-1 font-bold text-[#123E59]">Perfil privado de {riderName}</legend>
  <p className="text-sm text-slate-600">Acceso sin cuenta. Cambiar la contraseña o deshabilitar el acceso cierra las sesiones existentes.</p>
  {state && <p className="text-sm">Estado: {!state.exists ? 'sin crear' : state.enabled ? 'habilitado' : 'deshabilitado'}</p>}
  {state && !state.exists && <p className="text-sm">El perfil queda deshabilitado hasta que generes una contraseña.</p>}
  {url && <div className="flex flex-wrap items-end gap-2">
   <label className="min-w-0 flex-1 text-sm">Enlace del perfil<input className="block w-full rounded border border-slate-300 p-2 text-sm" value={url} readOnly onFocus={event=>event.currentTarget.select()}/></label>
   <button type="button" className={rosterButton} onClick={()=>void copyLink()}>Copiar enlace</button>
   {copied && <span className="text-sm" role="status">Enlace copiado</span>}
  </div>}
  {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  {state?.password && <div className="rounded-md bg-amber-50 p-2 text-sm">
   <p>Copiá la contraseña ahora. No se volverá a mostrar.</p>
   <code className="select-all break-all font-bold">{state.password}</code>
  </div>}
  {confirm && <p role="status" className="text-sm">{confirm==='disable' ? '¿Deshabilitar el perfil e invalidar las sesiones abiertas?' : '¿Generar una contraseña nueva e invalidar la anterior y las sesiones abiertas?'}</p>}
  <div className="flex flex-wrap gap-2">
   {confirm ? <>
    <button type="button" className={rosterPrimary} disabled={busy} onClick={()=>void request(confirm)}>Confirmar</button>
    <button type="button" className={rosterButton} onClick={()=>setConfirm(null)}>Cancelar</button>
   </> : <>
    {state && !state.exists && <button type="button" className={rosterPrimary} disabled={busy} onClick={()=>void request('create')}>Crear perfil privado</button>}
    {state?.exists && <button type="button" className={rosterPrimary} disabled={busy} onClick={()=>{setState({...state,password:undefined});setConfirm('rotate');}}>{state.enabled ? 'Cambiar contraseña' : 'Generar contraseña y habilitar'}</button>}
    {state?.enabled && <button type="button" className={rosterButton} disabled={busy} onClick={()=>{setState({...state,password:undefined});setConfirm('disable');}}>Deshabilitar</button>}
   </>}
   {error && !state && <button type="button" className={rosterButton} disabled={busy} onClick={()=>void request('status')}>Consultar estado</button>}
   <button type="button" className={rosterButton} disabled={busy} onClick={()=>{setOpen(false);setConfirm(null);setState(null);setError('');}}>Cerrar gestión</button>
  </div>
 </fieldset>;
}
