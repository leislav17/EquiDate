import { competitionCategoryLabel } from './competitionCategories.ts';
import { registryClub } from './registryClubs.ts';

export type DisplayRecord={name:string;code:string|null;aliases:string[]};
export type DisplayCatalog={clubs:DisplayRecord[];categories:DisplayRecord[]};
export type DisplayLabel={name:string;short:string};
const key=(value:string)=>
 value.toLocaleUpperCase('es-AR').normalize('NFD').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]/gu,'');
export { key as displayCatalogKey };
const abbreviations:Record<string,string>={
 PRIMERA:'1RA',SEGUNDA:'2DA',TERCERA:'3RA',TERCERAMAYOR:'3RA MY',TERCERAMENOR:'3RA MN',
 ESCUELA:'ESC',ESCUELAMAYOR:'ESC MY',ESCUELAMENOR:'ESC MN',
 INICIADOS:'INIC',INICIADOSMAYOR:'INIC MY',INICIADOSMENOR:'INIC MN',AMATEUR:'AMT',
};
function index(records:DisplayRecord[], fallback?:(name:string)=>string) {
 const direct=new Map<string,DisplayRecord[]>();
 const equivalents=new Map<string,DisplayRecord[]>();
 function add(target:Map<string,DisplayRecord[]>,name:string,r:DisplayRecord){
   if(!name)return;
   const found=target.get(name)??[];
   if(!found.includes(r))found.push(r);
   target.set(name,found);
 }
 for(const r of records){
   add(direct,key(r.name),r);
   for(const v of [r.name,r.code??'',...r.aliases]){
     add(equivalents,key(v),r);
     if(fallback) add(equivalents,key(fallback(v)),r);
   }
 }
 return (value:string)=>{
   const id=key(value);
   const exact=direct.get(id);
   if(exact?.length===1)return exact[0];
   const matches=equivalents.get(id);
   return matches?.length===1?matches[0]:undefined;
 };
}
export function makeDisplayCatalog(data?:DisplayCatalog|null){
 const findClub=index(data?.clubs??[]);
 const findCategory=index(data?.categories??[],competitionCategoryLabel);
 return {
  clubRows:data?.clubs??[],
  categoryRows:data?.categories??[],
  club(value?:string|null):DisplayLabel{
    const raw=value?.trim()??'';
    const known=findClub(raw);
    if(known)return {name:known.name,short:known.code||known.name};
    const prior=registryClub(raw);
    return {name:prior.name,short:prior.abbreviation||prior.name};
  },
  category(value?:string|null):DisplayLabel{
    const raw=value?.trim()??'';
    const fallback=competitionCategoryLabel(raw);
    const known=findCategory(raw)??findCategory(fallback);
    const name=known?.name??fallback;
    const short=abbreviations[key(fallback)]??abbreviations[key(name)]??(known?.code&&known.code.length<name.length?known.code:name);
    return {name,short};
  },
 };
}

/** Resolve catalog aliases before deduping displayed club names; keep unknown labels visible. */
export function distinctClubNames(values: readonly string[], catalog=makeDisplayCatalog()): string[] {
 const clubs = new Map<string,string>();
 for (const value of values) {
  const name = catalog.club(value).name;
  const id = key(name);
  if (id && !clubs.has(id)) clubs.set(id,name);
 }
 return [...clubs.values()];
}

/** OBS lower thirds always use compact labels, including an edited list of categories. */
export function compactCategoryList(value:string,catalog=makeDisplayCatalog()):string {
 return value.split(/\s*(?:[/·,;]|\s+y\s+)\s*/i).map(x=>catalog.category(x).short).filter(Boolean).join(' / ').toLocaleUpperCase('es-AR');
}
