import { useEffect,useState } from 'react';
import { liveStatusLabels,type LiveOutcome,type LiveStatus } from '../../utils/liveStandings';

export function LiveOutcomeControl({ label, value, disabled, save }: {
  label:string; value?:LiveOutcome; disabled:boolean;
  save:(status:LiveStatus|null,faults:number|null)=>Promise<boolean>;
}) {
  const [status,setStatus]=useState<LiveStatus|''>(value?.status ?? '');
  const [faults,setFaults]=useState(value?.known_faults?.toString() ?? '');
  const [invalid,setInvalid]=useState(false);
  useEffect(()=>{setStatus(value?.status ?? '');setFaults(value?.known_faults?.toString() ?? '');setInvalid(false);},[value?.status,value?.known_faults]);
  const typeId = value ? ` · ${liveStatusLabels[value.status]}` : '';
  return <details className="mt-1 text-xs">
    <summary className="cursor-pointer font-bold text-[#123E59]">{label}{typeId}</summary>
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <select aria-label={label} disabled={disabled} value={status} onChange={e=>{setStatus(e.target.value as LiveStatus|'');setInvalid(false);}} className="min-h-9 rounded border border-neutral-300 bg-white px-1">
        <option value="">Sin estado especial</option>
        <option value="pending">Pendiente</option><option value="retired">RET · Retirado</option><option value="eliminated">ELIM · Eliminado</option>
      </select>
      {status==='pending' && <input aria-label={`Faltas de obstáculos conocidas: ${label}`} placeholder="Faltas (opcional)" inputMode="numeric" disabled={disabled} value={faults} onChange={e=>{setFaults(e.target.value);setInvalid(false);}} className="min-h-9 w-32 rounded border border-neutral-300 bg-white px-2"/>}
      <button type="button" disabled={disabled||(!status&&!value)} className="min-h-9 font-bold text-[#123E59] underline disabled:opacity-50" onClick={()=>{
        const n=faults.trim();
        if(status==='pending' && n && (!/^\d{1,3}$/.test(n) || Number(n)>999)){setInvalid(true);return;}
        void save(status||null,status==='pending'&&n?Number(n):null);
      }}>Guardar estado</button>
    </div>
    {invalid && <p role="alert" className="text-red-700">Ingresá faltas enteras entre 0 y 999, o dejalo vacío.</p>}
  </details>;
}
