import type { LiveStatus } from '../../utils/liveStandings';

export type OutcomeChoice = LiveStatus | '';
export type PhaseWrite = { faults: number; seconds: number | null } | { status: LiveStatus | null; faults?: number | null } | { clear: true };
export type MarkDraft = { faults: string; seconds: string; secondFaults: string; secondSeconds: string };

export function phaseWrite(choice: OutcomeChoice, faults: string, seconds: string, options: {
  partialFaults?: boolean; optionalTime?: boolean; optionalPhase?: boolean; hasStoredStatus?: boolean; hasStoredMark?: boolean;
} = {}): PhaseWrite | null {
  const f = faults.trim(), t = seconds.trim().replace(',', '.');
  const validFaults = /^\d{1,3}$/.test(f);
  if (choice) {
    if (choice === 'pending' && f && !validFaults) throw Error('Ingresá faltas enteras entre 0 y 999 o dejalas vacías.');
    return { status: choice, faults: choice === 'pending' && f ? Number(f) : null };
  }
  if (!f && !t) return options.hasStoredMark || options.hasStoredStatus ? { clear: true } : null;
  if(options.partialFaults && validFaults && !t && !options.optionalTime) return {status:'pending',faults:Number(f)};
  if (!validFaults || (!(options.optionalTime && !t) && (!/^\d+(?:\.\d{1,2})?$/.test(t) || Number(t) > 9999999))) {
    throw Error('Ingresá faltas enteras y un tiempo válido con hasta dos decimales.');
  }
  return { faults: Number(f), seconds: t ? Number(t) : null };
}

export function LiveOutcomeControl({ label, value, disabled, onChange }: {
  label: string; value: OutcomeChoice; disabled: boolean; onChange: (value: OutcomeChoice) => void;
}) {
  return <select aria-label={label} disabled={disabled} value={value}
    onChange={event => onChange(event.target.value as OutcomeChoice)}
    className="mt-2 block min-h-9 w-full rounded-lg border border-neutral-300 bg-white px-1 text-xs disabled:opacity-60">
    <option value="">Sin estado especial</option>
    <option value="pending">Pendiente</option>
    <option value="no_show">NSP · No se presentó</option>
    <option value="retired">RET · Retirado</option>
    <option value="eliminated">ELIM · Eliminado</option>
  </select>;
}
