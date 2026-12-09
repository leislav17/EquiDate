import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Pencil, Plus } from 'lucide-react';
import { useEquestrian } from '../../context/EquestrianContext';
import { useRiderAssociations } from '../../hooks/useRiderAssociations';
import { supabase } from '../../lib/supabase';
import { navigate } from '../../utils/navigation';
import { normalizeRider, riderDirectory } from '../../utils/riders';
import { registryCandidates, registryExactNames, type RegistryKind, type RegistryRecord } from '../../utils/registry';

const borderButton = 'min-h-11 rounded-lg border border-neutral-200 px-3 font-semibold text-[#123E59] disabled:opacity-50';
const input = 'mt-1 block min-h-11 w-full rounded-lg border border-neutral-300 px-3 text-neutral-900';
type Draft = Pick<RegistryRecord, 'kind' | 'name' | 'club' | 'category' | 'equidate_key'> & { id?: string; revision?: string };
const PAGE = 30;
const errorText = (e: unknown) => typeof e === 'object' && e && 'message' in e ? String(e.message) : 'No pudimos guardar los datos.';
export function RegistryManager() {
  const { events, classes, startHeads, startVersions, resultHeads, resultVersions } = useEquestrian();
  const { associations, loading: matchingLoading, error: matchingError } = useRiderAssociations('admin-registry');
  const [kind, setKind] = useState<RegistryKind>('rider');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<RegistryRecord[]>([]);
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);
  const directory = useMemo(() => riderDirectory(events, classes, startHeads, startVersions, resultHeads, resultVersions, associations),
    [events, classes, startHeads, startVersions, resultHeads, resultVersions, associations]);
  const candidates = useMemo(() => registryCandidates(directory, kind), [directory, kind]);
  useEffect(() => {
    let current = true;
    setReading(true); setError(''); setRows([]);
    void (async () => {
      const all: RegistryRecord[] = [];
      for (let offset = 0; ; offset += 250) {
        const { data, error } = await supabase.from('equidate_registry')
          .select('id,kind,name,club,category,equidate_key,revision').eq('kind',kind).order('name').order('id').range(offset, offset+249);
        if (!current) return;
        if (error) throw error;
        all.push(...data as RegistryRecord[]);
        if (data.length < 250) break;
      }
      if (current) setRows(all);
    })().catch(e => { if (current) setError(errorText(e)); }).finally(() => { if (current) setReading(false); });
    return () => { current = false; };
  }, [kind, reload]);
  const needle = normalizeRider(query);
  const filtered = rows.filter(v => normalizeRider([v.name,v.club,v.category].filter(Boolean).join(' ')).includes(needle));
  const suggestions = needle && !matchingLoading && !matchingError ? candidates.filter(v => normalizeRider(v.name).includes(needle) &&
    !rows.some(r => r.equidate_key === v.key)).slice(0,10) : [];
  const label = kind === 'rider' ? 'Jinete' : 'Caballo';
  async function save() {
    if (!draft || busy || !draft.name.trim()) return;
    const exact = registryExactNames(rows.filter(r => r.id !== draft.id), draft.name);
    if (exact.length && !window.confirm('Ya hay un registro con este nombre. ¿Confirmás que se trata de otro registro?')) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const changes = { name: draft.name.trim(), club: draft.club?.trim() || null, category: draft.category?.trim() || null,
        equidate_key: draft.equidate_key, updated_at: new Date().toISOString(), revision: crypto.randomUUID() };
      const write = draft.id
        ? supabase.from('equidate_registry').update(changes).eq('id',draft.id).eq('revision',draft.revision!)
        : supabase.from('equidate_registry').insert({ ...changes,kind:draft.kind });
      const { data, error } = await write.select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('El registro cambió. Cerrá el formulario y volvé a abrirlo.');
      setDraft(null); setReload(reload+1);
      setMessage('Guardado en el padrón de EquiDate. No se modificaron órdenes ni resultados.');
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  function switchKind(value: RegistryKind) {
    setKind(value); setPage(0); setMessage(''); setError('');
  }
  return <main className="equidate-container space-y-4 py-5 sm:py-6">
    <button onClick={() => navigate('/admin')} className="inline-flex min-h-11 items-center gap-2 font-semibold text-[#123E59]"><ArrowLeft size={18} />Volver al panel</button>
    <h1 className="font-display text-2xl font-black text-[#123E59]">Padrón de jinetes y caballos</h1>
    <section className="space-y-4 rounded-xl border border-neutral-200 bg-white p-4 sm:p-6">
      <p className="text-sm text-neutral-600">Padrón interno de EquiDate. Estos registros todavía no se verifican automáticamente con la FEA. Los originales y los resultados históricos no cambian.</p>
      <div className="flex flex-wrap gap-2">{([{ key:'rider',title:'Jinetes' },{ key:'horse',title:'Caballos' }] as const).map(x =>
        <button key={x.key} type="button" aria-pressed={kind===x.key} disabled={!!draft || busy} onClick={() => switchKind(x.key)}
          className={kind===x.key ? 'min-h-11 rounded-lg bg-[#123E59] px-4 font-semibold text-white' : borderButton}>{x.title}</button>)}</div>
      <label className="block text-sm font-semibold text-[#123E59]">Buscar en el padrón<input className={input} value={query} onChange={e => {setQuery(e.target.value);setPage(0);}} placeholder="Nombre, club o categoría" /></label>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={borderButton+' inline-flex items-center gap-2'} disabled={!!draft || reading || busy} onClick={() => setDraft({kind,name:'',club:null,category:null,equidate_key:null})}><Plus size={16} />Agregar {label.toLowerCase()}</button>
        {kind==='rider' && <button type="button" className={borderButton} onClick={() => navigate('/admin/jinetes')}>Asociaciones de jinetes</button>}
      </div>
      {draft && <form className="space-y-3 rounded-lg border border-neutral-200 p-3" onSubmit={e=>{e.preventDefault();void save();}}>
        <h2 className="font-semibold text-[#123E59]">{draft.id?'Editar':'Agregar'} {label.toLowerCase()}</h2>
        <div className="grid gap-3 sm:grid-cols-3">{(['name','club','category'] as const).map(field =>
          <label key={field} className="text-sm font-semibold text-[#123E59]">{{ name:'Nombre',club:'Club',category:'Categoría' }[field]}
            <input className={input} autoFocus={field==='name'} required={field==='name'} maxLength={field==='category'?100:300} disabled={busy}
              value={draft[field]??''} onChange={e => setDraft({...draft,[field]:e.target.value})} />
          </label>)}</div>
        <div className="flex flex-wrap gap-2"><button disabled={busy} className="min-h-11 rounded-lg bg-[#123E59] px-4 font-semibold text-white disabled:opacity-50">{busy?'Guardando…':'Guardar'}</button>
          <button type="button" disabled={busy} className={borderButton} onClick={()=>{setDraft(null);setError('');}}>Cancelar</button></div>
      </form>}
      {error && <p role="alert" className="text-sm font-semibold text-[#A61E4D]">{error}</p>}
      {message && <p role="status" className="text-sm font-semibold text-[#123E59]">{message}</p>}
      {reading ? <p>Cargando el padrón…</p> : <div className="overflow-x-auto rounded-lg border border-neutral-200">
        <table className="w-full text-left text-sm"><thead className="bg-[#123E59] text-white"><tr>
          {[label,'Club','Categoría','Origen','Editar'].map(title=><th key={title} scope="col" className="px-3 py-2">{title}</th>)}
        </tr></thead><tbody className="divide-y divide-neutral-200">{filtered.slice(page*PAGE,(page+1)*PAGE).map(row => <tr key={row.id}>
          <td className="px-3 py-2 font-semibold text-[#123E59]">{row.name}</td><td className="px-3 py-2">{row.club}</td><td className="px-3 py-2">{row.category}</td>
          <td className="px-3 py-2">{row.equidate_key?'Vinculado en EquiDate':'Alta local'}</td>
          <td className="px-3 py-2"><button type="button" aria-label={`Editar ${row.name}`} disabled={!!draft || busy} className="inline-flex min-h-11 min-w-11 items-center justify-center text-[#123E59]" onClick={()=>setDraft(row)}><Pencil size={16} /></button></td>
        </tr>)}</tbody></table>
        {!filtered.length && <p className="p-3 text-sm text-neutral-600">No hay registros para mostrar.</p>}
      </div>}
      {filtered.length>PAGE && <div className="flex flex-wrap items-center gap-2 text-sm"><button type="button" className={borderButton} disabled={page===0} onClick={()=>setPage(page-1)}>Anterior</button><span>Página {page+1} de {Math.ceil(filtered.length/PAGE)}</span><button type="button" className={borderButton} disabled={(page+1)*PAGE>=filtered.length} onClick={()=>setPage(page+1)}>Siguiente</button></div>}
      {needle && matchingError && <p role="status" className="text-sm text-neutral-600">No pudimos cargar las coincidencias de los concursos.</p>}
      {!!suggestions.length && <section className="space-y-2 rounded-lg border border-neutral-200 p-3">
        <h2 className="font-semibold text-[#123E59]">Coincidencias en concursos de EquiDate</h2>
        <p className="text-sm text-neutral-600">Son sugerencias, no verificaciones de la FEA. Solo incorporá un registro si confirmás que corresponde.</p>
        <ul className="divide-y divide-neutral-200">{suggestions.map(s => <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={s.key}>
          <span>{s.name}</span><button type="button" className={borderButton} disabled={!!draft || reading || busy} onClick={()=>{
            if (s.ambiguous && !window.confirm('Esta sugerencia es solo por nombre. ¿Confirmás que corresponde al mismo caballo?')) return;
            setDraft({kind,name:s.name,equidate_key:s.key,club:null,category:null});
          }}>Incorporar</button>
        </li>)}</ul>
      </section>}
    </section>
  </main>;
}
