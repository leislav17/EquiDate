import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { rosterButton, rosterInput, rosterPrimary } from './RosterControls';

type SponsorChoice = {id: string; name: string; active: boolean};
type SponsorSelection = {selected_ids: string[]; choices: SponsorChoice[]};

export function RosterSponsorEditor({ profile, disabled = false }: {profile: number; disabled?: boolean}) {
 const [current, setCurrent] = useState<SponsorSelection | null>(null);
 const [selection, setSelection] = useState<string[]>([]);
 const [term, setTerm] = useState('');
 const [attempt, setAttempt] = useState(0);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [notice, setNotice] = useState('');
 useEffect(() => {
  const controller = new AbortController();
  void supabase.rpc('equidate_roster_sponsors', {target_profile: profile})
   .abortSignal(controller.signal).then(({data, error}) => {
    if (controller.signal.aborted) return;
    if (error || !data) {
     setError('No se pudieron cargar los sponsors de la ficha.');
     return;
    }
    const received = data as SponsorSelection;
    setCurrent(received);
    setSelection(received.selected_ids);
   });
  return () => controller.abort();
 }, [profile, attempt]);

 const dirty = Boolean(current && (selection.length !== current.selected_ids.length ||
  selection.some(id => !current.selected_ids.includes(id))));
 const visible = current?.choices.filter(sponsor => selection.includes(sponsor.id) ||
  sponsor.name.toLocaleLowerCase('es').includes(term.trim().toLocaleLowerCase('es'))) ?? [];
 const locked = busy || disabled;
 async function save() {
  if (!current || !dirty || locked) return;
  setBusy(true);
  setError('');
  setNotice('');
  try {
   const {data, error} = await supabase.rpc('equidate_roster_sponsors', {target_profile: profile, selection});
   if (error || !data) throw error ?? new Error('No se pudo guardar.');
   const received = data as SponsorSelection;
   setCurrent(received);
   setSelection(received.selected_ids);
   setNotice('Sponsors guardados.');
  } catch {
   setError('No se pudieron guardar los sponsors. Tus cambios siguen seleccionados.');
  } finally {
   setBusy(false);
  }
 }
 return <fieldset className="mt-5 space-y-2 rounded-lg border border-slate-200 p-3" aria-busy={!current && !error || busy}>
  <legend className="px-1 font-bold text-[#123E59]">Sponsors asociados</legend>
  <p className="text-sm text-slate-600">Podés elegir más de uno. En la vista pública solo aparecen los sponsors vigentes.</p>
  {!current && !error && <p role="status" className="text-sm">Cargando sponsors…</p>}
  {current && current.choices.length > 0 && <>
   {current.choices.length > 6 && <label className="block text-sm">Buscar sponsor
    <input className={rosterInput} type="search" value={term} onChange={e => setTerm(e.target.value)}/>
   </label>}
   <div className="max-h-52 overflow-auto">
    {visible.map(sponsor => <label key={sponsor.id} className="flex min-h-11 items-center gap-2 text-sm">
     <input type="checkbox" checked={selection.includes(sponsor.id)} disabled={locked} onChange={e => {
      const checked = e.target.checked;
      setNotice('');
      setSelection(previous => checked ? [...previous, sponsor.id] : previous.filter(id => id !== sponsor.id));
     }}/>
     <span>{sponsor.name}{!sponsor.active && <span className="text-slate-600"> (no visible actualmente)</span>}</span>
    </label>)}
    {!visible.length && <p className="text-sm">No hay sponsors que coincidan con la búsqueda.</p>}
   </div>
   <button type="button" className={rosterPrimary} disabled={locked || !dirty} onClick={() => void save()}>
    {busy ? 'Guardando sponsors…' : 'Guardar sponsors'}
   </button>
  </>}
  {current && !current.choices.length && <p className="text-sm">Todavía no hay sponsors en el catálogo.</p>}
  {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  {!current && error && <button type="button" className={rosterButton} onClick={() => {
   setError('');
   setAttempt(previous => previous + 1);
  }}>Reintentar</button>}
  {notice && <p role="status" className="text-sm">{notice}</p>}
 </fieldset>;
}
