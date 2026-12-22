import { test } from 'node:test';
import assert from 'node:assert/strict';
import { championshipHeight, compareChampionships } from '../src/utils/championshipOrder.ts';

test('official championships from any event are ordered by numerical height, not title', () => {
  const rows = [
    { title:'Campeonato Final', height_label:'1,30 m', category:'Segunda' },
    { title:'Nacional', height_label:'1,50/1,60 m', category:'Primera' },
    { title:'Campeonato Final', height_label:'1,00 m', category:'Tercera Menor' },
    { title:'Campeonato Final', height_label:'0,90 m', category:'Tercera Mayor' },
    { title:'Amateur', height_label:'1.10m', category:'Amateur' },
    { title:'Campeonato Final', height_label:'1,00 m', category:'Tercera Mayor' },
    { title:'Otro campeonato', height_label:null, category:'Libre' },
    { title:'Iniciados', height_label:'60 cm', category:'Iniciados' },
  ];
  assert.deepEqual(rows.sort(compareChampionships).map(row => row.height_label),
    ['60 cm','0,90 m','1,00 m','1,00 m','1.10m','1,30 m','1,50/1,60 m',null]);
  assert.equal(rows[2].category,'Tercera Mayor');
  assert.equal(rows[3].category,'Tercera Menor');
});

test('unknown height labels are sorted last', () => {
  assert.equal(championshipHeight(null), Infinity);
  assert.equal(championshipHeight('Sin altura'), Infinity);
  assert.equal(championshipHeight('1,40/1,45 m'), 1.4);
});
