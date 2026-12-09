import { normalizeRider, type RiderCandidate } from './riders.ts';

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
export interface RegistrySuggestion { key: string; name: string; ambiguous: boolean }

export function registryCandidates(directory: RiderCandidate[], kind: RegistryKind): RegistrySuggestion[] {
  if (kind === 'rider') return directory.map(r => ({ key: r.id, name: r.name, ambiguous: false }));
  const horses = new Map<string, Set<string>>();
  for (const rider of directory) for (const name of rider.horses) {
    const key = normalizeRider(name);
    if (!key || /^(?:[-–—?.]+|s\/?d|sin (?:caballo|datos)|no informado)$/.test(key)) continue;
    if (!horses.has(key)) horses.set(key, new Set());
    horses.get(key)!.add(name.trim());
  }
  return [...horses].map(([key, variants]) => ({ key: 'name:' + key, name: [...variants].sort((a,b) => a.localeCompare(b,'es'))[0], ambiguous: true }))
    .sort((a,b) => a.name.localeCompare(b.name, 'es'));
}

export function registryExactNames<T extends {name: string}>(records: T[], name: string): T[] {
  const key = normalizeRider(name);
  return key ? records.filter(r => normalizeRider(r.name) === key) : [];
}

export type RegistryListRow =
  | { type: 'saved'; name: string; record: RegistryRecord }
  | { type: 'contest'; name: string; candidate: RegistrySuggestion };

/** Contest records remain suggestions until explicitly incorporated.
 * Only an existing identity link suppresses a contest row; names can be homonyms.
 */
export function filterRegistryList(records: RegistryRecord[], candidates: RegistrySuggestion[], query: string): RegistryListRow[] {
  const linked = new Set(records.map(r => r.equidate_key));
  const tokens = normalizeRider(query).split(' ').filter(Boolean);
  const matches = (fields: (string | null)[]) => {
    const haystack = normalizeRider(fields.filter(Boolean).join(' '));
    return tokens.every(token => haystack.includes(token));
  };
  const rows: RegistryListRow[] = records.filter(r => matches([r.name,r.club,r.category]))
    .map(record => ({type:'saved',name:record.name,record}));
  for (const candidate of candidates) {
    if (!linked.has(candidate.key) && matches([candidate.name])) rows.push({type:'contest',name:candidate.name,candidate});
  }
  return rows.sort((a,b) => a.name.localeCompare(b.name,'es',{sensitivity:'base'}));
}
