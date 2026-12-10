import { registryClub } from './registryClubs.ts';
import { competitionCategoryLabel } from './competitionCategories.ts';
import { normalizeRider } from './riders.ts';
import type { RegistryKind, RegistryListRow } from './registry.ts';

export type FeaEntry = { ordinal:number; name:string; discipline:string; club:string|null; category:string|null };
export type UnifiedRegistryRow =
  | (RegistryListRow & { feaVerified:boolean; discipline?:string })
  | (FeaEntry & {type:'fea'; feaVerified:true});

type MatchFields = {name:string; club:string|null; category:string|null};
function riderNameKey(name:string) {
  const words=normalizeRider(name.replace(/,/g,' ')).split(' ');
  // Compare rotations only: family names can come before given names, but
  // arbitrary permutations can represent different people.
  let key=words.join(' ');
  for(let i=1;i<words.length;i++) {
    const candidate=[...words.slice(i),...words.slice(0,i)].join(' ');
    if(candidate<key)key=candidate;
  }
  return key;
}
export function matchKey(row:MatchFields,kind:RegistryKind) {
  const name=kind==='rider' ? riderNameKey(row.name) : normalizeRider(row.name);
  const club=normalizeRider(registryClub(row.club).name);
  const category=normalizeRider(competitionCategoryLabel(row.category));
  // A name alone isn't enough, especially for horses with the same name.
  return name && (club || category) ? JSON.stringify([name,club,category]) : null;
}
function counts<T extends MatchFields>(rows:T[],kind:RegistryKind) {
  const map=new Map<string,T[]>();
  for(const row of rows) {
    const key=matchKey(row,kind);
    if(!key)continue;
    const group=map.get(key);
    if(group)group.push(row);
    else map.set(key,[row]);
  }
  return map;
}

export function unifiedRegistry(local:RegistryListRow[], fea:FeaEntry[], kind:RegistryKind='rider'): UnifiedRegistryRow[] {
  // The club and category in competition results describe the binomio, not
  // necessarily the horse's own registration with the FEA.
  const comparable=(row:RegistryListRow):MatchFields => kind==='horse'
    ? {name:row.name,club:row.resultClub?null:row.club,category:row.resultCategory?null:row.category}
    : row;
  const localKeys=counts(local.map(comparable),kind);
  const feaKeys=counts(fea,kind);
  const covered=new Set<number>();
  const rows:UnifiedRegistryRow[]=local.map(row=>{
    const key=matchKey(comparable(row),kind);
    const matches=key ? feaKeys.get(key) : undefined;
    const match=key && matches?.length===1 && localKeys.get(key)?.length===1 ? matches[0] : undefined;
    if(match)covered.add(match.ordinal);
    return {...row,feaVerified:!!match,discipline:match?.discipline};
  });
  for(const row of fea) if(!covered.has(row.ordinal))rows.push({...row,type:'fea',feaVerified:true});
  return rows.sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'}));
}

export function filterUnifiedRegistry(rows:UnifiedRegistryRow[],query:string,unverifiedOnly:boolean) {
  const tokens=normalizeRider(query).split(' ').filter(Boolean);
  return rows.filter(row=>{
    if(unverifiedOnly && row.feaVerified)return false;
    const searchable=normalizeRider([row.name,row.club,row.category,competitionCategoryLabel(row.category),row.discipline].filter(Boolean).join(' '));
    return tokens.every(token=>searchable.includes(token));
  });
}
