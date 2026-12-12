/** Keep the original position as identity; live order is a separate sequence. */
export function orderLiveEntries<T extends {position:number}>(entries:T[], order?:number[]|null):T[] {
  const index = new Map((order || []).map((position,i)=>[position,i]));
  return [...entries].sort((a,b)=>(index.get(a.position) ?? Number.MAX_SAFE_INTEGER)-(index.get(b.position) ?? Number.MAX_SAFE_INTEGER) || a.position-b.position);
}

export function moveLivePosition<T extends string | number>(order:T[], from:T, to:T):T[] {
  const source=order.indexOf(from), target=order.indexOf(to);
  if(source<0 || target<0 || source===target)return order;
  const result=[...order]; result.splice(source,1); result.splice(target,0,from); return result;
}

/** Keep stable row identities while merging new rows into the saved live sequence. */
export function combinedLiveKeys(positions:number[], manualIds:string[], saved:string[]|null|undefined):string[] {
  const available=[...positions.map(position=>`p:${position}`),...manualIds.map(id=>`m:${id}`)];
  const valid=new Set(available);
  const result:string[]=[];
  for(const key of [...(saved ?? []),...available]) if(valid.has(key) && !result.includes(key)) result.push(key);
  return result;
}


/** Preserve manual precedence among surviving qualifiers; insert new ones near their natural neighbors. */
export function mergeSecondRoundOrder<T extends {key:string}>(natural:T[], saved:readonly string[] | null | undefined):T[] {
  if (!saved?.length) return natural;
  const byKey=new Map(natural.map(row=>[row.key,row]));
  const keys=[...new Set(saved)].filter(key=>byKey.has(key));
  if (!keys.length) return natural;
  for(let i=0;i<natural.length;i++){
    const key=natural[i].key;
    if(keys.includes(key))continue;
    const anchor=natural.slice(i+1).find(row=>keys.includes(row.key));
    if(anchor)keys.splice(keys.indexOf(anchor.key),0,key);
    else keys.push(key);
  }
  return keys.map(key=>byKey.get(key)!);
}
