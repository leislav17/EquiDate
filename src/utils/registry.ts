import { registryClub } from './registryClubs.ts';
import { competitionCategoryLabel } from './competitionCategories.ts';
import { normalizeRider, type RiderCandidate, type RiderRecord } from './riders.ts';

export type RegistryKind = 'rider' | 'horse';
export interface RegistryRecord {
  id: string;
  kind: RegistryKind;
  name: string;
  club: string | null;
  category: string | null;
  equidate_key: string | null;
  revision: string;
}
type ResultFact = { value: string; date: string };
export interface RegistrySuggestion { key: string; name: string; ambiguous: boolean; resultClub?: ResultFact; resultCategory?: ResultFact }

function latestResultFact(records: RiderRecord[], dates: ReadonlyMap<string,string>, field: 'club'|'category'): ResultFact|undefined {
  let latest = '';
  const values = new Map<string,string>();
  for (const record of records) {
    const date = dates.get(record.classId);
    const value = record.row[field]?.trim();
    if (record.kind !== 'result' || !date || !value || /^(?:[-–—?.]+|s\/?d|sin (?:club|categor[ií]a|datos)|no informad[oa])$/i.test(value) || date < latest) continue;
    if (date > latest) { latest=date; values.clear(); }
    const key = normalizeRider(field==='category' ? competitionCategoryLabel(value) : registryClub(value).name);
    if (!values.has(key) || value.localeCompare(values.get(key)!, 'es') < 0) values.set(key,value);
  }
  if (values.size !== 1) return undefined;
  return { value: values.values().next().value!, date:latest };
}

export function registryCandidates(directory: RiderCandidate[], kind: RegistryKind, dates: ReadonlyMap<string,string> = new Map()): RegistrySuggestion[] {
  if (kind === 'rider') return directory.map(r => ({ key: r.id, name: r.name, ambiguous: false,
    resultClub: latestResultFact(r.records,dates,'club'), resultCategory: latestResultFact(r.records,dates,'category') }));

  const horses = new Map<string, { variants:Set<string>; records:RiderRecord[] }>();
  const addHorse = (name:string) => {
    const key=normalizeRider(name);
    if (!key || /^(?:[-–—?.]+|s\/?d|sin (?:caballo|datos)|no informado)$/.test(key)) return;
    let group=horses.get(key);
    if (!group) {group={variants:new Set(),records:[]};horses.set(key,group);}
    group.variants.add(name.trim());
    return group;
  };
  for (const rider of directory) {
    for (const name of rider.horses) addHorse(name);
    for (const record of rider.records) {
      if (record.kind==='result' && record.row.horse) addHorse(record.row.horse)?.records.push(record);
    }
  }
  return [...horses].map(([key, {variants, records}]) => ({
    key:'name:'+key, name:[...variants].sort((a,b)=>a.localeCompare(b,'es'))[0], ambiguous:true,
    resultClub:latestResultFact(records,dates,'club'), resultCategory:latestResultFact(records,dates,'category'),
  }))
    .sort((a,b) => a.name.localeCompare(b.name, 'es'));
}

export function registryExactNames<T extends {name: string}>(records: T[], name: string): T[] {
  const key = normalizeRider(name);
  return key ? records.filter(r => normalizeRider(r.name) === key) : [];
}

type RegistryDisplay = { name: string; club: string | null; category: string | null; resultClub?: ResultFact; resultCategory?: ResultFact };
export type RegistryListRow = RegistryDisplay & (
  | { type: 'saved'; record: RegistryRecord }
  | { type: 'contest'; candidate: RegistrySuggestion });

/** Contest records remain suggestions until explicitly incorporated.
 * Only an existing identity link suppresses a contest row; names can be homonyms.
 */
export function filterRegistryList(records: RegistryRecord[], candidates: RegistrySuggestion[], query: string): RegistryListRow[] {
  const linked = new Set(records.map(r => r.equidate_key));
  const byKey = new Map(candidates.map(c => [c.key,c]));
  const tokens = normalizeRider(query).split(' ').filter(Boolean);
  const matches = (fields: (string | null)[]) => {
    const haystack = normalizeRider(fields.filter(Boolean).join(' '));
    return tokens.every(token => haystack.includes(token));
  };
  const fields = (r: Pick<RegistryRecord,'club'|'category'>|null, c?: RegistrySuggestion) => {
    const resultClub = r?.club?.trim() ? undefined : c?.resultClub;
    const resultCategory = r?.category?.trim() ? undefined : c?.resultCategory;
    return { club: r?.club?.trim() || resultClub?.value || null, category: r?.category?.trim() || resultCategory?.value || null, resultClub, resultCategory };
  };
  const rows: RegistryListRow[] = records.map(record => ({
    type:'saved',name:record.name,record,...fields(record,byKey.get(record.equidate_key ?? '')),
  }));
  for (const candidate of candidates) {
    if (!linked.has(candidate.key)) rows.push({type:'contest',name:candidate.name,candidate,...fields(null,candidate)});
  }
  return rows.filter(row => matches([row.name,row.club,row.category])).sort((a,b) => a.name.localeCompare(b.name,'es',{sensitivity:'base'}));
}
