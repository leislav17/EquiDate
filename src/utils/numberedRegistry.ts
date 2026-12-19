import { registryClub } from './registryClubs.ts';
import { competitionCategoryLabel } from './competitionCategories.ts';
import { normalizeRider } from './riders.ts';
import type { RegistryKind } from './registry.ts';

export type RegistryFields = { name:string; club:string|null; category:string|null };
export type NumberedRosterFields = RegistryFields & { extra_categories?: string[] };
export type Profile = NumberedRosterFields & {
  number:number; kind:RegistryKind; source_key:string; merged_into:number|null;
  revision:string; edited:boolean;
};
export type Seed = RegistryFields & { kind:RegistryKind; source_key:string };
export type RejectedPair = { lo:number; hi:number };
export type StartRegistryLink = { position:number; kind:RegistryKind; profile:number };
export const rosterFields = ['name','club','category'] as const;
export const pairKey = (a:number,b:number) => [Math.min(a,b),Math.max(a,b)].join(':');
export const profileLabel = (row:Profile) => `#${row.number} · ${row.name}`;
export const rosterNormalize = (value:string|null|undefined) => normalizeRider(value ?? '');
export function mainProfile(rows:Map<number,Profile>, id:number):Profile|undefined {
  const seen = new Set<number>();
  let row = rows.get(id);
  while (row?.merged_into != null && !seen.has(row.number)) { seen.add(row.number); row=rows.get(row.merged_into); }
  return row?.merged_into == null ? row : undefined;
}
function rotation(s:string) {
  const words=rosterNormalize(s).replace(/,/g,' ').split(/\s+/).filter(Boolean);
  return words.map((_,i)=>words.slice(i).concat(words.slice(0,i)).join(' ')).sort()[0] ?? '';
}
function nearName(a:string,b:string) {
  if(Math.min(a.length,b.length)<5 || Math.abs(a.length-b.length)>1 || a.split(' ').length!==b.split(' ').length)return false;
  let i=0,j=0,edits=0;
  while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue;}if(++edits>1)return false;if(a.length>=b.length)i++;if(b.length>=a.length)j++;}
  return edits+(a.length-i)+(b.length-j)<=1;
}
export function findProfiles(rows:Profile[], names:string[], kind:RegistryKind, exclude?:number, rejected=new Set<string>()) {
  const out = new Map<number,{profile:Profile;score:number}>();
  const byId = new Map(rows.map(r=>[r.number,r]));
  const searchNames=names.map(rosterNormalize).filter(Boolean);
  const wordSets=searchNames.map(n=>new Set(n.split(' ')));
  const rotations=names.map(rotation);
  for(const row of rows) {
    if(row.kind!==kind) continue;
    const root=mainProfile(byId,row.number);
    if(!root || root.number===exclude || (exclude!=null && rejected.has(pairKey(exclude,root.number)))) continue;
    const name=rosterNormalize(row.name);
    const words=name.split(' ');
    const score=searchNames.includes(name) ? 3 : (kind==='rider' && rotations.includes(rotation(row.name))) ? 2
      : (searchNames.some(term=>nearName(term,name)) || (words.length>=2 && wordSets.some(ws=>ws.size>=2 && words.filter(w=>w.length>=3 && ws.has(w)).length>=2))) ? 1 : 0;
    if(score>0 && score>(out.get(root.number)?.score ?? 0)) out.set(root.number,{profile:root,score});
  }
  return [...out.values()].sort((a,b)=>b.score-a.score || a.profile.name.localeCompare(b.profile.name,'es')).slice(0,12);
}
export function compareRegistryFields(a:RegistryFields,b:RegistryFields) {
  return rosterFields.filter(k=>k==='category' ? rosterNormalize(competitionCategoryLabel(a[k]))!==rosterNormalize(competitionCategoryLabel(b[k])) : k==='club' ? rosterNormalize(registryClub(a[k]).name)!==rosterNormalize(registryClub(b[k]).name) : rosterNormalize(a[k])!==rosterNormalize(b[k]));
}
