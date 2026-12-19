import { test } from 'node:test';
import assert from 'node:assert/strict';
import { championshipPlaqueData, resultPlaqueData } from '../src/utils/resultPlaque.ts';

const competition = { eventName: 'Campeonatos Finales · Club Alemán de Equitación', className: '1,20 m · 1 desempate · Final', classNumber: 16 };
const row = { position: 27, rank: '2', rider: 'Candela David', horse: 'Top Casbaloubeta', category: '3MY', club: 'BTTA', values: { time: '35,05', faults: '0' } };

test('plaque uses the visible category rank, not the storage order, and excludes scores and club', () => {
  assert.deepEqual(resultPlaqueData(competition, row), {
    eventName: competition.eventName,
    classLabel: 'PRUEBA 16 · 1,20 m · 1 desempate · Final',
    rank: '2º',
    rider: 'CANDELA DAVID',
    horse: 'TOP CASBALOUBETA',
    category: 'TERCERA MAYOR',
    filename: 'EquiDate-P16-candela-david-top-casbaloubeta.png',
  });
});

test('plaque is not offered for a non-placing or incomplete result', () => {
  for (const rank of [undefined, '', 'RET', 'E', 'ELIM', '0', 'NP']) {
    assert.equal(resultPlaqueData(competition, { ...row, rank }), null);
  }
  assert.equal(resultPlaqueData(competition, { ...row, horse: ' ' }), null);
});

test('plaque preserves accents in the image and writes a safe PNG filename', () => {
  const plaque = resultPlaqueData(competition, { ...row, rank: '3.º', rider: 'Núñez / Álvarez' });
  assert.equal(plaque?.rank, '3º');
  assert.equal(plaque?.rider, 'NÚÑEZ / ÁLVAREZ');
  assert.equal(plaque?.filename, 'EquiDate-P16-nunez-alvarez-top-casbaloubeta.png');
});

test('championship plaques use the official result and one combined header', () => {
  const meta={title:'Nacional',height_label:'1.50m',category:'Primera'};
  const row={rider:'Ana Pérez',horse:'Luna Z'};
  assert.deepEqual([1,2,3,5].map(position=>championshipPlaqueData(meta,{...row,position})?.rank),['CAMPEÓN','SUBCAMPEÓN','TERCERO','5°']);
  const plaque=championshipPlaqueData(meta,{...row,position:5});
  assert.equal(plaque?.eventName,'Nacional · 1.50m · PRIMERA');
  assert.equal(plaque?.category,'');
  assert.equal(plaque?.championship,true);
});
