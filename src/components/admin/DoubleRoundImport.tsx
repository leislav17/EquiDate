import { useEffect, useRef, useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { buildDoubleRoundTemplate, readDoubleRoundImport, type FirstRoundImportRow } from '../../utils/doubleRoundImport';

const fileName='plantilla-segundo-recorrido-equidate.csv';
const button='inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#123E59]/30 px-3 text-sm font-bold text-[#123E59] disabled:opacity-50';

export function DoubleRoundImport({scope,rows,eligible,savedCount,busy,locked,onConfirm}:{
  scope:string; rows:readonly FirstRoundImportRow[]; eligible:ReadonlySet<string>; savedCount:number;
  busy:boolean; locked:boolean; onConfirm:(keys:string[])=>Promise<boolean>;
}){
  const [open,setOpen]=useState(false);
  const [review,setReview]=useState<{signature:string;items:{position:number;row:FirstRoundImportRow}[]}|null>(null);
  const [reading,setReading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [downloadError,setDownloadError]=useState('');
  const submitLock=useRef(false);
  const url=useRef<string|null>(null);
  const signature=JSON.stringify([scope,rows,[...eligible].sort()]);
  const preview=review?.signature===signature?review.items:[];
  useEffect(()=>()=>{if(url.current)URL.revokeObjectURL(url.current);},[]);
  const makeFile=()=>new File([buildDoubleRoundTemplate(scope,rows)],fileName,{type:'text/csv;charset=utf-8'});
  const download=()=>{
    setDownloadError('');
    try{
      if(url.current)URL.revokeObjectURL(url.current);
      url.current=URL.createObjectURL(makeFile());
      const link=document.createElement('a');
      link.href=url.current;link.download=fileName;
      document.body.appendChild(link);link.click();link.remove();
    }catch {setDownloadError('No se pudo descargar la plantilla. Probá abrir EquiDate en Safari o Chrome.');}
  };
  const shareFile=typeof navigator.canShare==='function'&&typeof navigator.share==='function'
    &&navigator.canShare({files:[new File(['Orden R2'],fileName,{type:'text/csv'})]});
  return <div className="mt-3 space-y-2">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={!rows.length} onClick={download}><Download size={16} aria-hidden="true"/>Descargar plantilla R2</button>
      {shareFile&&<button type="button" className={button} disabled={!rows.length} onClick={async()=>{
        setDownloadError('');
        try{await navigator.share({files:[makeFile()]});}
        catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))setDownloadError('No se pudo guardar la plantilla. Probá con Descargar plantilla R2.');}
      }}>Guardar o compartir archivo</button>}
      {!locked&&<button type="button" className={button} aria-expanded={open} disabled={busy||!eligible.size||saving}
        onClick={()=>{setOpen(!open);if(!open){setReview(null);setError('');}}}><FileUp size={16} aria-hidden="true"/>Importar orden R2</button>}
    </div>
    {downloadError&&<p role="alert" className="text-sm text-red-700">{downloadError}</p>}
    {open&&!locked&&<section aria-label="Importar orden del segundo recorrido" className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm">
      <p>Completá solo <strong>Orden R2</strong>. Dejá en blanco a los que no pasan y no cambies las demás columnas. Podés importar CSV, XLS o XLSX.</p>
      <label className="block font-bold">Archivo de segundo recorrido<input type="file" accept=".csv,.xls,.xlsx" disabled={busy||reading||saving} className="mt-1 block max-w-full font-normal"
        onChange={async e=>{
          const file=e.currentTarget.files?.[0];e.currentTarget.value='';setReview(null);setError('');
          if(!file)return;
          setReading(true);
          try {setReview({signature,items:await readDoubleRoundImport(file,scope,rows,eligible)});}
          catch(e){setError(e instanceof Error?e.message:'No se pudo leer el orden.');}
          finally{setReading(false);}
        }}/></label>
      {reading&&<p role="status">Revisando el archivo…</p>}
      {review&&!preview.length&&<p role="alert" className="text-red-700">Cambió el listado del primer recorrido. Descargá una plantilla actualizada.</p>}
      {preview.length>0&&<>
        <p className="font-bold">{preview.length} {preview.length===1?'binomio pasa':'binomios pasan'} al segundo recorrido.</p>
        <div className="max-h-56 overflow-auto rounded border border-neutral-200 bg-white" tabIndex={0} aria-label="Vista previa del segundo recorrido">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 bg-neutral-100"><tr>{['R2','Jinete','Caballo'].map(title=><th key={title} scope="col" className="p-2">{title}</th>)}</tr></thead>
            <tbody>{preview.map(({row,position})=><tr key={row.key} className="border-t border-neutral-100"><td className="p-2">{position}</td><td className="p-2">{row.rider}</td><td className="p-2">{row.horse}</td></tr>)}</tbody>
          </table>
        </div>
        {savedCount>0&&<p className="font-semibold text-[#A61E4D]">Si confirmás, este archivo reemplaza la selección y el orden de R2 ya guardados. No modifica el primer recorrido.</p>}
      </>}
      {error&&<p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy||saving||reading||!preview.length}
          className={button+' !bg-[#123E59] !text-white'} onClick={async()=>{
            if(submitLock.current||busy||locked||!preview.length)return;
            submitLock.current=true;setSaving(true);setError('');
            try{
              if(await onConfirm(preview.map(item=>item.row.key))){setOpen(false);setReview(null);}
              else setError('No se guardó el orden. Revisá que la prueba todavía permita cambiar quiénes pasan.');
            }catch{setError('No se guardó el orden. Actualizá la prueba antes de volver a intentar.');}
            finally{submitLock.current=false;setSaving(false);}
          }}>{saving?'Guardando…':'Confirmar orden de R2'}</button>
        <button type="button" className={button} disabled={saving} onClick={()=>{setOpen(false);setReview(null);setError('');}}>Cancelar</button>
      </div>
    </section>}
  </div>;
}
