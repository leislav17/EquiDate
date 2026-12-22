import { displayCatalogKey as key, type DisplayRecord } from './displayCatalog.ts';

export type ClubCatalogRow=DisplayRecord & {id:string;image_path?:string|null};
export type ClubDraft={id:string;name:string;code:string;aliases:string};
export const blankClubDraft:ClubDraft={id:'',name:'',code:'',aliases:''};

export function draftForClub(row:DisplayRecord & {id?:string}):ClubDraft{
 return {id:row.id??'',name:row.name,code:row.code??'',aliases:row.aliases.join('\n')};
}

export function makeClubCatalogPayload(draft:ClubDraft, original?:DisplayRecord):DisplayRecord{
 const name=draft.name.trim();
 const code=draft.code.trim().toLocaleUpperCase('es-AR')||null;
 if(!key(name)||name.length>200)throw new Error('Ingresá un nombre de club válido (hasta 200 caracteres).');
 if(code&&(!key(code)||code.length>24))throw new Error('La sigla debe tener hasta 24 caracteres.');
 const labels=[...draft.aliases.split(/[\n;]/),original?.name,original?.code];
 const seen=new Set([key(name),key(code??'')]);
 const aliases:string[]=[];
 for(const label of labels){
   const value=label?.trim();
   if(!value)continue;
   const id=key(value);
   if(!id||value.length>200)throw new Error('Cada variante debe ser un nombre o una sigla de hasta 200 caracteres.');
   if(!seen.has(id)){seen.add(id);aliases.push(value);}
 }
 if(aliases.length>50)throw new Error('Podés guardar hasta 50 variantes por club.');
 return {name,code,aliases};
}

export function clubCatalogOverlaps(payload:DisplayRecord, rows:readonly (DisplayRecord & {id?:string})[], ignored?:DisplayRecord){
 const values=new Set([payload.name,payload.code??'',...payload.aliases].map(key).filter(Boolean));
 return rows.filter(row=>row!==ignored&&[row.name,row.code??'',...row.aliases].some(value=>values.has(key(value))));
}

export function clubCatalogPayload(draft:ClubDraft, rows:ClubCatalogRow[], original?:DisplayRecord):DisplayRecord{
 const payload=makeClubCatalogPayload(draft,original);
 const [conflict]=clubCatalogOverlaps(payload,rows.filter(row=>row.id!==draft.id));
 if(conflict)throw new Error('Ese nombre, sigla o variante ya pertenece a '+conflict.name+'.');
 return payload;
}

export function clubCatalogMatches(row:DisplayRecord,query:string):boolean{
 const words=query.trim().split(/\s+/).map(key).filter(Boolean);
 const labels=[row.name,row.code??'',...row.aliases].map(key);
 return labels.some(label=>words.every(word=>label.includes(word)));
}

// PostgREST passes this filter as a PostgreSQL text[] literal. Quote every element.
export function clubAliasArrayLiteral(aliases: readonly string[]):string {
 return '{'+aliases.map(value=>'"'+value.split('\\').join('\\\\').split('"').join('\\"')+'"').join(',')+'}';
}
