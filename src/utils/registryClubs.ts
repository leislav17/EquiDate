export type ClubRef={name:string;abbreviation:string|null};
const known=[
 {name:'Club Hípico Americano',abbreviation:'CHAM',aliases:['C. H. Americano','C H Americano','CH Americano']},
 {name:'Club Hípico Argentino',abbreviation:'CHA',aliases:['C. H. Argentino','C H Argentino','CH Argentino']},
];
function clubKey(value:string) {
 return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[.\s]+/g,'');
}
const aliases=new Map(known.flatMap(c=>[c.name,c.abbreviation,...c.aliases].map(s=>[clubKey(s),c] as const)));
export function knownRegistryClub(value?:string|null):ClubRef|undefined {
 return aliases.get(clubKey(value??''));
}
export function registryClub(value?:string|null):ClubRef {
 return knownRegistryClub(value)??{name:value?.trim()??'',abbreviation:null};
}
export function registryClubSearch(value?:string|null):string {
 const club=registryClub(value);
 return [value,club.name,club.abbreviation].filter(Boolean).join(' ');
}
export function clubDirectory(values:Iterable<string|null|undefined>):ClubRef[] {
 const clubs=new Map(known.map(c=>[clubKey(c.name),{name:c.name,abbreviation:c.abbreviation} as ClubRef]));
 for(const value of values){
   const c=registryClub(value);
   if(!c.name||/^(?:[-–—?.]+|s\/?d|sin (?:club|datos)|no informado)$/i.test(c.name))continue;
   const key=clubKey(c.name);
   if(!clubs.has(key))clubs.set(key,c);
 }
 return [...clubs.values()].sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'}));
}
