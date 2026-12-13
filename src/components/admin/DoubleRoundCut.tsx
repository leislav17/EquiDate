import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { LiveScore, StandingsEntry } from '../../utils/liveStandings';
import { competitionCategoryLabel } from '../../utils/competitionCategories';

type Candidate = StandingsEntry & { first: LiveScore };
const button = 'inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-bold disabled:opacity-50';

export function DoubleRoundCut({ rows, savedCount, busy, locked, pendingCount, onConfirm }: {
  rows: Candidate[]; savedCount: number; busy: boolean; locked: boolean; pendingCount: number;
  onConfirm: (keys: string[]) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<{ key: string; order: string } | null>(null);
  const order = rows.map(row=>row.key).join('|');
  const index = draft?.order===order ? rows.findIndex(row=>row.key===draft.key) : -1;
  const selected = index < 0 ? [] : rows.slice(index);
  const splitsTie = index > 0 && rows[index-1].first.faults===rows[index].first.faults
    && rows[index-1].first.seconds===rows[index].first.seconds;
  const fmt = new Intl.NumberFormat('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2});
  return <details className="group mt-4 rounded-xl border border-neutral-200 bg-white">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 font-bold text-[#123E59] [&::-webkit-details-marker]:hidden">
      <ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180"/>
      Armar segundo recorrido
      {savedCount > 0 && <span className="ml-auto text-xs font-semibold text-[#A61E4D]">{savedCount} confirmados</span>}
    </summary>
    <div className="border-t border-neutral-200 p-3 sm:p-4">
      {locked ? <p className="text-sm text-neutral-600">El corte ya no se puede cambiar porque hay resultados del segundo recorrido o la prueba está terminada.</p>
      : rows.length ? <>
        <p className="text-sm text-neutral-600">Del peor al mejor resultado del primer recorrido. Elegí el primer binomio que pasa; pasan también todos los que siguen.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#123E59] text-white"><tr><th scope="col" className="p-2">Binomio</th><th scope="col" className="p-2 text-right">Faltas</th><th scope="col" className="p-2 text-right">Tiempo</th><th scope="col"><span className="sr-only">Corte</span></th></tr></thead>
            <tbody>{rows.map((row,i)=><tr key={row.key} className={`border-t ${i===index ? 'border-t-2 border-[#A61E4D]' : 'border-neutral-200'} ${(index < 0 ? row.qualified : i>=index) ? 'bg-rose-50' : ''}`}>
              <td className="p-2 uppercase break-words text-[#123E59]"><strong className="block">{row.rider}</strong><span className="block font-bold italic text-neutral-600">{row.horse}</span>
                {row.category && <span className="text-xs text-neutral-600">{competitionCategoryLabel(row.category)}</span>}</td>
              <td className="p-2 text-right tabular-nums">{row.first.faults}</td>
              <td className="p-2 text-right tabular-nums">{row.first.seconds == null ? '' : fmt.format(row.first.seconds)}</td>
              <td className="p-2 text-right"><button type="button" disabled={busy} aria-pressed={i===index}
                aria-label={`Clasifican desde acá: ${row.rider} con ${row.horse}`} className={button+(i===index ? ' bg-[#A61E4D] text-white' : ' border border-[#123E59] text-[#123E59]')}
                onClick={()=>setDraft({key:row.key,order})}>Clasifican desde acá</button></td>
            </tr>)}</tbody>
          </table>
        </div>
        {selected.length > 0 && <div className="mt-3 space-y-2">
          <p role="status" className="font-bold text-[#123E59]">Clasifican {selected.length} {selected.length===1?'binomio':'binomios'}</p>
          {splitsTie && <p role="alert" className="text-sm font-semibold text-[#A61E4D]">El corte separa a binomios con las mismas faltas y el mismo tiempo. Revisalo antes de confirmar.</p>}
          {pendingCount > 0 && <p className="text-sm text-neutral-600">Quedan {pendingCount} sin resultado completo del primer recorrido. No se agregarán solos al corte.</p>}
          <button type="button" className={button+' bg-[#123E59] text-white'} disabled={busy}
            onClick={()=>void onConfirm(selected.map(row=>row.key)).then(ok=>{if(ok)setDraft(null);})}>Confirmar clasificados</button>
        </div>}
      </> : <p className="text-sm text-neutral-600">Todavía no hay resultados completos del primer recorrido.</p>}
    </div>
  </details>;
}
