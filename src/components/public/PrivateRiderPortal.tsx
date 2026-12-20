import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { PrivateRiderProfile } from './PrivateRiderProfile';
import { EquiDateHeaderLogo } from '../common/EquiDateHeaderLogo';
import { publicReadClient } from '../../lib/supabase';
import { privateRiderPath, savePrivateRiderSession } from '../../utils/privateRiderProfile';

const failure = 'No pudimos abrir el perfil. Revisá el nombre y la contraseña o intentá más tarde.';

export function PrivateRiderPortal() {
  const [name,setName] = useState('');
  const [password,setPassword] = useState('');
  const [visible,setVisible] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [access,setAccess] = useState<{slug:string;token:string}|null>(null);

  const unlock=async(event:FormEvent)=>{
    event.preventDefault();
    if (busy || !name.trim() || !password) return;
    setBusy(true);setError('');
    try {
      const {data,error}=await publicReadClient().rpc('equidate_private_profile_unlock_by_name',{
        rider_name:name.trim(),access_password:password,
      });
      const path=typeof data?.slug==='string' ? privateRiderPath(data.slug) : undefined;
      if(error||data?.authorized!==true||!path||typeof data.token!=='string'||!/^[a-f0-9]{64}$/.test(data.token)) {
        setError(failure);return;
      }
      savePrivateRiderSession(data.slug,data.token);
      window.history.replaceState(null,'',path);
      setAccess({slug:data.slug,token:data.token});
    } catch {setError(failure);}
    finally {setBusy(false);setPassword('');setVisible(false);}
  };

  if(access) return <PrivateRiderProfile key={access.slug} slug={access.slug} initialToken={access.token}/>;
  return <div className="min-h-screen bg-[#f4f6f8] text-neutral-900">
    <header className="border-b border-[#0e3247] bg-[#123E59] text-white shadow-sm">
      <div className="equidate-container flex h-16 items-center justify-center">
        <a href="/" aria-label="EquiDate — Inicio" className="flex min-h-11 items-center gap-1.5 rounded-lg sm:gap-3"><EquiDateHeaderLogo/></a>
      </div>
    </header>
    <main className="mx-auto max-w-sm px-4 py-8">
      <section className="rounded-xl border border-neutral-200 bg-white p-4">
        <LockKeyhole aria-hidden="true" className="mb-3 text-[#A61E4D]" size={23}/>
        <h1 className="text-2xl font-extrabold text-[#123E59]">Acceso para jinetes</h1>
        <p className="mt-2 text-sm text-neutral-600">Ingresá tu nombre y la contraseña que te compartieron.</p>
        <form onSubmit={unlock} className="mt-5 space-y-3">
          <label htmlFor="rider-portal-name" className="block text-sm font-semibold">Nombre y apellido</label>
          <input id="rider-portal-name" value={name} onChange={e=>setName(e.target.value)} maxLength={160}
            autoComplete="username" autoCapitalize="words" spellCheck={false} required
            className="min-h-11 w-full rounded-lg border border-neutral-300 px-3 focus-visible:outline-[#123E59]"/>
          <label htmlFor="rider-portal-password" className="block text-sm font-semibold">Contraseña</label>
          <div className="flex rounded-lg border border-neutral-300 focus-within:border-[#123E59]">
            <input id="rider-portal-password" className="min-h-11 w-full min-w-0 px-3 outline-none"
              type={visible?'text':'password'} value={password} onChange={e=>setPassword(e.target.value)}
              autoComplete="current-password" autoCapitalize="none" spellCheck={false} maxLength={72} required/>
            <button type="button" className="grid min-h-11 min-w-11 place-items-center text-[#123E59]" onClick={()=>setVisible(v=>!v)}
              aria-label={visible?'Ocultar contraseña':'Mostrar contraseña'}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button>
          </div>
          {error&&<p role="alert" className="text-sm text-[#A61E4D]">{error}</p>}
          <button type="submit" disabled={busy||!name.trim()||!password}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[#123E59] px-4 py-2 font-bold text-white disabled:opacity-45">
            {busy?'Ingresando…':'Ver mi perfil'}
          </button>
        </form>
      </section>
    </main>
  </div>;
}
