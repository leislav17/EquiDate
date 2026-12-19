import { useEffect, useState } from 'react';
import { isLiveSettingsConflict, rebaseLiveSettings } from '../../utils/liveSettingsConflict';
import { supabase } from '../../lib/supabase';
import {
  resolvePartTimes, timeGroup, type LiveTimeLimits, type Part, type TimeField,
} from '../../utils/liveTimeLimits';

type Props = {
  eventId: string;
  classId: string;
  height?: number;
  secondHeight?: number;
  categories: (string | undefined)[];
  firstLabel: string;
  secondLabel?: string;
  tableC?: boolean;
  doubleRound?: boolean;
  doubleRoundLocked?: boolean;
  onLimitsChange?: (classId: string, limits: LiveTimeLimits) => void;
};

export function LiveTimeLimitsForm({ eventId, classId, height, secondHeight, categories, firstLabel, secondLabel, tableC = false, doubleRound=false, doubleRoundLocked=false, onLimitsChange }: Props) {
  const [saved, setSaved] = useState<LiveTimeLimits | null>(null);
  const [draft, setDraft] = useState<LiveTimeLimits>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    void supabase.rpc('equidate_live_time_limits', { target_event: eventId, target_class: classId })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setError('No se pudieron obtener los tiempos.');
          return;
        }
        setSaved(data);
        setDraft(data);
        onLimitsChange?.(classId, data ?? {});
        setError('');
      });
    return () => { active = false; };
  }, [eventId, classId, reload, onLimitsChange]);

  const parts: [Part, string][] = [['1', firstLabel]];
  if (secondLabel) parts.push(['2', secondLabel]);

  const change = (part: Part, field: TimeField, raw: string) => {
    const value = Number(raw);
    if (raw && (!Number.isInteger(value) || value <= 0 || value > 999999)) return;
    setDraft(current => {
      const next = { ...current[part] };
      if (raw) next[field] = value;
      else delete next[field];
      return { ...current, [part]: next };
    });
    setMessage('');
  };

  const save = async (mode?: "faults_time" | "faults_only") => {
    if (!saved || saving || (mode && doubleRoundLocked)) return;
    const proposed = mode ? { ...saved } : draft;
    if (mode==='faults_only') proposed.doubleRoundMode='faults_only';
    if (mode==='faults_time') delete proposed.doubleRoundMode;
    const isCorrection = mode ? false : tableC ? saved[1]?.knockdownSeconds != null && saved[1]?.knockdownSeconds !== draft[1]?.knockdownSeconds : parts.some(([part]) => {
      const partHeight = part === '2' ? secondHeight ?? height : height;
      const before = resolvePartTimes(saved[part], partHeight);
      const after = resolvePartTimes(draft[part], partHeight);
      return (['sharedAllowed', 'schoolAllowed', 'thirdAllowed'] as const)
        .some(field => before[field] != null && before[field] !== after[field]);
    });
    if (isCorrection && !window.confirm(tableC ? 'El cambio recalculará los tiempos de Tabla C ya cargados. ¿Guardar?' : 'El cambio recalculará las faltas por tiempo de los resultados ya cargados. ¿Guardar?')) return;

    setSaving(true);
    setError('');
    setMessage('');
    try {
      const { data, error } = await supabase.rpc('equidate_live_time_limits', {
        target_event: eventId, target_class: classId, expected: saved, proposed,
      });
      if (error) {
        if (mode && error.code === '55000') {
          setError('La modalidad ya no se puede cambiar: el segundo recorrido fue confirmado o la prueba terminó.');
          return;
        }
        if (mode && error.code === '22023') {
          setError('Este entorno todavía no admite guardar la modalidad de doble recorrido.');
          return;
        }
        if (isLiveSettingsConflict(error.code)) {
          const latest = await supabase.rpc('equidate_live_time_limits', { target_event: eventId, target_class: classId });
          if (latest.error || !latest.data) {
            setError('Otra sesión cambió los tiempos. No pude leer los valores nuevos. Conservé tu borrador.');
            return;
          }
          const current = latest.data as LiveTimeLimits;
          setDraft(previous => rebaseLiveSettings(saved, previous, current));
          setSaved(current);
          onLimitsChange?.(classId, current);
          setError(mode
            ? 'Otra sesión cambió la configuración. Revisá la modalidad actual antes de volver a elegir.'
            : 'Otra sesión cambió los tiempos. Conservé lo que editaste y actualicé los demás campos. Revisá antes de guardar de nuevo.');
          return;
        }
        throw error;
      }
      setSaved(data);
      if (mode) setDraft(current=>{
        const next={...current};
        if (data?.doubleRoundMode==='faults_only') next.doubleRoundMode='faults_only';
        else delete next.doubleRoundMode;
        return next;
      });
      else setDraft(data);
      onLimitsChange?.(classId, data ?? {});
      setMessage(mode ? 'Modalidad del doble recorrido guardada.' : tableC ? 'Penalización guardada. Se actualizaron los tiempos de Tabla C.' : 'Tiempos guardados. Se actualizaron las faltas por tiempo.');
    } catch {
      setError(mode ? 'No se pudo guardar la modalidad. Volvé a intentar.' : 'No se pudieron guardar los tiempos. Volvé a intentar.');
    } finally {
      setSaving(false);
    }
  };

  return (<>
    {doubleRound && <div className="mb-4 rounded-lg border border-neutral-200 p-3">
      <label className="block text-sm font-bold text-[#123E59]">Modalidad del doble recorrido
        <select value={saved?.doubleRoundMode ?? 'faults_time'} disabled={!saved || saving || doubleRoundLocked}
          className="mt-1 block min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 text-sm"
          onChange={e=>void save(e.target.value==='faults_only'?'faults_only':'faults_time')}>
          <option value="faults_time">Faltas y tiempo</option>
          <option value="faults_only">Solo faltas</option>
        </select>
      </label>
      <p className="mt-1 text-xs text-neutral-600">{doubleRoundLocked ? 'La modalidad se elige antes de confirmar el segundo recorrido.' : 'En Solo faltas, el tiempo no desempata y los clasificados entran en el orden del primer recorrido.'}</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {error && <button type="button" className="mt-2 text-sm underline" onClick={()=>setReload(value=>value+1)}>Volver a cargar</button>}
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    </div>}
    <details className="mb-4 rounded-lg border border-neutral-200 p-3">
      <summary className="cursor-pointer font-bold text-[#123E59]">{tableC ? 'Penalización por derribo' : 'Tiempo acordado'}</summary>
      {!doubleRound && error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {!doubleRound && error && <button type="button" className="mt-2 text-sm underline" onClick={() => setReload(value => value + 1)}>Volver a cargar tiempos</button>}
      {!doubleRound && message && <p role="status" className="mt-2 text-sm">{message}</p>}
      {saved && (
        <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); void save(); }}>
          {tableC ? <label className="block text-sm font-semibold">Segundos por derribo
            <select aria-label="Segundos por derribo" className="mt-1 block min-h-10 rounded-lg border border-neutral-300 bg-white px-2"
              disabled={saving} value={draft[1]?.knockdownSeconds ?? ''} onChange={event=>change('1','knockdownSeconds',event.target.value)}>
              <option value="">Elegí 3 o 4 segundos</option><option value="3">3 s</option><option value="4">4 s</option>
            </select>
          </label> : parts.map(([part, label]) => {
            const inputs = draft[part] ?? {};
            const partHeight = part === '2' ? secondHeight ?? height : height;
            const groups = new Set(categories.map(category => timeGroup(category, partHeight)));
            const hasSchool = groups.has('school');
            const hasThird = groups.has('third');
            const hasShared = (!hasSchool && !hasThird) || (groups.has('shared') && hasSchool && hasThird);
            const resolved = resolvePartTimes(inputs, partHeight);
            const input = (field: TimeField, title: string) => (
              <label className="block text-sm" key={field}>
                <span className="block font-medium">{title}</span>
                <input type="number" min="1" max="999999" step="1" disabled={saving}
                  className="mt-1 w-full rounded border border-neutral-300 p-2"
                  value={inputs[field] ?? ''} onChange={event => change(part, field, event.target.value)}
                  placeholder={resolved[field]?.toString()}
                  aria-describedby={resolved[field] != null && inputs[field] == null ? `${part}-${field}-suggestion` : undefined} />
                {resolved[field] != null && inputs[field] == null &&
                  <span id={`${part}-${field}-suggestion`} className="text-xs text-neutral-600">Sugerido · {resolved[field]} s</span>}
              </label>
            );
            return (
              <fieldset key={part} className="rounded border border-neutral-200 p-3">
                <legend className="px-1 text-sm font-semibold">{label}</legend>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(hasSchool || hasThird) && input('distance', 'Distancia (m, opcional)')}
                  {hasShared && input('sharedAllowed', 'Tiempo acordado (s)')}
                  {hasShared && input('sharedOptimal', 'Tiempo óptimo (s, opcional)')}
                  {hasSchool && input('schoolAllowed', 'Escuela · Acordado (s)')}
                  {hasSchool && input('schoolOptimal', 'Escuela · Óptimo (s)')}
                  {hasThird && input('thirdAllowed', 'Tercera · Acordado (s)')}
                  {hasThird && input('thirdOptimal', 'Tercera · Óptimo (s)')}
                </div>
              </fieldset>
            );
          })}
          <button type="submit" disabled={saving || (tableC && ![3,4].includes(draft[1]?.knockdownSeconds ?? 0)) || JSON.stringify(saved) === JSON.stringify(draft)}
            className="rounded bg-[#A61E4D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? 'Guardando…' : 'Guardar tiempos'}
          </button>
        </form>
      )}
    </details>
  </>);
}
