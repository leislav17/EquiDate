import type { RegistryKind } from './registry.ts';

export type RosterPublicationSource = 'start' | 'result';
export type RosterDisplayVersion = { source:RosterPublicationSource;version_id:string };
export type RosterDisplayName = RosterDisplayVersion & { position:number;kind:RegistryKind;name:string };
export type PublishedRiderProfile = { id:number;name:string;sources:string[] };
export type RosterPublicationProjection = { tracked:RosterDisplayVersion[];names:RosterDisplayName[];rider_profiles?:PublishedRiderProfile[] };
export type RosterPendingRow = RosterDisplayVersion & {
 position:number;kind:RegistryKind;imported_name:string;imported_club:string|null;
 imported_category:string|null;number:string;class_name:string;event_date:string;event_name:string;
};
export function projectPublishedRosterNames<T extends {id:string;entries:E[]},E extends {position:number;rider?:string;horse?:string}>(
 versions:T[],names:RosterDisplayName[],source:RosterPublicationSource,
):T[] {
 const byVersion=new Map<string,Map<number,Partial<Record<RegistryKind,string>>>>();
 for(const row of names) {
  if(row.source!==source)continue;
  const positions=byVersion.get(row.version_id)??new Map();
  const fields=positions.get(row.position)??{};
  fields[row.kind]=row.name;
  positions.set(row.position,fields);
  byVersion.set(row.version_id,positions);
 }
 return versions.map(version=>{
  const positions=byVersion.get(version.id);
  return positions ? {...version,entries:version.entries.map(entry=>{
   const fields=positions.get(entry.position);
   return fields ? {...entry,...fields} : entry;
  })} : version;
 });
}
