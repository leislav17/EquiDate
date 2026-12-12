import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { LiveOutcomeControl, phaseWrite, type PhaseWrite, type OutcomeChoice } from './LiveOutcomeControl';
import type { LiveOutcome } from '../../utils/liveStandings';
import { type JumpOffEntry } from '../../utils/liveJumpOffEntry';

type PanelProps = {
  rows: JumpOffEntry[];
  doubleRound?: boolean;
  busy: boolean;
  currentKey: string | null;
  onTracking: (key: string, checked: boolean) => void;
  blocked: (key: string) => boolean;
  outcome: (key: string) => LiveOutcome | undefined;
  save: (key: string, phase: PhaseWrite) => Promise<boolean>;
};

export function LiveJumpOffPanel({ rows, doubleRound = false, busy, currentKey, onTracking, blocked, outcome, save }: PanelProps) {
  return <details className="group mt-4 rounded-xl border border-neutral-200 bg-white">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 font-bold text-[#123E59] focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
      <ChevronDown aria-hidden="true" size={18} className="shrink-0 transition-transform group-open:rotate-180" />
      {doubleRound ? 'Binomios del segundo recorrido' : 'Binomios del desempate'} ({rows.length})
    </summary>
    {rows.length ? <div className="overflow-x-auto">
      <table className="block w-full text-left text-sm md:table">
        <thead className="hidden bg-[#123E59] text-white md:table-header-group">
          <tr><th scope="col" className="p-3">Binomio</th><th scope="col" className="p-3">Faltas</th>
            <th scope="col" className="p-3">Tiempo (seg.)</th><th scope="col" className="p-3">Acción</th></tr>
        </thead>
        <tbody className="block divide-y divide-neutral-200 md:table-row-group">
          {rows.map(row => <JumpOffRow key={row.key} row={row} doubleRound={doubleRound} busy={busy} current={currentKey===row.key} onTracking={checked=>onTracking(row.key,checked)} blocked={blocked(row.key)} outcome={outcome(row.key)} save={save} />)}
        </tbody>
      </table>
    </div> : <p className="border-t border-neutral-200 px-4 py-3 text-sm text-neutral-600">Marcá «{doubleRound ? 'Pasa al segundo recorrido' : 'Pasa al desempate'}» en el orden de ingreso para agregar un binomio.</p>}
  </details>;
}

function JumpOffRow({ row, doubleRound, busy, current, onTracking, blocked, outcome, save }: {
  row: JumpOffEntry; doubleRound: boolean; busy: boolean; current: boolean; onTracking: (checked: boolean) => void; blocked: boolean; outcome?: LiveOutcome; save: PanelProps['save'];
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
      const phase = phaseWrite(choice,values.faults,values.seconds,{optionalPhase:!!outcome,hasStoredStatus:!!outcome});
      if (phase && await save(row.key,phase)) {setDraft(null);setChoice(null);}
    } catch(error) {
      setInvalid(error instanceof Error ? error.message : 'Revisá las faltas y el tiempo.');
    } finally {setSaving(false);}
  };
  return <tr data-jump-off-key={row.key} className={`grid grid-cols-2 gap-2 p-3 md:table-row md:p-0 ${current ? 'bg-rose-50' : ''}`}>
    <td className="col-span-2 min-w-0 md:p-3">
      <span className="uppercase block font-bold break-words text-[#123E59]">{row.label ? `(${row.label}) ` : ''}{row.rider}</span>
      <span className="uppercase block break-words font-bold italic text-neutral-600">{row.horse}</span>
      <label className="inline-flex min-h-9 items-center gap-2 text-xs font-bold text-[#123E59] has-[:disabled]:opacity-50">
        <input type="checkbox" checked={current} disabled={busy || saving || (!current && (!row.completedFirst || row.absent || blocked))}
          onChange={e=>onTracking(e.target.checked)} aria-label={`En pista en el ${doubleRound ? 'segundo recorrido' : 'desempate'}: ${row.rider}`} className="size-4 accent-[#A61E4D]"/>
        En pista
      </label>
      {!row.completedFirst && <span className="block text-xs text-neutral-600">Guardá primero el recorrido inicial.</span>}
      {row.absent && <span className="block text-xs text-neutral-600">No se presentó.</span>}
      {blocked && <span className="block text-xs text-neutral-600">El recorrido inicial tiene un estado especial.</span>}
    </td>
    <td className="min-w-0 md:w-28 md:align-top md:p-3">
      <label className="block"><span className="block font-bold md:sr-only">Faltas</span>
        <input aria-label={`Faltas ${phaseLabel} de ${row.rider}`} className={input} disabled={disabled||choice==='retired'||choice==='eliminated'} inputMode="numeric" value={values.faults} onChange={e=>update('faults',e.target.value)} />
      </label>
    </td>
    <td className="min-w-0 md:w-36 md:align-top md:p-3">
      <label className="block"><span className="block font-bold md:sr-only">Tiempo (seg.)</span>
        <input aria-label={`Tiempo ${phaseLabel} de ${row.rider}`} className={input} disabled={disabled||!!choice} inputMode="decimal" value={values.seconds} onChange={e=>update('seconds',e.target.value)} />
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
