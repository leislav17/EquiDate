import { parseLiveEntryLabel } from './liveEntryPosition.ts';

const columns = ['Orden de ingreso', 'Nombre y apellido', 'Caballo', 'Categoría', 'Club'] as const;
export const liveEntryImportTemplate = '\ufeff' + columns.join(';') + '\r\n';
export const liveEntryImportMax = 300;
const maxBytes = 2 * 1024 * 1024;
const headerAliases = [
  ['orden de ingreso', 'orden', 'numero', 'nro', 'n°'],
  ['nombre y apellido', 'jinete', 'nombre y apellido del jinete'],
  ['caballo', 'nombre del caballo'],
  ['categoria'],
  ['club'],
];
export type LiveImportRow = { entry_label:string; rider:string; horse:string; category:string; club:string };
const clean = (v:unknown) => typeof v==='string'||typeof v==='number' ? String(v).trim() : '';
const headerKey = (v:unknown) => clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');

export function validateLiveImport(values:unknown[][]): LiveImportRow[] {
  const header = values[0] ?? [];
  if (!headerAliases.every((names,i) => names.includes(headerKey(header[i]))) || header.slice(5).some(clean)) {
    throw new Error('Usá estos encabezados en la primera fila: ' + columns.join(' / ') + '.');
  }
  const rows:LiveImportRow[] = [];
  const seen = new Map<string,number>();
  for (const [index,cells] of values.slice(1).entries()) {
    if (cells.every(value => value === null || value === undefined || value === '')) continue;
    const line = index + 2;
    if (cells.slice(5).some(v => v != null && v !== '')) throw new Error(`Fila ${line}: hay datos fuera de las cinco columnas.`);
    if (cells.slice(0,5).some(v => v != null && typeof v !== 'string' && typeof v !== 'number')) {
      throw new Error(`Fila ${line}: usá texto o números en las celdas.`);
    }
    const [number,rider,horse,category,club=''] = cells.slice(0,5).map(clean);
    let entry_label:string|null;
    try { entry_label = parseLiveEntryLabel(number ?? ''); } catch { entry_label = null; }
    if (!entry_label) throw new Error(`Fila ${line}: el orden de ingreso no es válido.`);
    if (!rider || !horse || !category || [rider,horse,category].some(v=>v.length>160) || club.length>300) {
      throw new Error(`Fila ${line}: revisá el jinete, el caballo, la categoría y el club. Solo el club puede estar vacío.`);
    }
    if (seen.has(entry_label)) throw new Error(`El orden ${entry_label} está repetido en las filas ${seen.get(entry_label)} y ${line}. No se importó el archivo.`);
    seen.set(entry_label,line);
    rows.push({entry_label,rider,horse,category,club});
    if (rows.length > liveEntryImportMax) throw new Error(`El archivo admite hasta ${liveEntryImportMax} binomios.`);
  }
  if (!rows.length) throw new Error('El archivo no tiene binomios para importar.');
  return rows;
}

export async function readBoundedImportSheet(file:Pick<File,'name'|'size'|'arrayBuffer'>, maxRows=liveEntryImportMax): Promise<unknown[][]> {
  const extension = file.name.toLowerCase().split('.').pop();
  if (extension !== 'csv' && extension !== 'xls' && extension !== 'xlsx') throw new Error('Elegí un archivo CSV, XLS o XLSX.');
  if (!file.size || file.size > maxBytes) throw new Error('El archivo está vacío o pesa más de 2 MB.');
  const {read,utils} = await import('xlsx');
  const buffer = await file.arrayBuffer();
  if (!buffer.byteLength || buffer.byteLength > maxBytes) throw new Error('El archivo está vacío o pesa más de 2 MB.');
  const bytes = new Uint8Array(buffer);
  // Do not accept renamed HTML, XML, ZIP variants, or other workbook formats.
  const ole = [0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((b,i)=>bytes[i]===b);
  const zip = [0x50,0x4b,0x03,0x04].every((b,i)=>bytes[i]===b);
  if ((extension === 'xls' && !ole) || (extension === 'xlsx' && !zip) || (extension === 'csv' && (ole || zip))) {
    throw new Error('El contenido no coincide con el formato del archivo.');
  }
  let worksheet;
  try {
    let input:ArrayBuffer|string = buffer;
    if (extension==='csv') {
      try {input=new TextDecoder('utf-8',{fatal:true}).decode(buffer);}
      catch {input=new TextDecoder('windows-1252').decode(buffer);}
      if (input.includes('\0') || input.trimStart().startsWith('<')) throw new Error();
    }
    const workbook=read(input,{type: typeof input==='string'?'string':'array',raw:true,cellFormula:true,sheets:0,sheetRows:maxRows+2});
    worksheet=workbook.Sheets[workbook.SheetNames[0]];
  } catch {
    throw new Error('No se pudo leer el archivo. Revisá que no tenga contraseña y que se abra en Excel.');
  }
  if (!worksheet?.['!ref']) throw new Error('La primera hoja está vacía.');
  const range=utils.decode_range(worksheet['!fullref'] ?? worksheet['!ref']);
  if (range.e.r > maxRows || range.e.c > 25) {
    throw new Error(`Usá la plantilla con hasta ${maxRows} filas de binomios y sin datos adicionales.`);
  }
  if (Object.entries(worksheet).some(([key,cell])=>!key.startsWith('!')&&(cell?.f||cell?.F))) {
    throw new Error('El archivo tiene fórmulas. Copiá y pegá solo los valores antes de importarlo.');
  }
  return utils.sheet_to_json<unknown[]>(worksheet,{
    header:1,raw:true,defval:null,blankrows:true,range:{s:{r:0,c:0},e:{r:range.e.r,c:Math.max(4,range.e.c)}},
  });
}

export async function readLiveImport(file:Pick<File,'name'|'size'|'arrayBuffer'>): Promise<LiveImportRow[]> {
  return validateLiveImport(await readBoundedImportSheet(file));
}

export function occupiedLiveImportLabels(rows:LiveImportRow[], existing:(string|number|null|undefined)[]):string[] {
  const occupied = new Set(existing.map(value => {
    try {return parseLiveEntryLabel(String(value ?? ''));}
    catch {return String(value ?? '').trim();}
  }));
  return rows.map(row=>row.entry_label).filter(label=>occupied.has(label));
}
