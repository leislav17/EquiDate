import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { publicReadClient } from '../../lib/supabase';
import { filterPrivateResults, groupPrivateUpcoming, privateRiderDate, privateRiderRank, privateRiderStartList, privateRiderTime, PRIVATE_RIDER_SLUG, type PrivateRiderData } from '../../utils/privateRiderProfile';

const primary = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-[#123E59] px-4 py-2 font-bold text-white disabled:opacity-45';
const card = 'rounded-xl border border-neutral-200 bg-white p-4';

export function PrivateRiderProfile() {
  const [password,setPassword] = useState('');
  const [visible,setVisible] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [token,setToken] = useState('');
  const [data,setData] = useState<PrivateRiderData|null>(null);
  const [horse,setHorse] = useState('');
  const [year,setYear] = useState('');
  const session = {profile_slug:PRIVATE_RIDER_SLUG,session_token:token};

  useEffect(() => {
    if (!token) return;
    let pending: AbortController|undefined;
    let active = true;
    const verify = async () => {
      if (pending || document.hidden) return;
      const current = new AbortController();
      pending = current;
      const timeout = setTimeout(() => current.abort(),10_000);
      try {
        const result = await publicReadClient().rpc('equidate_private_profile_data',
          {profile_slug:PRIVATE_RIDER_SLUG,session_token:token}).abortSignal(current.signal);
        if (!active) return;
        if (result.error) {setData(null);setError('No pudimos verificar el acceso. Probá de nuevo.');return;}
        if (!result.data) {setData(null);setToken('');setHorse('');setYear('');setError('El acceso venció. Volvé a ingresar la contraseña.');return;}
        setError('');setData(result.data as PrivateRiderData);
      } catch {if (active) {setData(null);setError('No pudimos verificar el acceso. Probá de nuevo.');}}
      finally {clearTimeout(timeout); if(pending===current) pending=undefined;}
    };
    const resume = () => { if (!document.hidden) void verify(); };
    void verify();
    const interval = setInterval(verify,60_000);
    window.addEventListener('pageshow',resume);
    window.addEventListener('focus',resume);
    document.addEventListener('visibilitychange',resume);
    return () => {active = false;pending?.abort();clearInterval(interval);window.removeEventListener('pageshow',resume);window.removeEventListener('focus',resume);document.removeEventListener('visibilitychange',resume);};
  }, [token]);

  async function unlock(event: FormEvent) {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);setError('');
    try {
      const {data: access,error: failed} = await publicReadClient().rpc('equidate_private_profile_unlock',
        {profile_slug:PRIVATE_RIDER_SLUG,access_password:password});
      if (failed || !access?.authorized || typeof access.token !== 'string') {
        setError('No pudimos abrir el perfil. Revisá la contraseña o intentá más tarde.');return;
      }
      setToken(access.token);
    } catch {setError('No pudimos abrir el perfil. Intentá más tarde.');}
    finally {setBusy(false);setPassword('');setVisible(false);}
  }

  function logout() {
    setToken('');setData(null);setError('');setHorse('');setYear('');
    if (session.session_token) void Promise.resolve(publicReadClient().rpc('equidate_private_profile_lock',session)).catch(()=>{});
  }

  const upcoming = groupPrivateUpcoming(data?.upcoming || []);
  const rows = filterPrivateResults(data?.results || [],horse,year);
  const horses = [...new Set(data?.results.map(r=>r.horse).filter(Boolean) || [])].sort((a,b)=>a.localeCompare(b,'es'));
  const years = [...new Set(data?.results.map(r=>r.date.slice(0,4)) || [])].sort().reverse();
  return <div className="min-h-screen bg-[#f4f6f8] text-neutral-900">
    <header className="bg-[#123E59] px-4 py-3">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
        <div className="flex items-center gap-2"><img className="size-9 object-contain" src="/equidate-symbol.png" alt=""/><img className="h-8 w-auto max-w-32 object-contain" src="/equidate-wordmark.png" alt="EquiDate"/></div>
        {!!token&&<button type="button" onClick={logout} className="min-h-11 rounded-md px-2 text-sm text-white underline">Cerrar acceso</button>}
      </div>
    </header>
    <main className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      {!token ? <section className={card+' mx-auto my-8 max-w-sm'}>
        <LockKeyhole aria-hidden="true" className="mb-3 text-[#A61E4D]" size={23}/>
        <h1 className="text-2xl font-extrabold text-[#123E59]">Perfil privado</h1>
        <p className="mt-2 text-sm text-neutral-600">Ingresá la contraseña que te compartieron.</p>
        <form onSubmit={unlock} className="mt-5 space-y-3">
          <label htmlFor="private-rider-password" className="block text-sm font-semibold">Contraseña</label>
          <div className="flex rounded-lg border border-neutral-300 focus-within:border-[#123E59]">
            <input id="private-rider-password" className="min-h-11 w-full min-w-0 px-3 outline-none" type={visible?'text':'password'} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" autoCapitalize="none" spellCheck={false} maxLength={72} required/>
            <button type="button" className="grid min-h-11 min-w-11 place-items-center text-[#123E59]" onClick={()=>setVisible(x=>!x)} aria-label={visible?'Ocultar contraseña':'Mostrar contraseña'}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button>
          </div>
          {error&&<p role="alert" className="text-sm text-[#A61E4D]">{error}</p>}
          <button type="submit" disabled={busy||!password} className={primary+' w-full'}>{busy?'Ingresando…':'Ver mi perfil'}</button>
        </form>
      </section> : !data ? <p role={error?'alert':'status'}>{error||'Verificando acceso…'}</p> : <>
        <div><span className="inline-flex items-center gap-1 rounded-full bg-[#f4dfe8] px-2.5 py-1 text-xs font-bold uppercase text-[#8d1941]"><LockKeyhole size={13}/> Mi perfil privado</span>
        <h1 className="mt-2 text-2xl font-extrabold text-[#123E59] sm:text-3xl">{data.name}</h1></div>
        <section aria-labelledby="priv-upcoming">
          <h2 id="priv-upcoming" className="mb-2 text-xl font-bold text-[#123E59]">Próximos concursos</h2>
          <p className="mb-3 text-sm text-neutral-600">Órdenes de ingreso publicados</p>
          {!upcoming.length ? <p className={card}>Todavía no hay próximos órdenes publicados para tus caballos.</p> : <div className="grid gap-3 sm:grid-cols-2">{upcoming.map((group,i)=>{
            const first=group[0];
            const times=group.map(row=>privateRiderTime(row.scheduled_time,row.schedule_status));
            const sharedTime=times.every(t=>t===times[0]) ? times[0] : '';
            const startList=privateRiderStartList(first.path);
            return <article key={i} className={card}><h3 className="font-bold text-[#123E59]">{first.event}</h3>
              <p className="mt-1 text-sm">{[privateRiderDate(first.date),first.arena,sharedTime].filter(Boolean).join(' · ')}</p>
              <p className="mt-1 text-sm">{first.class_number&&`Prueba ${first.class_number} · `}{first.class_name}</p>
              <ul className="mt-3 divide-y divide-neutral-200 border-t border-neutral-200">{group.map((row,j)=><li key={j} className="flex items-center gap-3 py-2"><span className="min-w-10 rounded-md bg-[#A61E4D] px-1.5 py-1 text-center text-sm font-bold text-white">#{row.entry_number}</span><span className="flex-1 font-medium">{row.horse}</span>{!sharedTime&&times[j]&&<span className="text-right text-xs">{times[j]}</span>}</li>)}</ul>
              {startList&&<a className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-[#123E59] underline" href={startList} rel="noreferrer">Ver orden de ingreso</a>}
            </article>;
          })}</div>}
        </section>
        <section aria-labelledby="priv-results">
          <h2 id="priv-results" className="mb-2 text-xl font-bold text-[#123E59]">Mis resultados</h2>
          <p className="mb-3 text-sm text-neutral-600">Resultados oficiales</p>
          {data.results.length>0&&<div className="mb-3 flex flex-wrap gap-2">
            <select aria-label="Filtrar por caballo" className="min-h-11 max-w-full rounded-lg border border-neutral-300 bg-white px-2" value={horse} onChange={e=>setHorse(e.target.value)}><option value="">Todos los caballos</option>{horses.map(h=><option key={h}>{h}</option>)}</select>
            <select aria-label="Filtrar por año" className="min-h-11 rounded-lg border border-neutral-300 bg-white px-2" value={year} onChange={e=>setYear(e.target.value)}><option value="">Todos los años</option>{years.map(y=><option key={y}>{y}</option>)}</select>
          </div>}
          {rows.length ? <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white"><table className="w-full table-fixed text-left text-xs sm:text-sm">
            <thead className="bg-[#123E59] text-white"><tr><th scope="col" className="w-[24%] p-2">Fecha</th><th scope="col" className="p-2">Caballo</th><th scope="col" className="w-[30%] p-2">Prueba</th><th scope="col" className="w-12 p-1 text-center sm:w-20">Puesto</th></tr></thead>
            <tbody className="divide-y divide-neutral-200">{rows.map((r,i)=><tr className="align-top" key={i}><td className="p-2 tabular-nums">{privateRiderDate(r.date)}</td><td className="break-words p-2 font-semibold">{r.horse}</td><td className="break-words p-2">{r.class_name}<span className="block text-neutral-500">{r.event}</span></td><td className="p-1 pt-2 text-center font-bold text-[#A61E4D]">{privateRiderRank(r.rank)}</td></tr>)}</tbody>
          </table></div> : <p className={card}>{data.results.length?'No hay resultados con estos filtros.':'Todavía no hay resultados oficiales vinculados a tu ficha.'}</p>}
        </section>
      </>}
    </main>
  </div>;
}
