import { LiveMetricHeading } from '../LiveMetricHeading';
import { useRef, useState, type ReactNode } from 'react';
import { ChevronDown, GripVertical } from 'lucide-react';
import { LiveOutcomeControl, phaseWrite, type PhaseWrite, type OutcomeChoice } from './LiveOutcomeControl';
import { liveStatusLabels, type LiveOutcome, type LiveScore } from '../../utils/liveStandings';
import { moveLivePosition } from '../../utils/liveOrder';
import { liveSecondStageRows, type JumpOffEntry } from '../../utils/liveJumpOffEntry';

type PanelProps = {
  rows: JumpOffEntry[];
  doubleRound?: boolean;
  firstScores?: ReadonlyMap<string, LiveScore>;
  rosterSuggestion?: (key: string) => ReactNode;
  podiumControl?: (row: JumpOffEntry) => ReactNode;
  onReorder?: (entries: string[]) => Promise<boolean>;
  busy: boolean;
  currentKey: string | null;
  onTracking: (key: string, checked: boolean) => void;
  blocked: (key: string) => boolean;
  outcome: (key: string) => LiveOutcome | undefined;
  save: (key: string, phase: PhaseWrite) => Promise<boolean>;
};

export function LiveJumpOffPanel({ rows, doubleRound = false, firstScores, podiumControl, rosterSuggestion, onReorder, busy, currentKey, onTracking, blocked, outcome, save }: PanelProps) {
  const [query, setQuery]=useState('');
  const filtered=query.trim()!=='';
  const region=useRef<HTMLDivElement>(null);
  const drag=useRef<{ key:string; last:string; x:number; y:number; moved:boolean }|null>(null);
  const [preview, setPreview]=useState<string[]|null>(null);
  const previewRef=useRef<string[]|null>(null);
  const [dragged, setDragged]=useState<string|null>(null);
  const keys=rows.map(row=>row.key);
  const byKey=new Map(rows.map(row=>[row.key,row]));
  const arranged = preview ? preview.flatMap(key=>byKey.get(key) ?? []) : rows;
  const displayRows=liveSecondStageRows(arranged,query,doubleRound);
  const noMatches=filtered && !displayRows.some(item=>item.matches);
  const clearDrag=()=>{ drag.current=null; previewRef.current=null; setDragged(null); setPreview(null); };
  return <details className="group mt-4 rounded-xl border border-neutral-200 bg-white">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 font-bold text-[#123E59] focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
      <ChevronDown aria-hidden="true" size={18} className="shrink-0 transition-transform group-open:rotate-180" />
      {doubleRound ? 'Binomios del segundo recorrido' : 'Binomios del desempate'} ({rows.length})
    </summary>
    {rows.length ? <>
      <label className="block border-t border-neutral-200 px-4 py-3 text-sm font-semibold text-[#123E59]">
        {doubleRound ? 'Buscar en segundo recorrido' : 'Buscar en desempate'}
        <input type="search" value={query} disabled={dragged!==null}
          onChange={event=>setQuery(event.target.value)}
          placeholder="Jinete, caballo o número de ingreso"
          className="mt-1 block h-10 w-full rounded-lg border border-neutral-300 bg-white px-2 text-sm font-normal" />
      </label>
      {noMatches && <p role="status" className="px-4 pb-3 text-sm text-neutral-600">No se encontraron binomios.</p>}
      <div ref={region} className="overflow-x-auto"
      onPointerMove={event=>{
        const active=drag.current;
        if(!active||!onReorder||filtered)return;
        if(!active.moved&&Math.hypot(event.clientX-active.x,event.clientY-active.y)<5)return;
        active.moved=true;
        setDragged(active.key);
        const target=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-jump-off-key]');
        const key=target?.getAttribute('data-jump-off-key');
        if(!key || !byKey.has(key) || key===active.key || key===active.last)return;
        active.last=key;
        const next=moveLivePosition(previewRef.current??keys,active.key,key);
        previewRef.current=next;setPreview(next);
      }}
      onPointerUp={event=>{
        const target=event.currentTarget;
        if(target.hasPointerCapture(event.pointerId))target.releasePointerCapture(event.pointerId);
        const next=previewRef.current;
        const moved=drag.current?.moved;
        drag.current=null;
        if(moved&&next&&onReorder&&next.some((key,i)=>key!==keys[i])) void onReorder(next).finally(clearDrag);
        else clearDrag();
      }}
      onPointerCancel={clearDrag}>
      <table className="block w-full text-left text-sm md:table">
        <thead className="hidden bg-[#123E59] text-white md:table-header-group">
          <tr><th scope="col" className="p-3">Binomio</th><th scope="col" className="p-3"><LiveMetricHeading metric="faults" /></th>
            <th scope="col" className="p-3"><LiveMetricHeading metric="time" /></th><th scope="col" className="p-3">Acción</th></tr>
        </thead>
        <tbody className="block divide-y divide-neutral-200 md:table-row-group">
          {displayRows.map(({row,roundNumber,matches},index) => <JumpOffRow key={row.key} row={row} podium={podiumControl?.(row)} suggestion={rosterSuggestion?.(row.key)} firstScore={firstScores?.get(row.key)} roundNumber={roundNumber} hidden={!matches} doubleRound={doubleRound} busy={busy||dragged!==null}
            dragged={dragged===row.key}
            handle={onReorder && <button type="button" disabled={busy||filtered} aria-label={`Mover a ${row.rider} en el segundo recorrido`}
              title={filtered?'Limpiá la búsqueda para reordenar':'Arrastrá para mover, o usá las flechas arriba y abajo'}
              className="min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center text-[#123E59] cursor-grab touch-none select-none disabled:opacity-50"
              onPointerDown={event=>{region.current?.setPointerCapture(event.pointerId);drag.current={key:row.key,last:row.key,x:event.clientX,y:event.clientY,moved:false};}}
              onKeyDown={event=>{
                if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
                event.preventDefault();
                const target=keys[index+(event.key==='ArrowUp'?-1:1)];
                if(target)void onReorder(moveLivePosition(keys,row.key,target));
              }}><GripVertical size={18} aria-hidden="true"/></button>} current={currentKey===row.key} onTracking={checked=>onTracking(row.key,checked)} blocked={blocked(row.key)} outcome={outcome(row.key)} save={save} />)}
        </tbody>
      </table>
      </div></> : <p className="border-t border-neutral-200 px-4 py-3 text-sm text-neutral-600">{doubleRound ? 'Confirmá el corte en «Armar segundo recorrido» para cargar los resultados.' : 'Marcá «Pasa al desempate» en el orden de ingreso para agregar un binomio.'}</p>}
  </details>;
}

const formatSeconds = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function JumpOffRow({ row, doubleRound, busy, current, onTracking, blocked, outcome, save, handle, dragged, roundNumber, hidden, firstScore, podium, suggestion }: {
  row: JumpOffEntry; doubleRound: boolean; busy: boolean; current: boolean; onTracking: (checked: boolean) => void; blocked: boolean; outcome?: LiveOutcome; save: PanelProps['save']; handle?: ReactNode; dragged?: boolean; roundNumber?: number; hidden: boolean; firstScore?: LiveScore; podium?: ReactNode; suggestion?: ReactNode;
}) {
  const phaseLabel = doubleRound ? 'del segundo recorrido' : 'del desempate';
  const [draft, setDraft] = useState<{ faults: string; seconds: string } | null>(null);
  const [invalid, setInvalid] = useState('');
  const [choiceDraft, setChoice] = useState<OutcomeChoice | null>(null);
  const choice = choiceDraft ?? outcome?.status ?? '';
  const [saving, setSaving] = useState(false);
  const values = draft ?? { faults: outcome ? outcome.known_faults?.toString() ?? '' : row.mark?.phase2_faults?.toString() ?? '0', seconds: outcome ? '' : row.mark?.phase2_seconds?.toString() ?? '' };
  const disabled = busy || saving || !row.completedFirst || row.absent || blocked;
  const input = 'w-full h-10 px-2 border border-neutral-300 rounded-lg text-sm bg-white disabled:bg-neutral-100';
  const update = (field: 'faults' | 'seconds', value: string) => {
    setDraft({ ...values, [field]: value });
    setInvalid('');
  };
  const submit = async () => {
    if (disabled) return;
    setInvalid('');
    setSaving(true);
    try {
      const phase = phaseWrite(choice,values.faults,values.seconds,{partialFaults:true,optionalPhase:!!outcome,hasStoredStatus:!!outcome,
        hasStoredMark:row.mark?.phase2_faults!=null || row.mark?.phase2_seconds!=null});
      if (phase && await save(row.key,phase)) {setDraft(null);setChoice(null);}
    } catch(error) {
      setInvalid(error instanceof Error ? error.message : 'Revisá las faltas y el tiempo.');
    } finally {setSaving(false);}
  };
  return <tr data-jump-off-key={row.key} hidden={hidden} className={`${hidden ? "hidden" : "grid md:table-row"} grid-cols-2 gap-2 p-3 md:p-0 ${current ? 'bg-rose-50' : ''} ${dragged ? 'opacity-60 outline-2 outline-[#A61E4D]' : ''}`}>
    <td className="col-span-2 min-w-0 md:p-3">
      <div className="flex items-start gap-1">{handle}<div className="min-w-0">
      <span className="uppercase block font-bold break-words text-[#123E59]">{roundNumber !== undefined
        ? <><span className="mr-1 rounded bg-[#123E59] px-1.5 py-0.5 text-xs text-white">R2 #{roundNumber}</span>{row.rider}</>
        : <>{row.label ? `(${row.label}) ` : ''}{row.rider}</>}</span>
      <span className="uppercase block break-words font-bold italic text-neutral-600">{row.horse}</span>
      {suggestion}
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-neutral-700">
        <span className="whitespace-nowrap font-semibold text-[#123E59]">{doubleRound ? (row.label ? 'R1 #'+row.label : 'R1') : 'Recorrido inicial'}</span>
        {row.absent ? <span>No se presentó</span> : firstScore?.status
          ? <span>{liveStatusLabels[firstScore.status]}{firstScore.faults != null ? ` · Faltas: ${firstScore.faults}` : ''}</span>
          : firstScore?.faults != null || firstScore?.seconds != null
            ? <><span className="whitespace-nowrap">Faltas: {firstScore.faults ?? '—'}</span><span className="whitespace-nowrap">Tiempo: {firstScore.seconds == null ? '—' : `${formatSeconds.format(firstScore.seconds)} s`}</span></>
            : <span>Sin resultado</span>}
      </p>
      <label className="inline-flex min-h-9 items-center gap-2 text-xs font-bold text-[#123E59] has-[:disabled]:opacity-50">
        <input type="checkbox" checked={current} disabled={busy || saving || (!current && (!row.completedFirst || row.absent || blocked))}
          onChange={e=>onTracking(e.target.checked)} aria-label={`En pista en el ${doubleRound ? 'segundo recorrido' : 'desempate'}: ${row.rider}`} className="size-4 accent-[#A61E4D]"/>
        En pista
      </label>
      {!row.completedFirst && <span className="block text-xs text-neutral-600">Guardá primero el recorrido inicial.</span>}
      {row.absent && <span className="block text-xs text-neutral-600">No se presentó.</span>}
      {blocked && <span className="block text-xs text-neutral-600">El recorrido inicial tiene un estado especial.</span>}
      {!blocked&&podium}
      </div></div>
    </td>
    <td className="min-w-0 md:w-28 md:align-top md:p-3">
      <label className="block"><span className="block font-bold md:sr-only">Faltas</span>
        <input aria-label={`Faltas ${phaseLabel} de ${row.rider}`} className={input} disabled={disabled||choice==='retired'||choice==='eliminated'||choice==='no_show'} inputMode="numeric" value={values.faults} onChange={e=>update('faults',e.target.value)} />
      </label>
    </td>
    <td className="min-w-0 md:w-36 md:align-top md:p-3">
      <label className="block"><span className="block font-bold md:sr-only">Tiempo (seg.)</span>
        <input aria-label={`Tiempo ${phaseLabel} de ${row.rider}`} className={input} disabled={disabled||(!!choice&&choice!=='pending')} inputMode="decimal" value={values.seconds} onChange={e=>{if(choice==='pending'&&e.target.value.trim())setChoice('');update('seconds',e.target.value);}} />
      </label>
      <LiveOutcomeControl label={`Estado ${phaseLabel}: ${row.rider}`} value={choice} disabled={disabled}
        onChange={value=>{setChoice(value);setInvalid('');if(value==='pending'&&!draft&&!outcome&&row.mark?.phase2_faults==null)update('faults','');}}/>
    </td>
    <td className="col-span-2 md:p-3">
      <button type="button" disabled={disabled} onClick={()=>void submit()} className="min-h-10 w-full whitespace-nowrap rounded-lg bg-[#123E59] px-3 text-sm font-bold text-white disabled:opacity-50 md:w-auto">
        {saving ? 'Guardando…' : row.mark?.phase2_seconds != null ? (doubleRound ? 'Corregir segundo recorrido' : 'Corregir desempate') : (doubleRound ? 'Guardar segundo recorrido' : 'Guardar desempate')}
      </button>
      {invalid && <p role="alert" className="mt-1 text-xs text-red-700">{invalid}</p>}
    </td>
  </tr>;
}
