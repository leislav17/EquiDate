import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { utils,write } from 'xlsx';
import { liveEntryImportTemplate,occupiedLiveImportLabels,readLiveImport,validateLiveImport } from '../src/utils/liveEntryImport.ts';

const headings=['Orden de ingreso','Nombre y apellido','Caballo','Categoría','Club'];
const values=[headings,[6,'Inés Núñez','Luz','3RA MY','La Cautiva'],[7,'Inés Núñez','Luna','AMT','']];
const spreadsheet=(bookType:'xlsx'|'xls', rows:unknown[][]=values)=>{
  const book=utils.book_new();
  utils.book_append_sheet(book,utils.aoa_to_sheet(rows),'Binomios');
  return new File([write(book,{type:'array',bookType})],`entradas.${bookType}`);
};

test('reads native XLS and XLSX, keeps accents and accepts optional club',async()=>{
  for(const format of ['xls','xlsx'] as const){
    const rows=await readLiveImport(spreadsheet(format));
    assert.equal(rows.length,2);
    assert.deepEqual(rows[0],{entry_label:'6',rider:'Inés Núñez',horse:'Luz',category:'3RA MY',club:'La Cautiva'});
    assert.equal(rows[1].club,'');
  }
});

test('reads template CSV and comma-separated CSV with quoted cells',async()=>{
  const semicolon=new File([liveEntryImportTemplate+'6;Juan Pérez;Blue;AMT;CHA\r\n'],'entradas.csv');
  assert.equal((await readLiveImport(semicolon))[0].rider,'Juan Pérez');
  const comma=new File([headings.join(',')+'\n07,"Pérez, Juan",Blue,AMT,CHA\n'],'entradas.csv');
  assert.equal((await readLiveImport(comma))[0].rider,'Pérez, Juan');
});

test('rejects collisions within upload and signals exact normalized collisions with live list',()=>{
  const rows=validateLiveImport(values);
  assert.deepEqual(occupiedLiveImportLabels(rows,['1',2,3,4,5]),[]);
  assert.deepEqual(occupiedLiveImportLabels(rows,[5,'06']),['6']);
  assert.throws(()=>validateLiveImport([...values,['006','A','B','C','']]),/filas 2 y 4/);
  assert.throws(()=>validateLiveImport([headings,[6,'','','AMT']]),/Fila 2/);
});

test('rejects unexpected payloads, instead of silently truncating',async()=>{
  const huge=spreadsheet('xlsx',[headings,...Array.from({length:301},(_,i)=>[i+1,'A','B','C'])]);
  await assert.rejects(readLiveImport(huge),/300/);
  await assert.rejects(readLiveImport(new File(['x'],'entradas.xls')),/contenido/);
  await assert.rejects(readLiveImport(spreadsheet('xlsx',[headings,[1,{t:'n',v:5,f:'2+3'},'B','C']])),/fórmulas/);
});

test('the downloadable CSV is the same template accepted by the importer',async()=>{
  const csv=readFileSync('public/plantilla-binomios-equidate.csv','utf8');
  assert.equal(csv,liveEntryImportTemplate);
  const rows=await readLiveImport(new File([csv+'6;Ana Pérez;Luz;AMT;\r\n'],'plantilla-binomios-equidate.csv'));
  assert.equal(rows[0].entry_label,'6');
  assert.equal(rows[0].rider,'Ana Pérez');
});
