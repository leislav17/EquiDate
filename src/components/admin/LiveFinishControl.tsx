import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

export function LiveFinishControl({ eventId, classId, toolbarButtonClass, refreshRevision, adjacentAction, onFinishedChange }: { eventId: string; classId: string; toolbarButtonClass?: string; refreshRevision?: number; adjacentAction?: React.ReactNode; onFinishedChange?: () => void }) {
  const [finishedAt, setFinishedAt] = useState<string | null | undefined>(undefined);
  const [started, setStarted] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const read = async () => supabase.rpc('equidate_live_class_finished', { target_event: eventId, target_class: classId });

  useEffect(() => {
    if(busy)return;
    let active = true;
    void read().then(({ data, error }) => {
      if (!active) return;
      if (error) setError('No se pudo consultar si la prueba está terminada.');
      else { setStarted(data?.started === true); setFinishedAt(data?.finished_at ?? null); }
    });
    return () => { active = false; };
  }, [eventId, classId, refreshRevision, busy]);

  const changeFinished = async () => {
    if (busy || finishedAt === undefined) return;
    setBusy(true);
    setError('');
    const { data, error } = await supabase.rpc('equidate_live_class_finished', {
      target_event: eventId, target_class: classId, mark_finished: !finishedAt,
    });
    if (error) setError('No se pudo actualizar el estado de la prueba.');
    else { setFinishedAt(data?.finished_at ?? null); onFinishedChange?.(); }
    setBusy(false);
  };

  if (!started) return <p className={toolbarButtonClass ? "order-last w-full text-sm text-neutral-600" : "text-sm text-neutral-600"}>La carga en vivo de esta prueba todavía no empezó.</p>;

  const status = <p className={toolbarButtonClass ? "order-last w-full text-xs font-semibold text-[#123E59]" : "text-sm font-semibold text-[#123E59]"} role="status">{
    finishedAt === undefined ? 'Estado de la prueba' : finishedAt ? 'Prueba terminada' : 'Prueba en curso'
  }</p>;
  const button = <button type="button" disabled={busy || finishedAt === undefined} onClick={() => void changeFinished()}
    className={toolbarButtonClass ?? "min-h-11 rounded-lg border border-[#123E59] px-3 text-sm font-bold text-[#123E59] disabled:opacity-50"}>
    {busy ? 'Guardando…' : finishedAt ? 'Reabrir prueba' : 'Marcar prueba terminada'}
  </button>;
  const alert = error && <p role="alert" className={toolbarButtonClass ? "order-last w-full text-sm text-red-700" : "w-full text-sm text-red-700"}>{error}</p>;

  if (toolbarButtonClass) return <>{adjacentAction ? <div className="inline-flex gap-2">{button}{adjacentAction}</div> : button}{status}{alert}</>;
  return <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 px-3 py-2">
    {status}{button}{alert}
  </div>;
}
