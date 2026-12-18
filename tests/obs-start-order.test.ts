import assert from 'node:assert/strict';
import {test} from 'node:test';
import {obsClassId} from '../src/utils/obsLive.ts';
import {OBS_START_PATH,OBS_START_SIZE,obsStartCategoryShort,obsStartPage,obsStartRows,obsStartHeading} from '../src/utils/obsStartOrder.ts';

test('the separate OBS path accepts a class ID without colliding with results', () => {
  const id='de96a7ca-0f26-4648-a4c5-81732f13b6ca';
  assert.equal(obsClassId(OBS_START_PATH+id,OBS_START_PATH),id);
  assert.equal(obsClassId(OBS_START_PATH+id),null);
});
test('the OBS start order preserves printed positions and a partial final group', () => {
  const entries=Array.from({length:31},(_,i)=>({position:31-i,rider:'Jinete '+(31-i),horse:'Caballo',category:'3MY'}));
  const rows=obsStartRows(entries);
  assert.equal(rows[0].position,1);
  assert.equal(rows[0].category,'Tercera Mayor');
  assert.deepEqual([0,1,2,3].map(i=>obsStartPage(rows,i).length),[10,10,10,1]);
  assert.equal(obsStartPage(rows,3)[0].position,31);
  assert.deepEqual(obsStartRows(null),[]);
});

test('the order overlay shows only the test number and name in its subtitle', () => {
  assert.equal(obsStartHeading({number:' 12 ',name:' 1,30 m · Un desempate '}),'Prueba 12 · 1,30 m · Un desempate');
  assert.equal(obsStartHeading({name:'Gran Premio'}),'Prueba · Gran Premio');
  assert.equal(obsStartHeading(null),'');
});


test('start-order output is HD and displays the compact categories without trimming the club',()=>{
  assert.deepEqual(OBS_START_SIZE,{width:1920,height:1080});
  assert.equal(obsStartCategoryShort('TERCERA MENOR'),'3RA MN');
  assert.equal(obsStartCategoryShort('Esc. MY'),'ESC MY');
  assert.equal(obsStartCategoryShort('INIC'),'INIC');
  assert.equal(obsStartCategoryShort('Segunda'),'2DA');
  assert.equal(obsStartCategoryShort('Primera'),'1RA');
  const club='Centro Ecuestre del Valle y Club Hípico de los Andes';
  assert.equal(obsStartRows([{position:1,rider:'Ejemplo',horse:'Ejemplo',category:'3MN',club}])[0].club,club);
});

test('OBS sponsor panel follows portrait and landscape aspect ratios within safe bounds', async () => {
  const { obsOrderLogoBox } = await import('../src/utils/obsStartOrder.ts');
  const portrait = obsOrderLogoBox(0.55);
  const landscape = obsOrderLogoBox(2.5);
  assert.ok(portrait.height > portrait.width);
  assert.ok(landscape.width > landscape.height);
  assert.ok(landscape.width > portrait.width);
  assert.ok(obsOrderLogoBox(999).width <= 32.2);
  assert.ok(obsOrderLogoBox(0.01).height <= 16.4);
  assert.deepEqual(obsOrderLogoBox(NaN), obsOrderLogoBox(1.25));
});

test('OBS switches to numbered R2 rows only after R1 is complete and the cut is confirmed', async () => {
  const {obsSecondRoundStartRows}=await import('../src/utils/obsStartOrder.ts');
  const data: import('../src/utils/obsLive.ts').ObsData={
    entry:{name:'1,50 m · DR'},versionId:'v',
    entries:[
      {position:2,rider:'Un jinete',horse:'Un caballo',category:'Primera',club:'CHA'},
      {position:6,rider:'Otro jinete',horse:'Otro caballo',category:'Primera',club:'CAE'},
      {position:7,rider:'No pasa',horse:'Caballo C',category:'Primera',club:'CHA'},
    ],
    marks:[2,6,7].map(position=>({position,obstacle_faults:position===7?12:0,time_seconds:61,phase2_faults:null,phase2_seconds:null})),
    manual:[],noShows:[],manualNoShows:[],outcomes:[],limits:{doubleRoundMode:'faults_only'},
    qualifiers:['p:v:2','p:v:6'],doubleRoundOrder:['p:6','p:2'],
  };
  assert.deepEqual(obsSecondRoundStartRows({...data,qualifiers:[]}),[]);
  assert.deepEqual(obsSecondRoundStartRows({...data,marks:data.marks.slice(0,2)}),[]);
  assert.deepEqual(obsSecondRoundStartRows({...data,entry:{name:'1D'}}),[]);
  assert.deepEqual(obsSecondRoundStartRows(data).map(r=>[r.position,r.rider,r.club]),[[1,'Otro jinete','CAE'],[2,'Un jinete','CHA']]);
});
