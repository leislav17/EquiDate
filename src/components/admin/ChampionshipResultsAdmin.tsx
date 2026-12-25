import {calculateWorldCup,emptyWorldCupMark,type WorldCupMark} from '../../utils/worldCupChampionship';
import { ChampionshipTieBreakAdmin } from './ChampionshipTieBreakAdmin';
import { tieRuleOptions, type ChampionshipTieRule, tiePairKey } from '../../utils/championshipTieBreak';
import { championshipScoringLabels, championshipPlacementPoints, type ChampionshipScoringMode } from '../../utils/championshipScoring';
import { SummerChampionshipAdmin } from './SummerChampionshipAdmin';
import { SUMMER_EVENT_ID } from '../../utils/summerChampionship';
import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { compareChampionships } from '../../utils/championshipOrder';

type Entry = { position: number; rider: string; horse: string; club?: string | null };
type Result = { id: string; title: string; category: string; height_label: string | null; published: boolean; entries: Entry[]; updated_at: string; tie_break_rule:ChampionshipTieRule; scoring_mode:ChampionshipScoringMode|null; initial_participants:number|null; world_cup_marks:Record<string,WorldCupMark> };
type DraftEntry = Omit<Entry,'position'> & { key: number; position: string };
type Draft = { title: string; category: string; height: string; entries: DraftEntry[]; tieBreakRule:ChampionshipTieRule; scoringMode:ChampionshipScoringMode|''; initialParticipants:string; worldCupMarks:Record<string,WorldCupMark> };
const fields = 'id,title,category,height_label,published,entries,updated_at,tie_break_rule,scoring_mode,initial_participants,world_cup_marks';
const input = 'w-full min-h-10 rounded-lg border border-neutral-300 bg-white px-2 text-sm';
const button = 'inline-flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm font-bold text-[#123E59] disabled:opacity-50';
const primary = 'inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#123E59] px-3 text-sm font-bold text-white disabled:opacity-50';
const card = 'space-y-3 rounded-2xl border border-neutral-200 bg-white p-4';
const blank = (): Draft => ({ title:'',category:'',height:'',entries:[],tieBreakRule:'shared',scoringMode:'',initialParticipants:'',worldCupMarks:{} });
const positionLabel = (position: string) => ({'1':'Campeón','2':'Subcampeón','3':'Tercero'})[position] ?? (position ? position+'°' : 'Puesto');

export function ChampionshipResultsAdmin({eventId,onDirtyChange,onBusyChange}:{
  eventId:string; onDirtyChange:(value:boolean)=>void; onBusyChange:(value:boolean)=>void;
}) {
  const [results,setResults] = useState<Result[]>([]);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [tieBusy,setTieBusy]=useState(false);
  const [editing,setEditing] = useState<Result|'new'|null>(null);
  const [draft,setDraft] = useState<Draft>(blank);
  const [paste,setPaste] = useState('');
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const uid = useRef(0), writing = useRef(false);
  useEffect(()=>{
    const stop = new AbortController();
    void supabase.from('championship_results').select(fields).eq('event_id',eventId).order('title')
      .abortSignal(stop.signal).then(({data,error})=>{
        if(stop.signal.aborted)return;
        if(error)setError('No se pudieron cargar los campeonatos.');
        else setResults((data as Result[]).sort(compareChampionships));
        setLoading(false);
      });
    return ()=>stop.abort();
  },[eventId]);

  function open(result: Result|'new'|null) {
    setEditing(result); setError('');setMessage('');setPaste('');
    setDraft(!result||result==='new' ? blank() : {
      title:result.title,category:result.category,height:result.height_label??'',tieBreakRule:result.tie_break_rule??'shared',scoringMode:result.scoring_mode??'',initialParticipants:result.initial_participants==null?'':String(result.initial_participants),
      worldCupMarks:result.world_cup_marks??{},
      entries:result.entries.map(row=>({...row,key:++uid.current,position:String(row.position)})),
    });
    onDirtyChange(false);
  }
  function edit(change: Partial<Draft>) {setDraft(prev=>({...prev,...change}));onDirtyChange(true);}
  function updateEntry(key:number, patch:Partial<DraftEntry>) {
    edit({entries:draft.entries.map(row=>row.key===key?{...row,...patch}:row)});
  }
  function importRows() {
    setError('');
    const rows = paste.trim().split(/\r?\n/).filter(Boolean).map(line=>line.split('\t').map(value=>value.trim()));
    const data = /^puesto$/i.test(rows[0]?.[0]??'')?rows.slice(1):rows;
    if(!data.length||data.some(row=>row.length<3||row.length>4||!/^\d+$/.test(row[0])||!row[1]||!row[2])){
      setError('Pegá las columnas Puesto, Jinete, Caballo y, si lo tenés, Club, separadas por tabulaciones.');
      return;
    }
    edit({entries:[...draft.entries,...data.map(([position,rider,horse,club])=>({key:++uid.current,position,rider,horse,club:club||null}))]});
    setPaste('');
  }
  async function save(published:boolean) {
    if(!editing||writing.current)return;
    setError('');setMessage('');
    const title=draft.title.trim(),category=draft.category.trim(),height_label=draft.height.trim()||null;
    if(!title||!category){setError('Completá el nombre del campeonato y la categoría.');return;}
    const initial_participants=(draft.scoringMode==='participants'||draft.scoringMode==='world_cup')?Number(draft.initialParticipants):null;
    if(initial_participants!==null&&(!Number.isInteger(initial_participants)||initial_participants<1||initial_participants>1000)){setError('Ingresá la cantidad inicial de participantes del campeonato.');return;}
    const entries=draft.entries.map(({position,rider,horse,club})=>({position:Number(position),rider:rider.trim(),horse:horse.trim(),club:club?.trim()||null})).sort((a,b)=>a.position-b.position);
    if(entries.some(row=>!Number.isSafeInteger(row.position)||row.position<1||row.position>9999||!row.rider||!row.horse)){
      setError('Cada fila necesita un puesto válido, un jinete y un caballo.');return;
    }
    if(published&&!entries.length){setError('Agregá al menos un binomio antes de publicar.');return;}
    writing.current=true;setBusy(true);onBusyChange(true);
    try {
      const values={title,category,height_label,entries,published,tie_break_rule:draft.tieBreakRule,scoring_mode:draft.scoringMode||null,initial_participants,world_cup_marks:draft.scoringMode==='world_cup'?Object.fromEntries(draft.entries.map(r=>[tiePairKey(r),draft.worldCupMarks[tiePairKey(r)]??emptyWorldCupMark()])):{}};
      const query = editing==='new'
        ?supabase.from('championship_results').insert({...values,event_id:eventId})
        :supabase.from('championship_results').update(values).eq('id',editing.id).eq('event_id',eventId).eq('updated_at',editing.updated_at);
      const {data,error}=await query.select(fields).maybeSingle();
      if(error||!data)throw Error();
      const saved = data as Result;
      setResults(previous=>[...previous.filter(row=>row.id!==saved.id),saved].sort(compareChampionships));
      open(saved);
      setMessage(published?'Clasificación publicada.':editing!=='new'&&editing.published?'Clasificación retirada de la vista pública.':'Borrador guardado.');
    } catch {
      setError('No se pudo guardar. Si otra persona editó este campeonato, recargá los datos antes de intentar de nuevo.');
    } finally {writing.current=false;setBusy(false);onBusyChange(false);}
  }

  const worldCup=draft.scoringMode==='world_cup'?calculateWorldCup(draft.entries.map(r=>draft.worldCupMarks[tiePairKey(r)]??emptyWorldCupMark()),Number(draft.initialParticipants)):null;
  return <section className="space-y-4" aria-label="Campeonatos oficiales">
    {eventId===SUMMER_EVENT_ID&&<SummerChampionshipAdmin/>}
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="font-display text-2xl font-bold text-[#123E59]">Campeonatos</h2>
      <p className="text-sm text-neutral-600">Cargá la clasificación oficial tal como la recibís. Gestioná la clasificación y, si corresponde, el desempate adicional del campeonato. Los modos de puntuación identifican las reglas del concurso.</p></div>
      {!editing&&<button className={primary} type="button" disabled={loading} onClick={()=>open('new')}><Plus size={17}/> Nuevo campeonato</button>}
    </div>
    {loading&&<p role="status">Cargando campeonatos…</p>}
    {!loading&&!editing&&(!results.length ? <p className={card}>Todavía no hay campeonatos cargados.</p> : <ul className="space-y-2">{results.map(row=>
      <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white p-3">
        <div><strong className="text-[#123E59]">{row.title}</strong><p className="text-sm text-neutral-600">{[row.category,row.height_label,row.published?'Publicado':'Borrador'].filter(Boolean).join(' · ')}</p></div>
        <button className={button} type="button" onClick={()=>open(row)}>Editar <span className="sr-only">{row.title}</span></button>
      </li>)}</ul>)}
    {editing&&<div className={card} aria-label="Editar clasificación de campeonato">
      <fieldset disabled={busy||tieBusy} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-bold text-[#123E59]">Nombre del campeonato<input className={input} maxLength={160} value={draft.title} onChange={e=>edit({title:e.target.value})} placeholder="Nacional"/></label>
          <label className="text-sm font-bold text-[#123E59]">Categoría<input className={input} maxLength={100} value={draft.category} onChange={e=>edit({category:e.target.value})} placeholder="Primera"/></label>
          <label className="text-sm font-bold text-[#123E59]">Altura (opcional)<input className={input} maxLength={40} value={draft.height} onChange={e=>edit({height:e.target.value})} placeholder="1,50 m"/></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-bold text-[#123E59]">Sistema de campeonato<select className={input} value={draft.scoringMode} onChange={e=>edit({scoringMode:e.target.value as Draft['scoringMode'],...(e.target.value==='world_cup'?{tieBreakRule:'additional' as const}:{})})}><option value="">Sin cálculo automático</option>{Object.entries(championshipScoringLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
          <label className="text-sm font-bold text-[#123E59]">En caso de empate<select className={input} value={draft.tieBreakRule} onChange={e=>edit({tieBreakRule:e.target.value as ChampionshipTieRule})}>{Object.entries(tieRuleOptions).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        </div>
        {(draft.scoringMode==='participants'||draft.scoringMode==='world_cup')&&<label className="block text-sm font-bold text-[#123E59]">Cantidad inicial de participantes<input className={input} type="number" min="1" max="1000" value={draft.initialParticipants} onChange={e=>edit({initialParticipants:e.target.value})}/><span className="block font-normal text-xs text-neutral-600">Base fija durante todo el campeonato, aunque disminuya la participación. {Number(draft.initialParticipants)>0&&[1,2,3].map(rank=>championshipPlacementPoints(rank,'participants',Number(draft.initialParticipants))).filter(n=>n!=null).join(' · ')}</span></label>}
        <h3 className="font-bold text-[#123E59]">Clasificación del campeonato</h3>
        {draft.entries.map((row,index)=><div key={row.key} className="grid grid-cols-2 gap-2 rounded-lg bg-neutral-50 p-2 sm:grid-cols-[5.5rem_1fr_1fr_1fr_2.5rem]">
          <label className="text-xs font-bold text-[#123E59]">{positionLabel(row.position)}<input aria-label={'Puesto de la fila '+(index+1)} className={input} type="number" min="1" max="9999" value={row.position} onChange={e=>updateEntry(row.key,{position:e.target.value})}/></label>
          <label className="text-xs font-bold text-[#123E59]">Jinete<input className={input} maxLength={160} value={row.rider} onChange={e=>updateEntry(row.key,{rider:e.target.value})}/></label>
          <label className="text-xs font-bold text-[#123E59]">Caballo<input className={input} maxLength={160} value={row.horse} onChange={e=>updateEntry(row.key,{horse:e.target.value})}/></label>
          <label className="text-xs font-bold text-[#123E59]">Club (opcional)<input className={input} maxLength={160} value={row.club??''} onChange={e=>updateEntry(row.key,{club:e.target.value})}/></label>
          <button className="self-end inline-flex size-10 items-center justify-center rounded-lg text-[#A61E4D]" type="button" aria-label={'Quitar fila '+(index+1)} onClick={()=>edit({entries:draft.entries.filter(item=>item.key!==row.key)})}><Trash2 size={16}/></button>
        </div>)}
        <button className={button} type="button" onClick={()=>edit({entries:[...draft.entries,{key:++uid.current,position:String(Math.max(0,...draft.entries.map(row=>Number(row.position)||0))+1),rider:'',horse:'',club:null}]})}><Plus size={16}/> Agregar binomio</button>
        {worldCup&&<div className="space-y-2 rounded-xl border border-neutral-200 p-3">
          <h3 className="font-bold text-[#123E59]">World Cup · Cálculo de la final</h3>
          <p className="text-xs text-neutral-600">Ingresá los puestos de las primeras dos pruebas de todos los participantes iniciales (E, RET o NSP si corresponde). Los empates promedian los puntos y redondean al entero más cercano. Al completar ambas, se convierte la diferencia con el líder a faltas (×0,5, redondeo hacia abajo). En la tercera prueba se suman R1 y R2. Si empatan por el primer puesto, se define con el desempate adicional.</p>
          {!worldCup.qualifiersConfirmed&&<p className="text-xs font-bold text-[#A61E4D]">Para confirmar el arrastre, completá los {draft.initialParticipants||'N'} binomios y ambas clasificaciones, con sus puestos correctos.</p>}
          {draft.entries.map((r,i)=>{
            const pair=tiePairKey(r),mark=draft.worldCupMarks[pair]??emptyWorldCupMark(),line=worldCup.lines[i];
            const update=(field:keyof WorldCupMark,value:string)=>edit({worldCupMarks:{...draft.worldCupMarks,[pair]:{...mark,[field]:value}}});
            const labels:[keyof WorldCupMark,string][]=[['first','Puesto P1'],['second','Puesto P2'],['round1','Faltas R1'],['round2','Faltas R2'],['time2','Tiempo R2']];
            return <div key={r.key} className="rounded-lg bg-neutral-50 p-2 space-y-2">
              <p className="text-sm font-bold text-[#123E59]">{r.rider||'Jinete'} · {r.horse||'Caballo'}</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{labels.map(([field,label])=><label key={field} className="text-xs font-bold text-[#123E59]">{label}<input className={input} maxLength={12} inputMode={field==='first'||field==='second'?'text':'decimal'} value={mark[field]} onChange={e=>update(field,e.target.value.toUpperCase())}/></label>)}</div>
              <p className="text-xs text-[#123E59]">P1: {line.first??'–'} · P2: {line.second??'–'} · Puntos: {line.points??'–'} · Arrastre: {line.carry??'–'} · Total: <strong>{line.total??'–'}</strong>{line.position!==null&&<> · Clasificación finalistas: {line.position}°</>}</p>
            </div>;
          })}
          {worldCup.tiedForFirst&&<p className="text-sm font-bold text-[#A61E4D]">Empate por el campeonato: corresponde preparar el desempate adicional al guardar.</p>}
          <button type="button" className={button} disabled={!worldCup.qualifiersConfirmed||!worldCup.finished.length} onClick={()=>{
            const positions=new Map(worldCup.finished.map(r=>[r.i,String(r.position)]));
            edit({entries:draft.entries.map((r,i)=>positions.has(i)?{...r,position:positions.get(i)!}:r),tieBreakRule:worldCup.tiedForFirst?'additional':draft.tieBreakRule});
            setMessage('Puestos de finalistas aplicados al borrador. Revisá la clasificación oficial de los demás binomios antes de publicar.');
          }}>Aplicar puestos de finalistas</button>
          <p className="text-xs text-neutral-600">Solo calcula los puestos de quienes completaron ambas vueltas finales. Los demás puestos y los cortes de clasificación se confirman con el resultado oficial. La vinculación automática de pruebas aún no está disponible.</p>
        </div>}
        <details className="text-sm"><summary className="cursor-pointer font-bold text-[#123E59]">Pegar desde una planilla</summary>
          <label className="mt-2 block">Columnas: Puesto, Jinete, Caballo, Club (opcional).
            <textarea className={input+' block min-h-20 p-2'} value={paste} onChange={e=>setPaste(e.target.value)}/>
          </label><button className={button} disabled={!paste.trim()} type="button" onClick={importRows}>Agregar filas pegadas</button>
        </details>
        <div className="flex flex-wrap gap-2">
          <button className={button} type="button" onClick={()=>open(null)}>Volver al listado</button>
          {(editing==='new'||!editing.published)&&<button className={button} type="button" onClick={()=>void save(false)}>Guardar borrador</button>}
          <button className={primary} type="button" onClick={()=>void save(true)}>{editing!=='new'&&editing.published?'Guardar cambios publicados':'Publicar clasificación'}</button>
          {editing!=='new'&&editing.published&&<button className={button} type="button" onClick={()=>void save(false)}>Retirar de la vista pública</button>}
        </div>
      </fieldset>
      {draft.tieBreakRule==='additional'&&(editing==='new'||editing.tie_break_rule!=='additional'?<p className="text-sm text-neutral-600">Guardá el campeonato como borrador para preparar el desempate.</p>:<ChampionshipTieBreakAdmin key={editing.id} championship={editing} onBusyChange={value=>{setTieBusy(value);onBusyChange(value);}} onApply={entries=>{const old=editing.entries;const changes=new Map(entries.filter(r=>old.some(o=>tiePairKey(o)===tiePairKey(r)&&o.position!==r.position)).map(r=>[tiePairKey(r),String(r.position)]));edit({entries:draft.entries.map(r=>changes.has(tiePairKey(r))?{...r,position:changes.get(tiePairKey(r))!}:r)});}}/>)}
    </div>}
    {error&&<p className="text-sm text-red-700" role="alert">{error}</p>}
    {message&&<p className="text-sm text-green-700" role="status">{message}</p>}
  </section>;
}
