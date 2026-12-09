import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

type Kind = 'rider'|'horse';
type Entry = { ordinal:number; name:string; discipline:string; category:string|null; club:string|null };
type Snapshot = { id:string; captured_at:string };
const pageSize=50;
const btn='min-h-11 rounded-lg border border-neutral-200 px-3 font-semibold text-[#123E59] disabled:opacity-50';
const control='mt-1 block min-h-11 w-full rounded-lg border border-neutral-300 px-3 text-neutral-900';

export function FeaRegistryPanel() {
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [kind,setKind]=useState<Kind>('rider');
  const [discipline,setDiscipline]=useState('');
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(0);
  const [entries,setEntries]=useState<Entry[]>([]);
  const [count,setCount]=useState(0);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  useEffect(()=>{
    const ctrl=new AbortController();
    void (async()=>{
      try {
        const result=await supabase.from('fea_registry_snapshots').select('id,captured_at').eq('active',true).abortSignal(ctrl.signal).maybeSingle();
        if(ctrl.signal.aborted)return;
        if(result.error)throw result.error;
        setSnapshot(result.data);
      } catch {if(!ctrl.signal.aborted)setError(true);}
      finally {if(!ctrl.signal.aborted)setLoading(false);}
    })();
    return()=>ctrl.abort();
  },[]);
  useEffect(()=>{
    if(!snapshot) return;
    const ctrl=new AbortController();
    setLoading(true);setEntries([]);setError(false);
    const timeout=window.setTimeout(()=>void (async()=>{
      try {
        let q=supabase.from('fea_registry_entries').select('ordinal,name,discipline,category,club',{count:'exact'})
          .eq('snapshot_id',snapshot.id).eq('kind',kind).order('name').order('ordinal');
        if(discipline)q=q.eq('discipline',discipline);
        if(search.trim())q=q.ilike('name','%'+search.trim().replace(/[\\%_]/g,'\\$&')+'%');
        const result=await q.range(page*pageSize,(page+1)*pageSize-1).abortSignal(ctrl.signal);
        if(ctrl.signal.aborted)return;
        if(result.error)throw result.error;
        setCount(result.count??0);setEntries(result.data??[]);
      } catch {if(!ctrl.signal.aborted)setError(true);}
      finally {if(!ctrl.signal.aborted)setLoading(false);}
    })(),200);
    return()=>{window.clearTimeout(timeout);ctrl.abort();};
  },[snapshot,kind,discipline,page,search]);
  const date=snapshot ? new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',dateStyle:'medium'}).format(new Date(snapshot.captured_at)) : '';
  return <section className="space-y-4 rounded-xl border border-neutral-200 bg-white p-4 sm:p-6" aria-label="Referencia del padrón de la FEA">
    <h2 className="text-lg font-bold text-[#123E59]">Referencia FEA</h2>
    {snapshot && <p className="text-sm text-neutral-600">Foto del {date} · Salto, Adiestramiento y Pony. No se actualiza automáticamente ni cambia fichas o resultados de EquiDate.</p>}
    {error && <p role="alert" className="text-sm text-[#A61E4D]">No se pudo consultar la referencia FEA.</p>}
    {!snapshot && !loading && !error && <p className="text-sm text-neutral-600">Todavía no hay una foto completa cargada.</p>}
    {snapshot && <>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-semibold text-[#123E59]">Listado<select className={control} value={kind} onChange={e=>{setKind(e.target.value as Kind);setPage(0);}}><option value="rider">Jinetes</option><option value="horse">Caballos</option></select></label>
        <label className="text-sm font-semibold text-[#123E59]">Disciplina<select className={control} value={discipline} onChange={e=>{setDiscipline(e.target.value);setPage(0);}}><option value="">Todas</option>{['Salto','Adiestramiento','Pony'].map(value=><option key={value}>{value}</option>)}</select></label>
        <label className="text-sm font-semibold text-[#123E59]">Nombre<input className={control} maxLength={160} value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}} /></label>
      </div>
      {!loading && !error && <>
        <p role="status" className="text-sm text-neutral-600">{count} {count===1?'registro':'registros'}</p>
        <div className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#123E59] text-white"><tr>{['Nombre','Disciplina','Club','Categoría'].map(title=><th key={title} scope="col" className="px-3 py-2">{title}</th>)}</tr></thead>
            <tbody className="divide-y divide-neutral-200">{entries.map(row=><tr key={row.ordinal}>
              <td className="px-3 py-2 font-semibold text-[#123E59]">{row.name}</td><td className="px-3 py-2">{row.discipline}</td>
              <td className="px-3 py-2">{row.club}</td><td className="px-3 py-2">{row.category}</td>
            </tr>)}</tbody>
          </table>
          {!entries.length && <p className="p-3 text-sm text-neutral-600">No hay coincidencias.</p>}
        </div>
        {count>pageSize && <div className="flex items-center gap-3 text-sm"><button type="button" className={btn} disabled={page===0} onClick={()=>setPage(page-1)}>Anterior</button>
          <span>Página {page+1} de {Math.ceil(count/pageSize)}</span><button type="button" className={btn} disabled={(page+1)*pageSize>=count} onClick={()=>setPage(page+1)}>Siguiente</button></div>}
      </>}
    </>}
    {loading && <p role="status" className="text-sm text-neutral-600">Cargando referencia…</p>}
  </section>;
}
