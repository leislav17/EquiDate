import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Pencil, Plus } from 'lucide-react';
import { filterUnifiedRegistry, unifiedRegistry, type FeaEntry } from '../../utils/feaVerification';
import { useEquestrian } from '../../context/EquestrianContext';
import { useRiderAssociations } from '../../hooks/useRiderAssociations';
import { supabase } from '../../lib/supabase';
import { navigate } from '../../utils/navigation';
import { riderDirectory } from '../../utils/riders';
import { filterRegistryList, registryCandidates, registryExactNames, type RegistryKind, type RegistryRecord } from '../../utils/registry';

const borderButton = 'min-h-11 rounded-lg border border-neutral-200 px-3 font-semibold text-[#123E59] disabled:opacity-50';
const input = 'mt-1 block min-h-11 w-full rounded-lg border border-neutral-300 px-3 text-neutral-900';
type Draft = Pick<RegistryRecord, 'kind' | 'name' | 'club' | 'category' | 'equidate_key'> & { id?: string; revision?: string };
const PAGE = 30;
const errorText = (e: unknown) => typeof e === 'object' && e && 'message' in e ? String(e.message) : 'No pudimos guardar los datos.';
export function RegistryManager() {
  const { events, classes, startHeads, startVersions, resultHeads, resultVersions } = useEquestrian();
  const { associations, loading: matchingLoading, error: matchingError } = useRiderAssociations('admin-registry');
  const [unverifiedOnly, setUnverifiedOnly] = useState(false);
  const [fea, setFea] = useState<{kind:RegistryKind; entries:FeaEntry[]; status:'loading'|'missing'|'ready'|'error'}>({kind:'rider',entries:[],status:'loading'});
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
  const candidates = useMemo(() => registryCandidates(directory, kind, new Map(classes.map(c=>[c.id,c.date]))), [directory, kind, classes]);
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
  useEffect(() => {
    const ctrl = new AbortController();
    setFea({kind,entries:[],status:'loading'});
    void (async () => {
      const active = await supabase.from('fea_registry_snapshots').select('id').eq('active',true).abortSignal(ctrl.signal).maybeSingle();
      if (ctrl.signal.aborted) return;
      if (active.error) throw active.error;
      if (!active.data) {setFea({kind,entries:[],status:'missing'});return;}
      const entries:FeaEntry[] = [];
      for (let offset=0; ; offset+=500) {
        const result = await supabase.from('fea_registry_entries').select('ordinal,name,discipline,club,category')
          .eq('snapshot_id',active.data.id).eq('kind',kind).order('ordinal').range(offset,offset+499).abortSignal(ctrl.signal);
        if (ctrl.signal.aborted) return;
        if (result.error) throw result.error;
        entries.push(...result.data);
        if (result.data.length<500) break;
      }
      setFea({kind,entries,status:'ready'});
    })().catch(()=>{if (!ctrl.signal.aborted)setFea({kind,entries:[],status:'error'});});
    return () => ctrl.abort();
  }, [kind]);
  const feaStatus = fea.kind===kind ? fea.status : 'loading';
  const unified = useMemo(() => unifiedRegistry(
    filterRegistryList(rows, matchingLoading || matchingError ? [] : candidates, ''),
    fea.kind===kind ? fea.entries : [], kind,
  ), [rows, matchingLoading, matchingError, candidates, fea, kind]);
  const filtered = useMemo(() => filterUnifiedRegistry(unified, query, unverifiedOnly), [unified, query, unverifiedOnly]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE));
  const visiblePage = Math.min(page, pageCount - 1);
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
    if (value === kind) return;
    setKind(value); setRows([]); setReading(true); setPage(0); setMessage(''); setError('');
  }
  return <main className="equidate-container space-y-4 py-5 sm:py-6">
    <button onClick={() => navigate('/admin')} className="inline-flex min-h-11 items-center gap-2 font-semibold text-[#123E59]"><ArrowLeft size={18} />Volver al panel</button>
    <h1 className="font-display text-2xl font-black text-[#123E59]">Padrón de jinetes y caballos</h1>
    <section className="space-y-4 rounded-xl border border-neutral-200 bg-white p-4 sm:p-6">
      <p className="text-sm text-neutral-600">La columna FEA marca los registros que vienen de la Federación o coinciden con sus datos. Los registros de EquiDate se pueden editar sin modificar órdenes ni resultados.</p>
      {feaStatus==='loading' && <p role="status" className="text-sm text-neutral-600">Consultando el padrón FEA cargado en EquiDate…</p>}
      {feaStatus==='missing' && <p role="status" className="text-sm text-neutral-600">Todavía no se importó el padrón FEA. Las filas sin tilde aún no se pudieron verificar.</p>}
      {feaStatus==='error' && <p role="status" className="text-sm text-neutral-600">No se pudo consultar el padrón FEA. Las filas sin tilde aún no se pudieron verificar.</p>}
      <div className="flex flex-wrap gap-2">{([{ key:'rider',title:'Jinetes' },{ key:'horse',title:'Caballos' }] as const).map(x =>
        <button key={x.key} type="button" aria-pressed={kind===x.key} disabled={!!draft || busy} onClick={() => switchKind(x.key)}
          className={kind===x.key ? 'min-h-11 rounded-lg bg-[#123E59] px-4 font-semibold text-white' : borderButton}>{x.title}</button>)}</div>
      <label className="block text-sm font-semibold text-[#123E59]">Buscar en el padrón<input className={input} value={query} onChange={e => {setQuery(e.target.value);setPage(0);}} placeholder="Nombre, club o categoría" /></label>
      <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#123E59]">
        <input type="checkbox" className="accent-[#123E59]" checked={unverifiedOnly} onChange={e=>{setUnverifiedOnly(e.target.checked);setPage(0);}} /> Solo sin tilde FEA
      </label>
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
      {reading ? <p>Cargando el padrón…</p> : <div className="space-y-2">
        <p role="status" className="text-sm text-neutral-600">{filtered.length} {filtered.length === 1 ? 'registro' : 'registros'}</p>
        <div className="overflow-x-auto rounded-lg border border-neutral-200">
        <table className="w-full text-left text-sm"><thead className="bg-[#123E59] text-white"><tr>
          {[label,'Club','Categoría','Origen','Acción','FEA'].map(title=><th key={title} scope="col" className="px-3 py-2">{title}</th>)}
        </tr></thead><tbody className="divide-y divide-neutral-200">{filtered.slice(visiblePage*PAGE,(visiblePage+1)*PAGE).map(row => <tr key={row.type==='saved'?'saved:'+row.record.id:row.type==='contest'?'contest:'+row.candidate.key:'fea:'+row.ordinal}>
          <td className="px-3 py-2 font-semibold text-[#123E59]">{row.name}</td>
          <td className="px-3 py-2">{row.club}{row.type!=='fea' && row.resultClub && <span className="block text-xs text-neutral-500" title={row.resultClub.date}>{kind==='horse'?'Del binomio en resultados':'De resultados'}</span>}</td>
          <td className="px-3 py-2">{row.category}{row.type!=='fea' && row.resultCategory && <span className="block text-xs text-neutral-500" title={row.resultCategory.date}>{kind==='horse'?'Del binomio en resultados':'De resultados'}</span>}</td>
          <td className="px-3 py-2">{row.type==='saved'?(row.record.equidate_key?'Vinculado en EquiDate':'Alta local'):row.type==='contest'?'Concursos de EquiDate':'FEA'}
            {row.discipline && <span className="block text-xs text-neutral-500">{row.discipline}</span>}</td>
          <td className="px-3 py-2">{row.type==='saved' ? <button type="button" aria-label={`Editar ${row.name}`} disabled={!!draft || busy} className="inline-flex min-h-11 min-w-11 items-center justify-center text-[#123E59]" onClick={()=>setDraft(row.record)}><Pencil size={16} /></button>
            : <button type="button" aria-label={`Incorporar ${row.name} al padrón`} className={borderButton} disabled={!!draft || busy} onClick={()=>{
              if (row.type==='contest' && row.candidate.ambiguous && !window.confirm('Esta sugerencia es solo por nombre. ¿Confirmás que corresponde al mismo caballo?')) return;
              setDraft({kind,name:row.name,equidate_key:row.type==='contest'?row.candidate.key:null,club:row.type==='fea'?row.club:null,category:row.type==='fea'?row.category:null});
            }}>Incorporar</button>}</td>
          <td className="px-3 py-2">{row.feaVerified && <span role="img" aria-label={row.type==='fea'?'Importado de la FEA':'Coincide con la FEA'} title={row.type==='fea'?'Importado de la FEA':'Coincide con la FEA'} className="inline-flex text-[#123E59]"><Check size={18} aria-hidden="true" /></span>}</td>
        </tr>)}</tbody></table>
        {!filtered.length && <p className="p-3 text-sm text-neutral-600">{matchingLoading ? 'Cargando registros de concursos…' : query.trim() || unverifiedOnly ? 'No hay coincidencias.' : 'No hay registros para mostrar.'}</p>}
        </div>
      </div>}
      {pageCount>1 && <div className="flex flex-wrap items-center gap-2 text-sm"><button type="button" className={borderButton} disabled={visiblePage===0} onClick={()=>setPage(visiblePage-1)}>Anterior</button><span>Página {visiblePage+1} de {pageCount}</span><button type="button" className={borderButton} disabled={visiblePage+1>=pageCount} onClick={()=>setPage(visiblePage+1)}>Siguiente</button></div>}
      {matchingError && <p role="status" className="text-sm text-neutral-600">No se pudieron cargar los registros de los concursos. Se muestran las fichas guardadas.</p>}
    </section>
  </main>;
}
