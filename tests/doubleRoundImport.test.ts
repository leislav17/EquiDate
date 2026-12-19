import {test} from 'node:test';
import assert from 'node:assert/strict';
import {read,utils,write} from 'xlsx';
import {buildDoubleRoundTemplate,readDoubleRoundImport} from '../src/utils/doubleRoundImport.ts';

const rows=[
  {key:'p:1',label:'1',rider:'Josefina Núñez',horse:'Ámbar; Z'},
  {key:'m:2',label:'1 bis',rider:'+Ávila, Juan',horse:'=1+2'},
  {key:'p:3',label:'3',rider:'Camila',horse:'Sin Tiempo'},
];
const scope='clase:versión';
const yes=new Set(['p:1','m:2']);
const template=()=>buildDoubleRoundTemplate(scope,rows);
const file=(body:string|ArrayBuffer,name='plantilla.csv')=>{
  const bytes=typeof body==='string'?new TextEncoder().encode(body).buffer:body;
  return {name,size:bytes.byteLength,arrayBuffer:async()=>bytes};
};
const edit=(positions:string[])=>template().split('\r\n').map((line,i)=>
  positions[i-1] ? line.replace(/^""/,positions[i-1]) : line).join('\r\n');

test('exports Excel-friendly CSV safely and reads ordered selections with blank rows unselected',async()=>{
  const text=template();
  assert(text.startsWith('\ufeffOrden R2;'));
  assert(text.includes('"\'=1+2"'));
  assert.deepEqual(await readDoubleRoundImport(file(edit(['2','1',''])),scope,rows,yes),[
    {position:1,row:rows[1]}, {position:2,row:rows[0]},
  ]);
  await assert.rejects(readDoubleRoundImport(file(text),scope,rows,yes),/No hay puestos/);
  await assert.rejects(readDoubleRoundImport(file(edit(['1','3',''])),scope,rows,yes),/sin saltos/);
});

test('rejects outdated, duplicate, missing, edited or unqualified rows',async()=>{
  const valid=edit(['1','2','']);
  await assert.rejects(readDoubleRoundImport(file(valid),'other',rows,yes),/no corresponde/);
  await assert.rejects(readDoubleRoundImport(file(edit(['2','02',''])),scope,rows,yes),/repetido/);
  await assert.rejects(readDoubleRoundImport(file(valid.replace('Josefina','Josefa')),scope,rows,yes),/editaron/);
  await assert.rejects(readDoubleRoundImport(file(valid.split('\r\n').slice(0,-2).join('\r\n')),scope,rows,yes),/incompleta/);
  await assert.rejects(readDoubleRoundImport(file(edit(['','','3'])),scope,rows,yes),/no puede pasar/);
  await assert.rejects(readDoubleRoundImport(file(edit(['1.5','',''])),scope,rows,yes),/entero/);
});

test('accepts Excel XLS and XLSX with immutable identity and rejects a formula',async()=>{
  for(const bookType of ['xls','xlsx'] as const){
    const workbook=read(edit(['','1','']),{type:'string',raw:true});
    const buffer=write(workbook,{bookType,type:'array'}) as ArrayBuffer;
    assert.deepEqual(await readDoubleRoundImport(file(buffer,'test.'+bookType),scope,rows,yes),[{position:1,row:rows[1]}]);
  }
  const workbook=read(template(),{type:'string',raw:true});
  const ws=workbook.Sheets[workbook.SheetNames[0]];
  ws.A2={t:'n',f:'1+1',v:2};
  const buffer=write(workbook,{bookType:'xlsx',type:'array'}) as ArrayBuffer;
  await assert.rejects(readDoubleRoundImport(file(buffer,'test.xlsx'),scope,rows,yes),/fórmulas/);
});
