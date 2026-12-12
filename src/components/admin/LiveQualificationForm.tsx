import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { readQualificationLimits, type QualificationLimits } from '../../utils/liveQualificationLimits';

export function LiveQualificationForm({ eventId, classId, categories }: {
  eventId: string; classId: string; categories: { key: string; label: string }[];
}) {
  const [saved, setSaved] = useState<QualificationLimits | null>(null);
  const [draft, setDraft] = useState<QualificationLimits>({});
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    void supabase.rpc('equidate_live_qualification_limits', { target_event: eventId, target_class: classId })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) { setError('No se pudo consultar la cantidad de clasificados.'); return; }
        const limits = readQualificationLimits(data);
        setSaved(limits); setDraft(limits); setError('');
      });
    return () => { active = false; };
  }, [eventId, classId, reload]);

  const change = (key: string, value: string) => {
    if (value && (!/^\d+$/.test(value) || Number(value) > 9999)) return;
    setDraft(previous => {
      const next = { ...previous };
      if (value === '') delete next[key];
      else next[key] = Number(value);
      return next;
    });
    setMessage('');
  };
  const save = async () => {
    if (!saved || saving) return;
    setSaving(true); setError(''); setMessage('');
    try {
      const response = await supabase.rpc('equidate_live_qualification_limits', {
        target_event: eventId, target_class: classId, expected: saved, proposed: draft,
      });
      if (response.error?.code === '40001') {
        setError('Otra sesión cambió los cupos. Volvé a cargarlos antes de guardar.');
        return;
      }
      if (response.error) throw response.error;
      const next = readQualificationLimits(response.data);
      setSaved(next); setDraft(next); setMessage('Cantidades guardadas.');
    } catch {
      setError('No se pudieron guardar las cantidades.');
    } finally {
      setSaving(false);
    }
  };

  return <details className="mb-4 rounded-lg border border-neutral-200 p-3">
    <summary className="cursor-pointer font-bold text-[#123E59]">Cantidad de clasificados</summary>
    <div className="mt-3 space-y-3">
      <p className="text-xs text-neutral-600">Dejá el campo vacío para no marcar clasificados. Si hay un empate en el último puesto, todos los empatados llevan cucarda.</p>
      {!categories.length && <p className="text-sm text-neutral-600">Todavía no hay categorías en el orden de ingreso.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {categories.map(({ key, label }) => <label key={key} className="text-sm font-semibold text-[#123E59]"><span className="uppercase">{label}</span>
          <input type="text" inputMode="numeric" aria-label={`Cantidad de clasificados · ${label}`}
            className="mt-1 block h-10 w-full rounded-lg border border-neutral-300 px-2 text-sm font-normal"
            placeholder="Sin cupo" value={draft[key] ?? ''} disabled={!saved || saving} onChange={e => change(key,e.target.value)} />
        </label>)}
      </div>
      {categories.length > 0 && <button type="button" disabled={!saved || saving} onClick={() => void save()}
        className="min-h-10 rounded-lg bg-[#123E59] px-3 text-sm font-bold text-white disabled:opacity-50">Guardar cantidades</button>}
      {error && <div className="space-x-2 text-sm"><span role="alert" className="text-red-700">{error}</span>
        <button type="button" disabled={saving} onClick={() => setReload(value => value + 1)} className="font-bold text-[#123E59] underline">Volver a cargar</button></div>}
      {message && <p role="status" className="text-sm text-[#123E59]">{message}</p>}
    </div>
  </details>;
}
