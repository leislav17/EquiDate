import { useEffect, useState } from 'react';
import { useEquestrian } from '../../context/EquestrianContext';
import { supabase } from '../../lib/supabase';
import { summerCategory, summerPairKey, summerSeriesFor, summerSeries, SUMMER_EVENT_ID, type SummerStageEntry, type TiePolicy } from '../../utils/summerChampionship';

const input='w-full rounded-lg border border-neutral-300 bg-white px-3 min-h-10 text-sm';
const button='rounded-lg bg-[#123E59] text-white px-3 py-2 text-sm font-bold disabled:opacity-50';
function parseRows(text:string):SummerStageEntry[]{
 const lines=text.trim().split(/\r?\n/).filter(Boolean).map(line=>line.split('\t').map(v=>v.trim()));
 const rows=/^puesto$/i.test(lines[0]?.[0]??'')?lines.slice(1):lines;
 const keys=new Set<string>();
 return rows.map(([rankText,rider,horse,category,pointsText,club])=>{
   if(!rider||!horse||!category||pointsText==null)throw Error('Cada fila debe tener puesto, jinete, caballo, categoría y puntos.');
   const parsed=Number(pointsText.replace(',','.'));
   const points=pointsText===''||pointsText==='-'||pointsText==='–'?null:parsed;
   const rank=/^\d+[°º.]?$/.test(rankText)?parseInt(rankText,10):undefined;
   const status=/^(E|EL|ELIM)$/i.test(rankText)?'eliminated':/^RET$/i.test(rankText)?'retired':/^NSP$/i.test(rankText)?'no_show':undefined;
   if((!rank&&!status)|| (points!=null&&(!Number.isFinite(points)||points<0||points>1000)))throw Error('Revisá el puesto y el puntaje oficial.');
   const row={rider,horse,category:summerCategory(category),club:club||null,points,...(rank?{rank}:{}),...(status?{status}:{} )} as SummerStageEntry;
   const key=summerPairKey(row);if(keys.has(key))throw Error('Binomio repetido dentro de la categoría.');keys.add(key);
   return row;
 });
}
export function SummerChampionshipAdmin(){
 const {classes}=useEquestrian();
 const stages=classes.filter(c=>c.eventId===SUMMER_EVENT_ID&&summerSeriesFor(c.eventId,c.number)).sort((a,b)=>a.date.localeCompare(b.date)||a.order-b.order);
 const [mult,setMult]=useState(1);const [ties,setTies]=useState<TiePolicy>('shared');
 const [classId,setClassId]=useState('');const [source,setSource]=useState('');const [paste,setPaste]=useState('');const [preview,setPreview]=useState<SummerStageEntry[]>([]);
 const [existing,setExisting]=useState<{entries:SummerStageEntry[];published:boolean}|null>(null);
 const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [error,setError]=useState('');
 useEffect(()=>{let active=true;void supabase.from('championship_point_rules').select('final_multiplier,tie_policy').eq('event_id',SUMMER_EVENT_ID).maybeSingle().then(({data})=>{if(active&&data){setMult(Number(data.final_multiplier));setTies(data.tie_policy as TiePolicy);}});return()=>{active=false;}},[]);
 const load=async(id:string)=>{setClassId(id);setExisting(null);setPreview([]);setPaste('');setSource('');setError('');setMessage('');if(!id)return;const {data,error}=await supabase.from('championship_stage_points').select('entries,source_name,published').eq('class_id',id).maybeSingle();if(error){setError('No se pudieron consultar los puntos oficiales.');return;}if(data){setExisting({entries:data.entries,published:data.published});setSource(data.source_name);setPaste((data.entries as SummerStageEntry[]).map(r=>[r.rank??(r.status==='eliminated'?'E':r.status==='retired'?'RET':'NSP'),r.rider,r.horse,r.category,r.points??'–',r.club??''].join('\t')).join('\n'));setMessage(data.published?'Hay puntos oficiales publicados.':'Hay un borrador guardado.');}};
 const saveRules=async()=>{setBusy(true);setError('');setMessage('');try{const {error}=await supabase.from('championship_point_rules').upsert({event_id:SUMMER_EVENT_ID,final_multiplier:mult,tie_policy:ties});if(error)throw error;setMessage('Reglas guardadas.');}catch{setError('No se pudieron guardar las reglas.');}finally{setBusy(false);}};
 const prepare=()=>{setError('');setMessage('');try{const rows=parseRows(paste);if(!rows.length||!source.trim())throw Error('Completá la fuente y pegá las filas del organizador.');setPreview(rows);}catch(e){setPreview([]);setError(e instanceof Error?e.message:'Datos inválidos.');}};
 const save=async(published:boolean)=>{if(!classId||!preview.length||!source.trim())return;setBusy(true);setError('');try{const categories=new Set(preview.map(r=>summerCategory(r.category)));const entries=[...(existing?.entries??[]).filter(r=>!categories.has(summerCategory(r.category))),...preview].map(({official,...r})=>r);const {error}=await supabase.from('championship_stage_points').upsert({class_id:classId,entries,source_name:source.trim(),published});if(error)throw error;setExisting({entries,published});setMessage(published?'Puntos oficiales publicados. Reemplazan el cálculo provisorio de esta prueba.':'Borrador guardado.');setPreview([]);}catch{setError('No se pudieron guardar los puntos.');}finally{setBusy(false);}};
 return <section className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-3" aria-label="Configuración Copa de Verano">
  <h3 className="font-bold text-[#123E59]">Copa de Verano · Campeonatos configurados</h3>
  <details className="text-sm"><summary className="cursor-pointer font-bold text-[#123E59]">Ver pruebas que conforman los 16 campeonatos</summary><ul className="mt-2 space-y-2">{summerSeries.map(([name,numbers])=><li key={name} className="rounded-lg bg-neutral-50 p-2"><strong>{name}</strong><p>{numbers.map(n=>'P'+n).join(' · ')}</p></li>)}</ul></details>
  <div className="grid gap-2 sm:grid-cols-2"><label className="text-sm font-bold">Coeficiente de la final<select className={input} value={mult} onChange={e=>setMult(Number(e.target.value))}><option value={1}>×1</option><option value={1.25}>×1,25</option><option value={1.5}>×1,5</option></select></label><label className="text-sm font-bold">Empates por prueba<select className={input} value={ties} onChange={e=>setTies(e.target.value as TiePolicy)}><option value="pending">Pendientes de definición</option><option value="shared">Mismo puntaje por puesto</option><option value="average">Promedio de puestos ocupados</option></select></label></div>
  <button className={button} disabled={busy} onClick={saveRules}>Guardar reglas</button>
  <hr className="border-neutral-200"/>
  <h4 className="font-bold text-[#123E59]">Importar puntos oficiales por prueba</h4>
  <p className="text-xs text-neutral-600">Seleccioná la prueba cuya planilla oficial de puntajes quieras cargar.</p>
  <label className="block text-sm font-bold">Prueba para importar<select className={input} value={classId} onChange={e=>void load(e.target.value)}><option value="">Elegí una prueba</option>{stages.map(c=><option key={c.id} value={c.id}>P{c.number} · {c.name} · {c.date}</option>)}</select></label>
  {classId&&<><label className="block text-sm font-bold">Fuente oficial<input className={input} maxLength={240} value={source} onChange={e=>{setSource(e.target.value);setPreview([]);}} placeholder="Nombre de la planilla publicada por el club"/></label>
  <label className="block text-sm font-bold">Pegá las categorías completas de la planilla (Puesto, Jinete, Caballo, Categoría, Puntos, Club opcional)<textarea rows={5} className={input+' py-2'} value={paste} onChange={e=>{setPaste(e.target.value);setPreview([]);}}/></label>
  <p className="text-xs text-neutral-600">Los puntos oficiales se guardan tal como figuran, sin volver a aplicar el coeficiente.</p>
  <button className={button} disabled={busy||!paste.trim()} onClick={prepare}>Revisar importación</button>
  {!!preview.length&&<div className="space-y-2"><p className="text-sm font-bold">{preview.length} binomios</p><div className="max-h-56 overflow-auto text-sm">{preview.map(r=><div key={summerPairKey(r)} className="border-b py-1">{r.rank??'–'} · {r.rider} · {r.horse} · {r.category} · {r.points??'–'}</div>)}</div><div className="flex gap-2">{!existing?.published&&<button className={button} disabled={busy} onClick={()=>void save(false)}>Guardar borrador</button>}<button className={button} disabled={busy} onClick={()=>void save(true)}>Publicar puntos oficiales</button></div></div>}</>}
  {message&&<p role="status" className="text-sm text-[#123E59]">{message}</p>}{error&&<p role="alert" className="text-sm text-[#A61E4D]">{error}</p>}
 </section>;
}
