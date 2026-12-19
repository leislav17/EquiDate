import { readBoundedImportSheet } from './liveEntryImport.ts';

export type FirstRoundImportRow = {key:string;label:string|null;rider:string;horse:string};
type SecondRoundImportRow = {position:number;row:FirstRoundImportRow};
const columns = ['Orden R2','Orden R1','Jinete','Caballo','Referencia (no editar)'] as const;
const maxRows=1000;
const cell=(v:unknown)=>typeof v==='string'||typeof v==='number'?String(v):'';
const headerKey=(value:unknown)=>cell(value).trim().toLowerCase();
const reference=(scope:string,key:string)=>`equidate-r2:${encodeURIComponent(scope)}:${encodeURIComponent(key)}`;
const formulaPrefix=/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/;
const safeText=(text:string)=>formulaPrefix.test(text)?"'"+text:text;
const quote=(text:string)=>'"'+safeText(text).replace(/"/g,'""')+'"';

export function buildDoubleRoundTemplate(scope:string,rows:readonly FirstRoundImportRow[]):string {
  if (rows.length>maxRows) throw new Error(`La plantilla admite hasta ${maxRows} binomios.`);
  const lines=rows.map(row=>['',row.label??'',row.rider,row.horse,reference(scope,row.key)].map(quote).join(';'));
  return '\ufeff'+[columns.join(';'),...lines].join('\r\n')+'\r\n';
}

const same=(actual:unknown,expected:string)=>{
  if(actual!=null&&typeof actual!=='string'&&typeof actual!=='number')return false;
  const text=cell(actual).trim();
  return text===expected.trim() || (formulaPrefix.test(expected) && text===safeText(expected).trim());
};

export async function readDoubleRoundImport(file:Pick<File,'name'|'size'|'arrayBuffer'>,scope:string,
  rows:readonly FirstRoundImportRow[],eligible:ReadonlySet<string>):Promise<SecondRoundImportRow[]> {
  const [header,...data]=await readBoundedImportSheet(file,maxRows);
  if (!columns.every((name,i)=>headerKey(header?.[i])===headerKey(name)) || header?.slice(5).some(v=>v!=null&&v!=='')) {
    throw new Error('Usá la plantilla de la segunda ronda y dejá sus encabezados sin cambios.');
  }
  const expected=new Map(rows.map(row=>[reference(scope,row.key),row]));
  const seen=new Set<string>();
  const order=new Set<number>();
  const selected:SecondRoundImportRow[]=[];
  for(const [index,cells] of data.entries()){
    if(cells.every(v=>v==null||v===''))continue;
    const line=index+2;
    const [input,label,rider,horse,ref]=cells;
    const stable=cell(ref).trim();
    const row=expected.get(stable);
    if(!row||seen.has(stable) || !same(label,row.label??'') || !same(rider,row.rider) || !same(horse,row.horse) || cells.slice(5).some(v=>v!=null&&v!=='')){
      throw new Error(`Fila ${line}: la plantilla no corresponde al orden actual, tiene un binomio repetido o se editaron sus datos. Descargala de nuevo y completá solo Orden R2.`);
    }
    seen.add(stable);
    if(input==null||cell(input).trim()===''&&(typeof input==='string'))continue;
    const text=cell(input).trim();
    const position=Number(text);
    if(!/^[0-9]+$/.test(text)||!Number.isSafeInteger(position)||position<1)throw new Error(`Fila ${line}: usá un número entero mayor a cero en Orden R2.`);
    if(order.has(position))throw new Error(`El puesto ${position} está repetido en Orden R2.`);
    if(!eligible.has(row.key))throw new Error(`Fila ${line}: el binomio no puede pasar a segunda ronda con el resultado actual.`);
    order.add(position);
    selected.push({position,row});
  }
  if(seen.size!==expected.size)throw new Error('La plantilla está incompleta o el orden cambió. Descargala de nuevo y dejá en blanco a quienes no pasan.');
  if(!selected.length)throw new Error('No hay puestos cargados en Orden R2.');
  selected.sort((a,b)=>a.position-b.position);
  if(selected.some((entry,i)=>entry.position!==i+1))throw new Error('Orden R2 debe empezar en 1 y ser consecutivo, sin saltos.');
  return selected;
}
