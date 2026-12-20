import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { PRIVATE_RIDER_PATH, PRIVATE_RIDER_SLUG } from '../../utils/privateRiderProfile';
import { rosterButton, rosterPrimary } from './RosterControls';

type Action = 'status' | 'rotate' | 'disable';
type Status = {enabled: boolean; password?: string};

export function RosterPrivateProfile() {
 const [open,setOpen] = useState(false);
 const [state,setState] = useState<Status | null>(null);
 const [error,setError] = useState('');
 const [busy,setBusy] = useState(false);
 const [confirm,setConfirm] = useState<'rotate'|'disable'|null>(null);

 async function request(action: Action, signal?: AbortSignal) {
  setBusy(true);
  setError('');
  setConfirm(null);
  try {
   const rpc = supabase.rpc('equidate_private_profile_admin',{ profile_slug:PRIVATE_RIDER_SLUG, action });
   const {data,error} = await (signal ? rpc.abortSignal(signal) : rpc);
   if (signal?.aborted) return;
   if (error || !data || typeof data.enabled !== 'boolean') throw new Error('profile admin');
   setState({enabled:data.enabled, password:action==='rotate' && typeof data.password==='string' ? data.password : undefined});
  } catch {
   if (!signal?.aborted) setError('No se pudo gestionar el acceso. Volvé a abrir el panel para consultar el estado.');
  } finally {
   if (!signal?.aborted) setBusy(false);
  }
 }

 useEffect(() => {
  if (!open) return;
  const controller = new AbortController();
  void request('status',controller.signal);
  return () => controller.abort();
 },[open]);

 if (!open) return <button type="button" className={rosterButton} onClick={()=>setOpen(true)}>Gestionar acceso al perfil privado</button>;

 return <fieldset className="mt-5 space-y-2 rounded-lg border border-slate-200 p-3" aria-busy={busy}>
  <legend className="px-1 font-bold text-[#123E59]">Perfil privado de Matías Albarracín</legend>
  <p className="text-sm text-slate-600">Acceso sin cuenta en <code>{PRIVATE_RIDER_PATH}</code>. Cambiar la contraseña o deshabilitar el acceso cierra las sesiones existentes.</p>
  {state && <p className="text-sm">Estado: {state.enabled ? 'habilitado' : 'deshabilitado'}</p>}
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
    {state && <button type="button" className={rosterPrimary} disabled={busy} onClick={()=>{setState({enabled:state.enabled});setConfirm('rotate');}}>{state.enabled ? 'Cambiar contraseña' : 'Generar contraseña y habilitar'}</button>}
    {state?.enabled && <button type="button" className={rosterButton} disabled={busy} onClick={()=>{setState({enabled:true});setConfirm('disable');}}>Deshabilitar</button>}
   </>}
   <button type="button" className={rosterButton} disabled={busy} onClick={()=>{setOpen(false);setConfirm(null);setState(null);setError('');}}>Cerrar gestión</button>
  </div>
 </fieldset>;
}
