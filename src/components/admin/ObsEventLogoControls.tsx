import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Plus, Save, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { obsUploadImageTypes, uploadObsEventLogo } from '../../lib/obsLogoUpload';
import { OBS_LOGO_BUCKET, obsCatalogLogoChoice, obsUploadedLogoFilename, obsUploadedLogoName, obsUploadedLogoPath } from '../../utils/obsEntry';
import { OBS_EVENT_LOGO_FIELDS, normalizeObsEventLogos } from '../../utils/obsEventLogos';

const slots = [['start_order', 'Orden de ingreso'], ['full_results', 'Resultados completos'], ['lower_left', 'Zócalo izquierdo'], ['lower_right', 'Zócalo derecho']] as const;
type Slot = typeof slots[number][0];
type Choice = { id: string; name: string; image_url?: string };
const outline = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#123E59] px-3 text-sm font-bold text-[#123E59] disabled:opacity-50';
const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#A61E4D] px-3 text-sm font-bold text-white disabled:opacity-50';

function uploadedChoice(eventId: string, logo: { id: string; name: string }): Choice {
  const path = obsUploadedLogoPath(eventId, logo.id);
  return { ...logo, image_url: path ? supabase.storage.from(OBS_LOGO_BUCKET).getPublicUrl(path).data.publicUrl : undefined };
}

async function loadUploads(eventId: string, signal: AbortSignal) {
  const choices: Choice[] = [];
  const limit = 100;
  let afterName: string | null = null;
  while (!signal.aborted) {
    const { data, error } = await supabase.rpc('equidate_obs_logo_catalog', {
      target_event: eventId, after_name: afterName,
    }).abortSignal(signal);
    if (error) return { choices, error: true };
    const rows = (data ?? []) as { object_name: string }[];
    for (const { object_name } of rows) {
      const id = obsCatalogLogoChoice(eventId, object_name);
      if (id) choices.push(uploadedChoice(eventId, { id, name: obsUploadedLogoName(obsUploadedLogoFilename(id)) }));
    }
    if (rows.length < limit) break;
    afterName = rows[rows.length - 1].object_name;
  }
  return { choices, error: false };
}

function LogoImage({ logo, large = false }: { logo: Choice; large?: boolean }) {
  const [unavailable, setUnavailable] = useState(false);
  return <span className={`flex w-full items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 p-2 ${large ? 'h-24' : 'h-20'}`}>
    {logo.image_url && !unavailable
      ? <img src={logo.image_url} className="h-full w-full object-contain" alt="" loading={large ? 'eager' : 'lazy'} referrerPolicy="no-referrer" onError={() => setUnavailable(true)} />
      : <ImageIcon size={26} className="text-neutral-400" aria-label="Vista previa no disponible" />}
  </span>;
}

export function ObsEventLogoControls({ eventId }: { eventId: string }) {
  const [saved, setSaved] = useState(() => normalizeObsEventLogos(null));
  const [assigned, setAssigned] = useState<Slot[]>([]);
  const [selected, setSelected] = useState<Choice | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string; retry?: boolean } | null>(null);
  const [dialogError, setDialogError] = useState('');
  const [catalog, setCatalog] = useState<Choice[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      supabase.from('obs_event_logo_defaults').select(OBS_EVENT_LOGO_FIELDS).eq('event_id', eventId).abortSignal(controller.signal).maybeSingle(),
      loadUploads(eventId, controller.signal),
    ]).then(([defaults, uploads]) => {
      if (controller.signal.aborted) return;
      if (defaults.error) {
        setFeedback({ error: true, retry: true, text: 'No se pudo consultar la configuración del concurso.' });
        return;
      }
      setSaved(normalizeObsEventLogos(defaults.data));
      setCatalog(uploads.choices);
      setLoaded(true);
      if (uploads.error) setFeedback({ error: true, retry: true, text: 'No se pudo cargar parte de la galería.' });
    }).catch(() => {
      if (!controller.signal.aborted) setFeedback({ error: true, retry: true, text: 'No se pudieron cargar los logos del concurso.' });
    });
    return () => controller.abort();
  }, [eventId, retry]);

  useEffect(() => {
    if (selected && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [selected]);

  const gallery = [...new Map(catalog.map(logo => [logo.id, logo])).values()];
  const available = new Set(gallery.map(logo => logo.id));
  for (const [slot] of slots) {
    const id = saved[slot];
    if (id && obsUploadedLogoPath(eventId, id) && !available.has(id)) {
      gallery.push(uploadedChoice(eventId, { id, name: obsUploadedLogoName(obsUploadedLogoFilename(id)) || 'Logo guardado' }));
      available.add(id);
    }
  }

  function open(logo: Choice) {
    setAssigned(slots.filter(([slot]) => saved[slot] === logo.id).map(([slot]) => slot));
    setDialogError('');
    setSelected(logo);
  }

  async function upload(file: File) {
    if (uploading || saving || !loaded) return;
    setUploading(true);
    setFeedback(null);
    try {
      const logo = uploadedChoice(eventId, await uploadObsEventLogo(eventId, file));
      setCatalog(previous => [logo, ...previous]);
      setFeedback({ error: false, text: 'Logo agregado a la galería.' });
      if (addButton.current?.getClientRects().length) open(logo);
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : 'No se pudo adjuntar el logo.' });
    } finally {
      setUploading(false);
    }
  }

  const next = { ...saved };
  if (selected) for (const [slot] of slots) {
    if (assigned.includes(slot)) next[slot] = selected.id;
    else if (next[slot] === selected.id) next[slot] = '';
  }
  const dirty = slots.some(([slot]) => next[slot] !== saved[slot]);

  async function save() {
    if (!selected || !loaded || saving || !dirty) return;
    setSaving(true);
    setDialogError('');
    try {
      const { data, error } = await supabase.from('obs_event_logo_defaults').upsert({ event_id: eventId, ...next }, { onConflict: 'event_id' }).select(OBS_EVENT_LOGO_FIELDS).single();
      if (error || !data) throw new Error('No se pudieron guardar los destinos del logo. Intentá de nuevo.');
      setSaved(normalizeObsEventLogos(data));
      setFeedback({ error: false, text: 'Destinos guardados para el concurso.' });
      dialog.current?.close();
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : 'No se pudieron guardar los destinos del logo.');
    } finally {
      setSaving(false);
    }
  }

  const busy = uploading || saving;
  return <div className="space-y-4 rounded-xl border border-neutral-200 bg-white p-4 sm:p-5">
    <p className="text-sm text-neutral-600">Los logos de esta galería se pueden usar en cualquier concurso. Elegí dónde aparece cada uno en este concurso; la selección se aplica a todas sus pruebas.</p>
    <input type="file" hidden accept={obsUploadImageTypes.join(',')} ref={fileInput} onChange={e => {
      const file = e.currentTarget.files?.[0];
      e.currentTarget.value = '';
      if (file) void upload(file);
    }} />
    {!loaded && !feedback && <p role="status" className="text-sm text-neutral-600">Cargando logos…</p>}
    {feedback && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-sm text-red-700' : 'text-sm text-green-700'}>{feedback.text}</p>}
    {feedback?.retry && <button type="button" className={outline} disabled={busy} onClick={() => {
      setLoaded(false); setFeedback(null); setRetry(value => value + 1);
    }}>Reintentar</button>}

    {loaded && <ul aria-label="Galería de logos" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      <li>
        <button type="button" ref={addButton} aria-label="Agregar logo" disabled={busy} onClick={() => fileInput.current?.click()}
          className="flex min-h-36 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#123E59]/40 bg-slate-50 p-2 text-sm font-bold text-[#123E59] hover:bg-slate-100 disabled:opacity-50">
          <Plus size={27} aria-hidden="true" />{uploading ? 'Adjuntando…' : 'Agregar logo'}
        </button>
      </li>
      {gallery.map(logo => {
        const destinations = slots.filter(([slot]) => saved[slot] === logo.id);
        return <li key={logo.id} className="min-w-0">
          <button type="button" aria-label={`Editar destinos de ${logo.name}`} className="flex h-full w-full flex-col gap-2 rounded-xl border border-neutral-200 p-2 text-left hover:border-[#123E59] hover:bg-slate-50 disabled:opacity-50" disabled={busy} onClick={() => open(logo)}>
            <LogoImage key={logo.image_url} logo={logo} />
            <span className="w-full break-words text-sm font-bold text-[#123E59]">{logo.name}</span>
            <span className="flex flex-wrap gap-1">
              {destinations.length ? destinations.map(([slot, label]) => <span key={slot} className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-[#A61E4D]">{label}</span>)
                : <span className="text-xs text-neutral-600">Sin asignar</span>}
            </span>
          </button>
        </li>;
      })}
    </ul>}

    <dialog ref={dialog} aria-labelledby="obs-logo-destinations-title" onClose={() => setSelected(null)} onCancel={event => { if (saving) event.preventDefault(); }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-2xl border border-neutral-200 bg-white p-4 shadow-xl backdrop:bg-slate-950/50 sm:p-5">
      {selected && <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 id="obs-logo-destinations-title" className="text-lg font-bold text-[#123E59]">¿Dónde se usa este logo?</h3>
          <button type="button" className={outline} aria-label="Cerrar" disabled={saving} onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button>
        </div>
        <LogoImage key={selected.id} logo={selected} large />
        <p className="break-words text-sm font-bold text-[#123E59]">{selected.name}</p>
        <fieldset className="space-y-2" disabled={saving}>
          <legend className="sr-only">Destinos del logo</legend>
          {slots.map(([slot, label]) => {
            const current = saved[slot];
            const other = current && current !== selected.id;
            return <label key={slot} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-neutral-200 px-3 py-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#123E59]" checked={assigned.includes(slot)} onChange={e => {
                const checked = e.currentTarget.checked;
                setAssigned(previous => checked ? [...previous, slot] : previous.filter(value => value !== slot));
              }} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[#123E59]">{label}</span>
                {other && <span className="block break-words text-xs text-neutral-600">{assigned.includes(slot) ? 'Reemplaza a: ' : 'En uso: '}{gallery.find(logo => logo.id === current)?.name ?? 'otro logo'}</span>}
              </span>
            </label>;
          })}
        </fieldset>
        {dialogError && <p role="alert" className="text-sm text-red-700">{dialogError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={outline} disabled={saving} onClick={() => dialog.current?.close()}>{dirty ? 'Cancelar' : 'Cerrar'}</button>
          <button type="button" className={primary} disabled={saving || !dirty} onClick={() => void save()}>
            <Save size={16} aria-hidden="true" />{saving ? 'Guardando…' : 'Guardar destinos'}
          </button>
        </div>
      </div>}
    </dialog>
  </div>;
}
