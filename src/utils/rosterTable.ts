export const rosterSortColumns={number:'N.º',name:'Nombre',club:'Club',category:'Categoría',origin:'Origen'} as const;
export type RosterSortColumn=keyof typeof rosterSortColumns;
export type RosterSort={column:RosterSortColumn; direction:'ascending'|'descending'}|null;
export type FeaFilter='all'|'checked'|'unchecked';
export function nextRosterSort(current:RosterSort,column:RosterSortColumn):RosterSort {
  if(current?.column!==column)return {column,direction:'ascending'};
  return current.direction==='ascending'?{column,direction:'descending'}:null;
}
export function nextFeaFilter(filter:FeaFilter):FeaFilter {
  return filter==='all'?'checked':filter==='checked'?'unchecked':'all';
}
export function passesFeaFilter(filter:FeaFilter,verified:boolean):boolean {
  return filter==='all'||verified===(filter==='checked');
}
type SortableRosterRow={number:number; name:string;club:string|null;category:string|null;origin:string};
const collator=new Intl.Collator('es',{sensitivity:'base',numeric:true});
const compare=(a:string,b:string)=>collator.compare(a,b);
export function sortRosterTable<T extends SortableRosterRow>(rows:readonly T[], sort:RosterSort):T[] {
  const baseline=(a:T,b:T)=>a.number-b.number;
  if(!sort)return [...rows].sort(baseline);
  return [...rows].sort((a,b)=>{
    if(sort.column==='number')return sort.direction==='ascending'?a.number-b.number:b.number-a.number;
    const x=a[sort.column]?.trim()||'',y=b[sort.column]?.trim()||'';
    if(!x||!y){if(x!==y)return x?-1:1;return baseline(a,b);}
    return (sort.direction==='ascending'?compare(x,y):compare(y,x))||baseline(a,b);
  });
}

// The editor fetches one page at a time, so order in the database before ranging.
export function rosterEditorOrder(sort:RosterSort,kind:'rider'|'horse') {
  const column = !sort || sort.column==='origin' || (kind==='horse' && sort.column==='category') ? 'number' : sort.column;
  return [{column, ascending:column!==sort?.column || sort.direction==='ascending', nullsFirst:false},
    ...(column==='number' ? [] : [{column:'number' as const,ascending:true,nullsFirst:false}])];
}
