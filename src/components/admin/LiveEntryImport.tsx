import { useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useCompetitionLabels } from '../CompetitionLabels';
import { liveEntryImportTemplate, occupiedLiveImportLabels, readLiveImport, type LiveImportRow } from '../../utils/liveEntryImport';

export function LiveEntryImport({eventId,classId,versionId,existing,disabled,onImported,onCancel}:{
  eventId:string; classId:string; versionId:string; existing:(string|number|null|undefined)[];
  disabled:boolean; onImported:(count:number)=>Promise<void>; onCancel:()=>void;
}) {
  const labels = useCompetitionLabels();
  const [rows,setRows]=useState<LiveImportRow[]>([]);
  const [reading,setReading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const submitLock=useRef(false);
  const conflicts=occupiedLiveImportLabels(rows,existing);
  const conflictText=(orders:string) =>
    `No se importó ninguna fila. Orden ya ocupado: ${orders}. Corregí el archivo o quitá los binomios que querés reemplazar desde el vivo. Quitar un binomio también borra su resultado provisorio.`;
  return <section aria-label="Importar binomios" className="mb-5 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold text-[#123E59]">Importar binomios al vivo</h3>
      <a download="plantilla-binomios-equidate.csv" className="inline-flex items-center gap-1 font-bold text-[#123E59] underline"
        href={'data:text/csv;charset=utf-8,'+encodeURIComponent(liveEntryImportTemplate)}><Download size={16} aria-hidden="true"/>Descargar plantilla</a>
    </div>
    <p className="mb-3 text-neutral-600">CSV, XLS o XLSX. El club es opcional. Solo se agrega al listado del vivo; el orden de ingreso publicado no cambia.</p>
    <label className="block font-semibold">Archivo de binomios
      <input autoFocus type="file" accept=".csv,.xls,.xlsx" className="mt-1 block max-w-full font-normal"
        disabled={saving||reading||disabled} onChange={async event=>{
          const file=event.currentTarget.files?.[0];
          event.currentTarget.value='';
          setRows([]);setError('');
          if(!file)return;
          setReading(true);
          try {
            const parsed=await readLiveImport(file);
            setRows(parsed.map(row=>({...row,category:labels.category(row.category).name.toLocaleUpperCase('es-AR'),club:labels.club(row.club).name})));
          } catch (error) {setError(error instanceof Error ? error.message : 'No se pudo abrir el archivo.');}
          finally {setReading(false);}
        }}/>
    </label>
    {reading&&<p role="status" className="mt-2">Revisando archivo…</p>}
    {!!rows.length&&<div className="mt-3">
      <p className="font-semibold">{rows.length} {rows.length===1?'binomio en el archivo':'binomios en el archivo'}</p>
      <div className="mt-2 max-h-52 overflow-auto rounded border border-neutral-200 bg-white" tabIndex={0} aria-label="Vista previa de binomios">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-neutral-100"><tr>{['Orden','Jinete','Caballo','Categoría','Club'].map(v=><th key={v} scope="col" className="px-2 py-1">{v}</th>)}</tr></thead>
          <tbody>{rows.map(row=><tr key={row.entry_label} className="border-t border-neutral-100">
            {[row.entry_label,row.rider,row.horse,row.category,row.club].map((value,index)=><td key={index} className="px-2 py-1">{value}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </div>}
    {conflicts.length>0&&<p role="alert" className="mt-2 text-red-700">{conflictText(conflicts.join(', '))}</p>}
    {error&&<p role="alert" className="mt-2 text-red-700">{error}</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" disabled={disabled||reading||saving||!rows.length||!!conflicts.length}
        className="min-h-11 rounded-lg bg-[#123E59] px-4 font-bold text-white disabled:opacity-50"
        onClick={async()=>{
          if(submitLock.current||disabled||!rows.length||conflicts.length)return;
          submitLock.current=true;setSaving(true);setError('');
          try {
            const {data,error}=await supabase.rpc('equidate_import_live_entries',{
              target_event:eventId,target_class:classId,start_version:versionId||null,import_rows:rows,
            });
            if(error?.code==='23505'){setError(conflictText(error.details || 'revisá los números del archivo'));return;}
            if(error?.code==='40001'){setError('El listado cambió o el vivo no está disponible. Actualizá la prueba y volvé a revisar el archivo.');return;}
            if(error?.code==='22023'){setError(error.message);return;}
            if(error?.code==='42501'){setError('Tu usuario no tiene acceso al vivo de esta prueba.');return;}
            if(error||typeof data!=='number'||data!==rows.length)throw new Error();
            await onImported(data);
          } catch {setError('No se pudo confirmar la importación. Actualizá el listado antes de volver a intentar.');}
          finally {submitLock.current=false;setSaving(false);}
        }}>{saving?'Importando…':'Confirmar importación'}</button>
      <button type="button" disabled={saving} onClick={onCancel} className="min-h-11 rounded-lg px-4 font-bold text-[#123E59]">Cerrar</button>
    </div>
  </section>;
}
