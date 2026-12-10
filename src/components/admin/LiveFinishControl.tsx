import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

export function LiveFinishControl({ eventId, classId }: { eventId: string; classId: string }) {
  const [finishedAt, setFinishedAt] = useState<string | null | undefined>(undefined);
  const [started, setStarted] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const read = async () => supabase.rpc('equidate_live_class_finished', { target_event: eventId, target_class: classId });

  useEffect(() => {
    let active = true;
    void read().then(({ data, error }) => {
      if (!active) return;
      if (error) setError('No se pudo consultar si la prueba está terminada.');
      else { setStarted(data?.started === true); setFinishedAt(data?.finished_at ?? null); }
    });
    return () => { active = false; };
  }, [eventId, classId]);

  const changeFinished = async () => {
    if (busy || finishedAt === undefined) return;
    setBusy(true);
    setError('');
    const { data, error } = await supabase.rpc('equidate_live_class_finished', {
      target_event: eventId, target_class: classId, mark_finished: !finishedAt,
    });
    if (error) setError('No se pudo actualizar el estado de la prueba.');
    else setFinishedAt(data?.finished_at ?? null);
    setBusy(false);
  };

  if (!started) return <p className="text-sm text-neutral-600">La carga en vivo de esta prueba todavía no empezó.</p>;

  return <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 px-3 py-2">
    <p className="text-sm font-semibold text-[#123E59]" role="status">{
      finishedAt === undefined ? 'Estado de la prueba' : finishedAt ? 'Prueba terminada' : 'Prueba en curso'
    }</p>
    <button type="button" disabled={busy || finishedAt === undefined} onClick={() => void changeFinished()}
      className="min-h-11 rounded-lg border border-[#123E59] px-3 text-sm font-bold text-[#123E59] disabled:opacity-50">
      {busy ? 'Guardando…' : finishedAt ? 'Reabrir prueba' : 'Marcar prueba terminada'}
    </button>
    {error && <p role="alert" className="w-full text-sm text-red-700">{error}</p>}
  </div>;
}
