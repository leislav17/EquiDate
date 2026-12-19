import { useId } from 'react';
import { useCompetitionLabels, CompactLabel } from '../CompetitionLabels';
import { maxExtraRosterCategories, rosterCategoryLabels, type RosterCategories } from '../../utils/rosterCategories';
import { rosterButton, rosterInput } from './RosterControls';

const choices = ['Primera', 'Segunda', 'Tercera', 'Tercera Mayor', 'Tercera Menor', 'Amateur', 'Iniciados', 'Iniciados Mayor', 'Iniciados Menor', 'Escuela', 'Escuela Mayor', 'Escuela Menor', 'Pony', 'Children', 'Prejunior', 'Junior', 'U25', 'Libre'];

export function RosterCategoryFields({value,onChange,disabled}:{
  value:RosterCategories; onChange:(next:RosterCategories)=>void; disabled?:boolean;
}){
 const {categoryRows}=useCompetitionLabels();
 const id=useId();
 const extras=value.extra_categories??[];
 return <fieldset className="space-y-2 rounded-lg border border-neutral-200 p-3" disabled={disabled}>
  <legend className="px-1 font-semibold">Categorías del jinete</legend>
  <datalist id={id}>{[...new Set([...categoryRows.map(c=>c.name),...choices])].map(c=><option key={c} value={c}/>)}</datalist>
  <label className="block">Categoría principal<input className={rosterInput} list={id} maxLength={100} value={value.category??''}
   onChange={e=>onChange({...value,category:e.target.value})}/></label>
  {extras.map((c,i)=><div key={i} className="flex items-end gap-2">
   <label className="block min-w-0 flex-1">Categoría adicional {i+1}<input className={rosterInput} list={id} maxLength={100} value={c}
    onChange={e=>onChange({...value,extra_categories:extras.map((current,j)=>i===j?e.target.value:current)})}/></label>
   <button type="button" className={rosterButton} aria-label={'Quitar categoría adicional '+(i+1)} onClick={()=>onChange({...value,extra_categories:extras.filter((_,j)=>i!==j)})}>Quitar</button>
  </div>)}
  <button type="button" className={rosterButton} disabled={extras.length>=maxExtraRosterCategories||extras.some(c=>!c.trim())}
   onClick={()=>onChange({...value,extra_categories:[...extras,'']})}>+ Agregar categoría</button>
 </fieldset>;
}

export function RosterCategoryLabels({row}:{row:RosterCategories}){
 const {category}=useCompetitionLabels();
 return <>{rosterCategoryLabels(row,category).map((label,i)=><span key={label.name}>{i>0?' / ':null}<CompactLabel label={label}/></span>)}</>;
}
