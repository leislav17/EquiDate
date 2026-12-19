import { ClubCategoryLine } from '../CompetitionLabels';
import { useId, useRef, useState } from 'react';
import { ArrowDown, ChevronDown } from 'lucide-react';
import { DoubleRoundImport } from './DoubleRoundImport';
import type { FirstRoundImportRow } from '../../utils/doubleRoundImport';
import type { LiveScore, StandingsEntry } from '../../utils/liveStandings';

type Candidate = StandingsEntry & { first: LiveScore };
const button = 'inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-bold disabled:opacity-50';

export function DoubleRoundCut({ rows, savedCount, busy, locked, pendingCount, savedOrder, firstRoundOrder, importScope, importRows, faultsOnly=false, onConfirm }: {
  rows: Candidate[]; savedCount: number; busy: boolean; locked: boolean; pendingCount: number; savedOrder: string[]; firstRoundOrder: readonly string[];
  importScope: string; importRows: readonly FirstRoundImportRow[];
  faultsOnly?: boolean;
  onConfirm: (keys: string[]) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<{ key: string; order: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [positions, setPositions] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState(false);
  const candidateByKey = new Map(rows.map(row => [row.key, row]));
  const modalRows = firstRoundOrder.flatMap(key => {
    const row = candidateByKey.get(key);
    return row ? [row] : [];
  });
  const assignments = modalRows.flatMap(row => {
    const value = positions[row.key]?.trim();
    return value ? [{ key: row.key, position: Number(value), valid: /^[0-9]+$/.test(value) }] : [];
  });
  const counts = new Map<number, number>();
  for (const { position } of assignments) counts.set(position, (counts.get(position) ?? 0) + 1);
  const invalid = ({ position, valid }: (typeof assignments)[number]) =>
    !valid || !Number.isSafeInteger(position) || position < 1 || counts.get(position)! > 1;
  const invalidKeys = new Set(assignments.filter(invalid).map(row => row.key));
  const openCustomOrder = () => {
    setPositions(Object.fromEntries(savedOrder.map((key, i) => [key, String(i + 1)])));
    setSaveError(false);
    dialog.current?.showModal();
  };
  const saveCustomOrder = async () => {
    if (!assignments.length || invalidKeys.size || locked || busy) return;
    setSaveError(false);
    const keys = [...assignments].sort((a,b)=>a.position-b.position).map(row=>row.key);
    if (await onConfirm(keys)) {
      setDraft(null);
      dialog.current?.close();
    } else setSaveError(true);
  };
  const order = rows.map(row=>row.key).join('|');
  const index = draft?.order===order ? rows.findIndex(row=>row.key===draft.key) : -1;
  const selected = index < 0 ? [] : rows.slice(index);
  const splitsTie = index > 0 && rows[index-1].first.faults===rows[index].first.faults
    && (faultsOnly || rows[index-1].first.seconds===rows[index].first.seconds);
  const fmt = new Intl.NumberFormat('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2});
  return <details className="group mt-4 rounded-xl border border-neutral-200 bg-white">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 font-bold text-[#123E59] [&::-webkit-details-marker]:hidden">
      <ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180"/>
      Armar segundo recorrido
      {savedCount > 0 && <span className="ml-auto text-xs font-semibold text-[#A61E4D]">{savedCount} confirmados</span>}
    </summary>
    <div className="border-t border-neutral-200 p-3 sm:p-4">
      <DoubleRoundImport scope={importScope} rows={importRows} eligible={new Set(rows.map(row=>row.key))} savedCount={savedCount} busy={busy} locked={locked} onConfirm={onConfirm}/>
      {locked ? <p className="mt-3 text-sm text-neutral-600">El corte ya no se puede cambiar porque hay resultados del segundo recorrido o la prueba está terminada.</p>
      : rows.length ? <>
        <p className="mt-3 text-sm text-neutral-600">{faultsOnly ? 'Entran de más a menos faltas. Si empatan en faltas, conservan su orden de ingreso del primer recorrido.' : 'Del peor al mejor resultado del primer recorrido. Elegí el primer binomio que pasa; pasan también todos los que siguen.'}</p>
        <button type="button" className={button+' mt-3 bg-[#A61E4D] text-white hover:bg-[#8B1940]'} disabled={busy} onClick={openCustomOrder}>
          Orden personalizado
        </button>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#123E59] text-white"><tr><th scope="col" className="p-2">Binomio</th><th scope="col" className="p-2 text-right">Faltas</th><th scope="col" className="p-2 text-right">Tiempo</th><th scope="col"><span className="sr-only">Corte</span></th></tr></thead>
            <tbody>{rows.map((row,i)=><tr key={row.key} className={`border-t ${i===index ? 'border-t-2 border-[#A61E4D]' : 'border-neutral-200'} ${(index < 0 ? row.qualified : i>=index) ? 'bg-rose-50' : ''}`}>
              <td className="p-2 uppercase break-words text-[#123E59]"><strong className="block">{row.rider}</strong><span className="block font-bold italic text-neutral-600">{row.horse}</span>
                {row.category && <span className="text-xs text-neutral-600"><ClubCategoryLine category={row.category} fullCategory/></span>}</td>
              <td className="p-2 text-right tabular-nums">{row.first.faults}</td>
              <td className="p-2 text-right tabular-nums">{row.first.seconds == null ? '' : fmt.format(row.first.seconds)}</td>
              <td className="p-2 text-right"><button type="button" disabled={busy} aria-pressed={i===index}
                aria-label={`Pasan al segundo recorrido desde acá: ${row.rider} con ${row.horse}`} className={button+(i===index ? ' bg-[#A61E4D] text-white' : ' border border-[#123E59] text-[#123E59]')}
                onClick={()=>setDraft({key:row.key,order})}><ArrowDown size={15} className="mr-1 shrink-0" aria-hidden="true"/>Pasan al segundo recorrido desde acá</button></td>
            </tr>)}</tbody>
          </table>
        </div>
        {selected.length > 0 && <div className="mt-3 space-y-2">
          <p role="status" className="font-bold text-[#123E59]">Clasifican {selected.length} {selected.length===1?'binomio':'binomios'}</p>
          {splitsTie && <p role="alert" className="text-sm font-semibold text-[#A61E4D]">El corte separa a binomios con las mismas faltas{!faultsOnly && ' y el mismo tiempo'}. Revisalo antes de confirmar.</p>}
          {pendingCount > 0 && <p className="text-sm text-neutral-600">Quedan {pendingCount} sin resultado completo del primer recorrido. No se agregarán solos al corte.</p>}
          <button type="button" className={button+' bg-[#123E59] text-white'} disabled={busy}
            onClick={()=>void onConfirm(selected.map(row=>row.key)).then(ok=>{if(ok)setDraft(null);})}>Confirmar clasificados</button>
        </div>}
      </> : <p className="mt-3 text-sm text-neutral-600">Todavía no hay resultados completos del primer recorrido.</p>}
    </div>
    <dialog ref={dialog} aria-labelledby={headingId} onCancel={e=>{if(busy)e.preventDefault();}}
      className="fixed inset-0 m-auto w-[calc(100%-1.5rem)] max-w-2xl max-h-[90dvh] overflow-hidden rounded-xl bg-white text-[#123E59] shadow-xl backdrop:bg-black/50">
      <form onSubmit={e=>{e.preventDefault();void saveCustomOrder();}} className="flex max-h-[90dvh] flex-col">
        <header className="p-4">
          <h2 id={headingId} className="text-lg font-bold">Orden personalizado del segundo recorrido</h2>
          <p className="mt-1 text-sm text-neutral-600">Poné 1 al primer binomio que entra, 2 al siguiente, y así. Dejá en blanco a los que no pasan.</p>
        </header>
        <div className="min-h-0 overflow-auto px-4">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-[#123E59] text-white"><tr>
              <th scope="col" className="p-2">Binomio</th><th scope="col" className="p-2 text-right">Faltas</th>
              <th scope="col" className="p-2 text-right">Tiempo</th><th scope="col" className="p-2">Orden</th>
            </tr></thead>
            <tbody>{modalRows.map(row=><tr key={row.key} className="border-b border-neutral-200">
              <td className="break-words p-2 uppercase"><strong className="block">{row.rider}</strong>
                <span className="block font-bold italic text-neutral-600">{row.horse}</span></td>
              <td className="p-2 text-right tabular-nums">{row.first.faults}</td>
              <td className="p-2 text-right tabular-nums">{row.first.seconds==null?'':fmt.format(row.first.seconds)}</td>
              <td className="p-2"><input inputMode="numeric" aria-label={`Orden de ${row.rider} con ${row.horse}`}
                aria-invalid={invalidKeys.has(row.key)} disabled={busy || locked}
                className="h-10 w-14 rounded-md border border-neutral-300 px-2 aria-invalid:border-[#A61E4D] aria-invalid:bg-rose-50 sm:w-20"
                value={positions[row.key]??''} onChange={e=>{setPositions({...positions,[row.key]:e.target.value});setSaveError(false);}}/></td>
            </tr>)}</tbody>
          </table>
        </div>
        <footer className="border-t border-neutral-200 p-4">
          {invalidKeys.size>0 && <p role="alert" className="mb-2 text-sm font-semibold text-[#A61E4D]">Usá números enteros, mayores que cero y sin repetir.</p>}
          {saveError && <p role="alert" className="mb-2 text-sm font-semibold text-[#A61E4D]">No se guardó el orden. Revisá si cambió la selección o si ya se cargó el segundo recorrido.</p>}
          {locked && <p role="status" className="mb-2 text-sm text-neutral-600">Ya no se puede cambiar el orden.</p>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p role="status" className="mr-auto text-sm font-semibold">{assignments.length} {assignments.length===1?'binomio':'binomios'}</p>
            <button type="button" className={button+' border border-neutral-300'} disabled={busy} onClick={()=>dialog.current?.close()}>Cancelar</button>
            <button type="submit" className={button+' bg-[#123E59] text-white'} disabled={busy||locked||!assignments.length||invalidKeys.size>0}>{busy?'Guardando…':'Guardar'}</button>
          </div>
        </footer>
      </form>
    </dialog>
  </details>;
}
