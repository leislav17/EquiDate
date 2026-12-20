import { CompactLabel, useCompetitionLabels } from '../CompetitionLabels';
import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import { LiveOutcomeControl, type MarkDraft, type OutcomeChoice } from './LiveOutcomeControl';
import type { LiveOutcome } from '../../utils/liveStandings';
import type { ManualEntry } from '../../utils/liveMatches';

export function ManualLiveRow({ row, twoPhases, tableC = false, firstTimeOptional, doubleRound, jumpOff, secondEnabled, qualifierControl, onEdit, editor, suggestion, removeControl, dragHandle, dragging, firstOutcome, secondOutcome, firstChoice, secondChoice, onOutcome, onResultSave, onPartialFirstSave, hasOutcome, current, absent, disabled, onTracking }: {
  row: ManualEntry; twoPhases: boolean; tableC?: boolean; firstTimeOptional: boolean; doubleRound:boolean; jumpOff:boolean; secondEnabled:boolean; qualifierControl:React.ReactNode; onEdit: () => void; editor?: React.ReactNode; suggestion?: React.ReactNode; removeControl: React.ReactNode; dragHandle: React.ReactNode; dragging:boolean; firstOutcome?:LiveOutcome; secondOutcome?:LiveOutcome; firstChoice:OutcomeChoice; secondChoice:OutcomeChoice; onOutcome:(part:1|2,value:OutcomeChoice)=>void; onResultSave:(values:MarkDraft)=>Promise<boolean>; onPartialFirstSave?:(values:MarkDraft)=>Promise<boolean>; hasOutcome:boolean; current:boolean; absent:boolean; disabled:boolean; onTracking:(action:'current'|'absent'|'restore'|'clear')=>void;
}) {
  const labels=useCompetitionLabels();
  const [draft, setDraft] = useState<MarkDraft | null>(null);
  const values = draft ?? {
    faults:firstOutcome ? firstOutcome.known_faults?.toString() ?? '' : row.obstacle_faults?.toString() ?? '0',
    seconds:firstOutcome ? '' : row.time_seconds?.toString() ?? '',
    secondFaults:secondOutcome ? secondOutcome.known_faults?.toString() ?? '' : row.phase2_faults?.toString() ?? '',
    secondSeconds:secondOutcome ? '' : row.phase2_seconds?.toString() ?? '',
  };
  const change = (field:keyof MarkDraft, value:string) => setDraft({...values,[field]:value});
  const [busy, setBusy] = useState(false);
  const input = 'w-full h-10 px-2 border border-neutral-300 rounded-lg text-sm bg-white disabled:opacity-60';
  const save = async () => {
    setBusy(true);
    try { if (await onResultSave(values)) setDraft(null); } finally {setBusy(false);}
  };
  const savePartial = async () => {
    if(!onPartialFirstSave)return;
    setBusy(true);
    try { if(await onPartialFirstSave(values))setDraft(null); } finally {setBusy(false);}
  };
  const locked = busy || disabled || absent;
  return <tr data-live-key={`m:${row.id}`} className={'grid grid-cols-2 gap-x-2.5 gap-y-2.5 p-3 md:table-row md:p-0 transition-colors '+(current?'bg-rose-50 ':'bg-white ')+(dragging?'opacity-60 outline-2 outline-[#A61E4D]':'')}>
    <td className="col-span-2 block p-0 md:table-cell md:p-2 md:border-t md:border-neutral-200 md:min-w-72 min-w-0">
      <div className="flex items-start gap-1">
        {dragHandle}
        {removeControl}
        <button type="button" disabled={disabled} onClick={onEdit}
          aria-label={`Editar binomio de ${row.rider}`} title="Editar binomio"
          className="min-h-11 min-w-11 inline-flex items-center justify-center text-[#123E59] disabled:opacity-50">
          <Pencil size={17}/>
        </button>
        <div className="min-w-0 flex-1">
          {editor ?? <><span className="uppercase font-bold text-[#123E59] break-words">{row.entry_label ? `(${row.entry_label}) ` : row.position != null ? `(${row.position}) ` : ''}{row.rider}</span>
          <span className="uppercase block text-neutral-600 break-words"><span className="font-bold italic">{row.horse}</span>{row.category ? ' · ' + labels.category(row.category).name.toLocaleUpperCase('es-AR') : ' · Sin categoría'}</span>
      {row.club?.trim() && <span className="uppercase block text-xs text-neutral-600 break-words"><CompactLabel label={labels.club(row.club)}/></span>}
      {suggestion}</>}
      <span className="block mt-1 text-xs font-bold text-[#A61E4D]">{absent?'NSP · No se presentó':row.obstacle_faults == null ? (hasOutcome?'Estado guardado':'Sin resultado') : 'Resultado cargado'}</span>
      <div className="flex flex-wrap gap-3 mt-1"><label className="inline-flex min-h-9 items-center gap-2 text-xs font-bold text-[#123E59] has-[:disabled]:opacity-50"><input type="checkbox" checked={current} disabled={disabled||busy||absent} onChange={e=>onTracking(e.target.checked?'current':'clear')} aria-label={`En pista: ${row.rider}`} className="size-4 accent-[#A61E4D]"/>En pista</label>{row.obstacle_faults==null&&!hasOutcome&&<button type="button" disabled={disabled} onClick={()=>onTracking(absent?'restore':'absent')} className="text-xs font-bold text-[#123E59] underline disabled:opacity-50 min-h-9">{absent?'Volver a pendiente':'No se presentó'}</button>}</div>{qualifierControl}</div></div>
    </td>
    <td className="block p-0 md:table-cell md:align-top md:p-2 md:border-t md:border-neutral-200 md:min-w-24 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{tableC ? 'Derribos' : jumpOff ? 'Recorrido · Faltas' : doubleRound ? 'Recorrido 1 · Faltas' : twoPhases ? 'Fase 1 · Faltas' : 'Faltas'}</span><input aria-label={`${tableC ? 'Derribos' : 'Faltas'} de ${row.rider}`} className={input} inputMode="numeric" disabled={locked||firstChoice==='retired'||firstChoice==='eliminated'||firstChoice==='no_show'} value={values.faults} onChange={e=>change('faults',e.target.value)} /></td>
    <td className="block p-0 md:table-cell md:align-top md:p-2 md:border-t md:border-neutral-200 md:min-w-28 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{jumpOff ? 'Recorrido · Tiempo (seg.)' : doubleRound ? 'Recorrido 1 · Tiempo (seg.)' : twoPhases ? 'Fase 1 · Tiempo (seg.)' : 'Tiempo (seg.)'}</span><input aria-label={`Tiempo de ${row.rider}`} className={input} inputMode="decimal" placeholder={firstTimeOptional ? 'Opcional' : undefined} disabled={locked||(!!firstChoice&&firstChoice!=='pending')} value={values.seconds} onChange={e=>{if(firstChoice==='pending'&&e.target.value.trim())onOutcome(1,'');change('seconds',e.target.value);}} /><LiveOutcomeControl label={`Estado del recorrido inicial: ${row.rider}`} value={firstChoice} disabled={locked} onChange={choice=>{onOutcome(1,choice);if(choice==='pending'&&!draft&&!firstOutcome&&row.obstacle_faults==null)change('faults','');}}/></td>
    {twoPhases && (secondEnabled ? <><td className="block p-0 md:table-cell md:align-top md:p-2 md:border-t md:border-neutral-200 md:min-w-24 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{jumpOff?'Desempate · Faltas':doubleRound?'Recorrido 2 · Faltas':'Fase 2 · Faltas'}</span><input aria-label={`Faltas fase 2 de ${row.rider}`} className={input} inputMode="numeric" disabled={locked||!!firstChoice||secondChoice==='retired'||secondChoice==='eliminated'||secondChoice==='no_show'} value={values.secondFaults} onChange={e=>change('secondFaults',e.target.value)} /></td><td className="block p-0 md:table-cell md:align-top md:p-2 md:border-t md:border-neutral-200 md:min-w-28 min-w-0"><span aria-hidden="true" className="block text-xs font-bold text-neutral-700 mb-1 md:hidden">{jumpOff?'Desempate · Tiempo (seg.)':doubleRound?'Recorrido 2 · Tiempo (seg.)':'Fase 2 · Tiempo (seg.)'}</span><input aria-label={`Tiempo fase 2 de ${row.rider}`} className={input} inputMode="decimal" disabled={locked||!!firstChoice||(!!secondChoice&&secondChoice!=='pending')} value={values.secondSeconds} onChange={e=>{if(secondChoice==='pending'&&e.target.value.trim())onOutcome(2,'');change('secondSeconds',e.target.value);}} /><LiveOutcomeControl label={`Estado de la segunda parte: ${row.rider}`} value={secondChoice} disabled={locked||!!firstChoice} onChange={choice=>onOutcome(2,choice)}/></td></> : <><td className="hidden md:table-cell md:border-t md:border-neutral-200"/><td className="hidden md:table-cell md:border-t md:border-neutral-200"/></>)}
    <td className="col-span-2 block p-0 md:table-cell md:p-2 md:border-t md:border-neutral-200"><button disabled={busy||disabled||absent} onClick={()=>void save()} className="w-full md:w-auto bg-[#123E59] text-white px-4 h-10 rounded-lg text-sm font-bold disabled:opacity-50">{busy ? 'Guardando…' : row.obstacle_faults == null ? 'Guardar' : 'Corregir'}</button>{firstTimeOptional&&current&&onPartialFirstSave&&!values.seconds.trim()&&!values.secondFaults.trim()&&!values.secondSeconds.trim()&&(!firstChoice||firstChoice==='pending')&&<button type="button" disabled={locked||!/^\d{1,3}$/.test(values.faults.trim())} className="mt-2 w-full text-sm font-bold text-[#123E59] underline disabled:opacity-50" onClick={()=>void savePartial()}>Guardar solo faltas</button>}</td>
  </tr>;
}
