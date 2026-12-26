import { registryClub } from './registryClubs.ts';
import { competitionCategoryLabel } from './competitionCategories.ts';
import { normalizeRider } from './riders.ts';
import type { RegistryKind, RegistryListRow } from './registry.ts';
import { mainProfile, type Profile, type Seed } from './numberedRegistry.ts';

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
// The numbered registry preserves the FEA source record even when the
// surviving profile is renamed or another profile is selected during a merge.
// Check that provenance first; display fields are not an identity.
export function feaVerifiedRosterRoots(records:Profile[], reference:ReadonlyMap<string,Seed>, byNumber=new Map(records.map(r=>[r.number,r]))) {
  const roots=new Set<number>();
  const localKeys=new Map<string,Set<number>>();
  const feaKeys=new Map<string,number>();
  const typedKey=(row:MatchFields,kind:RegistryKind)=>{
    const key=matchKey(row,kind);
    return key ? kind+':'+key : null;
  };
  for(const r of records){
    const root=mainProfile(byNumber,r.number);
    if(!root || root.kind!==r.kind)continue;
    const raw=reference.get(r.source_key);
    if(r.source_key.startsWith('fea:') && raw?.kind===r.kind){
      // A source in the current FEA snapshot belongs to this root, independent
      // of its edited name, club or category, including through merge chains.
      roots.add(root.number);
      const rawKey=typedKey(raw,r.kind);
      if(rawKey)feaKeys.set(rawKey,(feaKeys.get(rawKey)??0)+1);
    }else{
      // Preserve the conservative exact-match indicator for not-yet-merged
      // local profiles. It is not a substitute for explicit provenance.
      const key=typedKey(r,r.kind);
      if(key){
        const numbers=localKeys.get(key)??new Set<number>();
        numbers.add(root.number);localKeys.set(key,numbers);
      }
    }
  }
  for(const [key,numbers] of localKeys)if(numbers.size===1&&feaKeys.get(key)===1)for(const n of numbers)roots.add(n);
  return roots;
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
