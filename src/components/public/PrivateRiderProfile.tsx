import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { PublicListZoom } from './PublicListZoom';
import { EquiDateHeaderLogo } from '../common/EquiDateHeaderLogo';
import { publicReadClient } from '../../lib/supabase';
import { filterPrivateResults, sortPrivateResults, groupPrivateUpcoming, privateRiderDate, privateRiderMarks, privateRiderRank, privateRiderStartList, privateRiderTime, privateRiderResultsPath, readPrivateRiderSession, savePrivateRiderSession, type PrivateRiderData, type PrivateResultSort } from '../../utils/privateRiderProfile';

const primary = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-[#123E59] px-4 py-2 font-bold text-white disabled:opacity-45';
const card = 'rounded-xl border border-neutral-200 bg-white p-4';

export function PrivateRiderProfile({slug,initialToken}: {slug: string;initialToken?:string}) {
  const [password,setPassword] = useState('');
  const [visible,setVisible] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [token,setToken] = useState(() => initialToken || readPrivateRiderSession(slug));
  const [verifyAttempt,setVerifyAttempt] = useState(0);
  const [published,setPublished] = useState<{key:string; ids:Set<string>}|null>(null);
  const [data,setData] = useState<PrivateRiderData|null>(null);
  const [horse,setHorse] = useState('');
  const [year,setYear] = useState('');
  const [sort,setSort] = useState<PrivateResultSort>('date');
  const session = {profile_slug:slug,session_token:token};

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
          {profile_slug:slug,session_token:token}).abortSignal(current.signal);
        if (!active) return;
        if (result.error) {setData(null);setError('No pudimos verificar el acceso. Probá de nuevo.');return;}
        if (!result.data) {savePrivateRiderSession(slug,'');setData(null);setToken('');setHorse('');setYear('');setSort('date');setError('El acceso venció. Volvé a ingresar la contraseña.');return;}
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
  }, [slug,token,verifyAttempt]);

  async function unlock(event: FormEvent) {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);setError('');
    try {
      const {data: access,error: failed} = await publicReadClient().rpc('equidate_private_profile_unlock',
        {profile_slug:slug,access_password:password});
      if (failed || !access?.authorized || typeof access.token !== 'string') {
        setError('No pudimos abrir el perfil. Revisá la contraseña o intentá más tarde.');return;
      }
      savePrivateRiderSession(slug,access.token);
      setToken(access.token);
    } catch {setError('No pudimos abrir el perfil. Intentá más tarde.');}
    finally {setBusy(false);setPassword('');setVisible(false);}
  }

  async function logout() {
    savePrivateRiderSession(slug,'');
    setToken('');setData(null);setError('');setHorse('');setYear('');setSort('date');
    if (!session.session_token) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    try { await publicReadClient().rpc('equidate_private_profile_lock',session).abortSignal(controller.signal); }
    catch { /* local access is cleared even if the network is unavailable */ }
    finally { clearTimeout(timeout); }
  }

  async function goHome() {
    await logout();
    window.location.assign('/');
  }

  const publishedKey = [...new Set((data?.results ?? []).flatMap(row => {
    const path = privateRiderResultsPath(row.path);
    return path ? [path.split('/').at(-1)!] : [];
  }))].sort().join(',');
  useEffect(() => {
    if (!publishedKey) return;
    const request = new AbortController();
    const ids = publishedKey.split(',');
    const read = async () => {
      // The TEST profile may contain a copy of a result whose list is not published in TEST.
      const checked = new Set<string>();
      for (let i=0;i<ids.length;i+=75) {
        const {data,error} = await publicReadClient().from('result_lists').select('class_id')
          .in('class_id',ids.slice(i,i+75)).not('version_id','is',null).abortSignal(request.signal);
        if (request.signal.aborted) return;
        if (!error) for (const row of data ?? []) checked.add(row.class_id);
      }
      setPublished({key:publishedKey,ids:checked});
    };
    void read().catch(()=>{});
    return ()=>request.abort();
  },[publishedKey]);

  const upcoming = groupPrivateUpcoming(data?.upcoming || []);
  const rows = sortPrivateResults(filterPrivateResults(data?.results || [],horse,year),sort);
  const horses = [...new Set(data?.results.map(r=>r.horse).filter(Boolean) || [])].sort((a,b)=>a.localeCompare(b,'es'));
  const years = [...new Set(data?.results.map(r=>r.date.slice(0,4)) || [])].sort().reverse();
  return <div className="min-h-screen bg-[#f4f6f8] text-neutral-900">
    <header className="shrink-0 border-b border-[#0e3247] bg-[#123E59] text-white shadow-sm">
      <div className="equidate-container relative flex h-16 items-center justify-center">
        <button type="button" onClick={() => void goHome()} title="EquiDate — Inicio" aria-label="EquiDate — Inicio" className="flex min-h-11 items-center gap-1.5 rounded-lg hover:opacity-90 focus-visible:ring-2 focus-visible:ring-white/30 sm:gap-3">
          <EquiDateHeaderLogo/>
        </button>
        {!!token&&<button type="button" onClick={()=>void logout()} className="absolute right-1 min-h-11 max-w-[22%] rounded-md px-1 text-xs leading-tight text-white underline sm:right-3 sm:text-sm">Cerrar acceso</button>}
      </div>
    </header>
    <main className="equidate-container space-y-6 py-4 sm:py-6">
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
      </section> : !data ? <div>
        <p role={error?'alert':'status'}>{error||'Verificando acceso…'}</p>
        {error&&<button type="button" className={primary+' mt-3'} onClick={()=>{setError('');setVerifyAttempt(n=>n+1);}}>Reintentar</button>}
      </div> : <>
        <div><span className="inline-flex items-center gap-1 rounded-full bg-[#f4dfe8] px-2.5 py-1 text-xs font-bold uppercase text-[#8d1941]"><LockKeyhole size={13}/> Mi perfil privado</span>
        <h1 className="mt-2 text-2xl font-extrabold text-[#123E59] sm:text-3xl">{data.name}</h1></div>
        {upcoming.length>0&&<section aria-labelledby="priv-upcoming">
          <h2 id="priv-upcoming" className="mb-2 text-xl font-bold text-[#123E59]">Próximos concursos</h2>
          <p className="mb-3 text-sm text-neutral-600">Órdenes de ingreso publicados</p>
          <div className="grid gap-3 sm:grid-cols-2">{upcoming.map((group,i)=>{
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
          })}</div>
        </section>}
        <section aria-labelledby="priv-results">
          <h2 id="priv-results" className="mb-2 text-xl font-bold text-[#123E59]">Mis resultados</h2>
          {data.results.length>0&&<div className="mb-3 flex flex-wrap gap-2">
            <select aria-label="Filtrar por caballo" className="min-h-11 max-w-full rounded-lg border border-neutral-300 bg-white px-2" value={horse} onChange={e=>setHorse(e.target.value)}><option value="">Todos los caballos</option>{horses.map(h=><option key={h}>{h}</option>)}</select>
            <select aria-label="Filtrar por año" className="min-h-11 rounded-lg border border-neutral-300 bg-white px-2" value={year} onChange={e=>setYear(e.target.value)}><option value="">Todos los años</option>{years.map(y=><option key={y}>{y}</option>)}</select>
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">Ordenar por
              <select className="min-h-11 rounded-lg border border-neutral-300 bg-white px-2 font-normal" value={sort} onChange={e=>setSort(e.target.value as PrivateResultSort)}><option value="date">Fecha (más reciente)</option><option value="rank">Puesto (mejor primero)</option><option value="horse">Caballo (A–Z)</option></select>
            </label>
          </div>}
          {rows.length ? <PublicListZoom startAtMinimum>
            <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
              <table className="w-full min-w-[19rem] table-auto text-left text-xs sm:text-sm">
                <thead className="bg-[#123E59] text-white"><tr>
                  <th scope="col" className="w-[17%] px-1 py-2 sm:px-2">Fecha</th>
                  <th scope="col" className="w-[21%] px-1 py-2 sm:px-2">Caballo</th>
                  <th scope="col" className="w-[20%] px-1 py-2 sm:px-2">Prueba</th>
                  <th scope="col" className="w-[12%] px-0.5 py-2 text-center">Puesto</th>
                  <th scope="col" className="w-[30%] px-1 py-2 sm:px-2">Faltas y tiempo</th>
                </tr></thead>
                <tbody className="divide-y divide-neutral-200">{rows.map((r,i)=>{const marks=privateRiderMarks(r);
                  const href=privateRiderResultsPath(r.path);
                  const official=href && published?.key===publishedKey && published.ids.has(href.split('/').at(-1)!);
                  return <tr className="align-top" key={i}>
                  <td className="whitespace-nowrap px-1 py-2 tabular-nums sm:px-2">{privateRiderDate(r.date)}</td>
                  <td className="[overflow-wrap:anywhere] px-1 py-2 font-semibold sm:px-2">{r.horse}</td>
                  <td className="[overflow-wrap:anywhere] px-1 py-2 sm:px-2">{official?<a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#123E59] underline underline-offset-2" title="Ver resultados oficiales (abre en otra pestaña)">{r.class_name}<span className="sr-only"> (abre en otra pestaña)</span></a>:r.class_name}<span className="block text-neutral-500">{r.event}</span></td>
                  <td className="break-words px-0.5 py-2 text-center font-bold text-[#A61E4D]">{privateRiderRank(r.rank)}</td>
                  <td className="relative px-1 py-2 tabular-nums text-neutral-700 sm:px-2" title={marks.label}>
                    <span aria-hidden="true" className="inline-block whitespace-nowrap text-[0.6875rem] sm:text-sm">{marks.text}</span><span className="sr-only">{marks.label}</span>
                  </td>
                </tr>})}</tbody>
              </table>
            </div>
          </PublicListZoom> : <p className={card}>{data.results.length?'No hay resultados con estos filtros.':'Todavía no hay resultados oficiales vinculados a tu ficha.'}</p>}
        </section>
      </>}
    </main>
  </div>;
}
