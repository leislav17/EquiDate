import { useCompetitionLabels } from '../CompetitionLabels';
import React, { useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { parseLiveEntryLabel } from '../../utils/liveEntryPosition';

export type LiveEntryEdit = { rider: string; horse: string; category?: string; club?: string | null; entry_label?: string | null } &
  ({ id: string; position?: number | null } | { position: number });

export function liveEntryEditLabel(row?: LiveEntryEdit): string {
  return row?.entry_label ?? row?.position?.toString() ?? '';
}

export function ManualEntryForm({ eventId, classId, versionId, row, inline = false, done, cancel }: {
  eventId: string;
  classId: string;
  versionId: string;
  row?: LiveEntryEdit;
  inline?: boolean;
  done: () => void;
  cancel: () => void;
}) {
  const labels=useCompetitionLabels();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitLock = useRef(false);

  return <form aria-label={inline ? "Editar datos del binomio" : undefined}
    className={inline
      ? "grid min-w-0 grid-cols-[minmax(4.5rem,1fr)_minmax(0,2.5fr)] gap-2"
      : "my-4 flex flex-wrap items-end gap-3"} onSubmit={async event => {
    event.preventDefault();
    if (submitLock.current) return;

    const fields = new FormData(event.currentTarget);
    const values = {
      rider: String(fields.get('rider') ?? '').trim(),
      horse: String(fields.get('horse') ?? '').trim(),
      category: labels.category(String(fields.get('category') ?? '')).name.toLocaleUpperCase('es-AR'),
    };
    if (Object.values(values).some(value => !value || value.length > 160)) {
      setError('Completá jinete, caballo y categoría con hasta 160 caracteres cada uno.');
      return;
    }

    const club = labels.club(String(fields.get('club') ?? '')).name;
    if (club.length > 300) {
      setError('El club puede tener hasta 300 caracteres.');
      return;
    }

    let entryLabel: string | null = null;
    try {
      entryLabel = parseLiveEntryLabel(String(fields.get('entryLabel') ?? ''));
      if (row && liveEntryEditLabel(row) && !entryLabel) throw new Error('Ingresá el número o la letra del orden.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Revisá el número del orden.');
      return;
    }

    submitLock.current = true;
    setBusy(true);
    setError('');
    try {
      if (row) {
        const { error: saveError } = await supabase.rpc('equidate_edit_live_entry_with_order', {
          target_event: eventId, target_class: classId, start_version: versionId || null,
          target_manual: 'id' in row ? row.id : null,
          target_position: 'id' in row ? null : row.position,
          rider_name: values.rider, horse_name: values.horse, category_name: values.category, club_name: club || null, entry_number: entryLabel,
        });
        if (saveError) throw saveError;
      } else {
        const { error: saveError } = await supabase.rpc('equidate_add_ordered_live_entry', {
          target_event: eventId, target_class: classId, start_version: versionId || null,
          rider_name: values.rider, horse_name: values.horse, category_name: values.category, entry_number: entryLabel,
        });
        if (saveError) throw saveError;
      }
      done();
    } catch (error) {
      setError(error && typeof error === 'object' && 'code' in error && error.code === '23505'
        ? 'Ese número o letra ya está ocupado. Elegí otro para este binomio.'
        : 'No se pudo guardar el binomio. Revisá los datos e intentá nuevamente.');
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }}>
    {[
      ...(row ? [{ name: 'entryLabel', label: 'Orden de ingreso', value: liveEntryEditLabel(row), required: !!liveEntryEditLabel(row) }] : []),
      { name: 'rider', label: 'Nombre y apellido del jinete', value: row?.rider, required: true },
      { name: 'horse', label: 'Caballo', value: row?.horse, required: true },
      { name: 'category', label: 'Categoría', value: labels.category(row?.category).name.toLocaleUpperCase('es-AR'), required: true },
      ...(row ? [{ name: 'club', label: 'Club (opcional)', value: labels.club(row.club).name, required: false }] : []),
      ...(!row ? [{ name: 'entryLabel', label: 'Orden de ingreso (opcional)', value: '', required: false }] : []),
    ].map(field => <label key={field.name} className={inline ? `min-w-0 text-xs font-semibold text-[#123E59] ${field.name === 'entryLabel' || field.name === 'rider' ? '' : 'col-span-full'}` : "text-sm w-full sm:w-auto"}>{field.label}
      <input name={field.name} defaultValue={field.value ?? ''} required={field.required} maxLength={field.name === 'club' ? 300 : 160}
        onBlur={event=>{
          if(field.name==='category')event.currentTarget.value=labels.category(event.currentTarget.value).name.toLocaleUpperCase('es-AR');
          if(field.name==='club')event.currentTarget.value=labels.club(event.currentTarget.value).name;
        }} disabled={busy} className={inline ? "mt-1 block w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm font-normal" : "block border rounded p-2 w-full sm:w-40 mt-1"} />
    </label>)}
    <div className={inline ? "col-span-full flex flex-wrap gap-2" : "contents"}>
    <button type="submit" disabled={busy} className="rounded bg-[#123E59] text-white px-4 py-2 min-h-10 font-bold">
      {busy ? 'Guardando…' : 'Guardar binomio'}
    </button>
    <button type="button" disabled={busy} onClick={cancel} className="rounded px-4 py-2 min-h-10 font-bold text-[#123E59]">
      Cancelar
    </button>
    </div>
    {error && <p role="alert" className="col-span-full text-red-700">{error}</p>}
  </form>;
}
