import assert from 'node:assert/strict';
import {test} from 'node:test';
import {obsClassId, type ObsData} from '../src/utils/obsLive.ts';
import {obsFinishedLiveRows, obsResultMarks, obsResultPlace} from '../src/utils/obsFullResults.ts';
import {OBS_FULL_RESULTS_PATH, OBS_START_PATH, obsStartPage} from '../src/utils/obsStartOrder.ts';

test('the full results source has a separate URL and no artificial ranks', () => {
  const id='6df2ed22-6cfe-4bdd-82a2-492ff81b0e8c';
  assert.equal(obsClassId(OBS_FULL_RESULTS_PATH+id,OBS_FULL_RESULTS_PATH),id);
  assert.equal(obsClassId(OBS_START_PATH+id,OBS_FULL_RESULTS_PATH),null);
  assert.deepEqual([1,' 2º ', '3.er', 'ELIM', '', undefined].map(obsResultPlace),['1°','2°','3°','ELIM','–','–']);

});

test('public finished standings keep category ranks, ties and terminal states; running tests are hidden',()=>{
  const data:ObsData = {
    entry: {name:'1,00 m · TD'},versionId:'demo',
    entries:Array.from({length:6},(_,i)=>({position:i+1,rider:'Jinete '+i,horse:'Caballo '+i,club:'CHA',category:i===4?'3MN':'3MY'})),
    marks:[52,52,55,56,57].map((time_seconds,i)=>({position:i+1,time_seconds,obstacle_faults:0,phase2_faults:null,phase2_seconds:null})),
    manual:[],noShows:[6],manualNoShows:[],qualifiers:[],limits:{},
    outcomes:[{entry_key:'p:4',part:1,status:'eliminated',known_faults:null}],
  };
  assert.deepEqual(obsFinishedLiveRows(data),[]);
  const finished=obsFinishedLiveRows({...data,finishedAt:'2026-12-16'});
  const places=Object.fromEntries(finished.map(row=>[row.rider,row.place]));
  assert.deepEqual(places,{'Jinete 0':'1°','Jinete 1':'1°','Jinete 2':'3°','Jinete 3':'ELIM','Jinete 4':'1°','Jinete 5':'NSP'});
  assert.ok(finished.every(row=>row.club==='CHA'));
  assert.deepEqual([0,1].map(page=>obsStartPage([...finished,...finished],page).length), [10,2]);
});

test('OBS full-results plate shows DR faults and time for both rounds regardless of ranking mode', () => {
  const data:ObsData = {
    entry:{name:'1,40 m · DR'},versionId:'demo',finishedAt:'2026-12-17',
    entries:[
      {position:1,rider:'Primero',horse:'A',category:'1RA',club:'CHA'},
      {position:2,rider:'Segundo',horse:'B',category:'1RA',club:'CHA'},
      {position:3,rider:'No pasó',horse:'C',category:'1RA',club:'CHA'},
      {position:4,rider:'Otra categoría',horse:'D',category:'2DA',club:'CHA'},
    ],
    marks:[
      {position:1,obstacle_faults:0,time_seconds:64.2,phase2_faults:4,phase2_seconds:52.8},
      {position:2,obstacle_faults:4,time_seconds:65.48,phase2_faults:0,phase2_seconds:61.52},
      {position:3,obstacle_faults:8,time_seconds:62.6,phase2_faults:null,phase2_seconds:null},
      {position:4,obstacle_faults:0,time_seconds:70.09,phase2_faults:0,phase2_seconds:54.29},
    ],
    manual:[],noShows:[],manualNoShows:[],qualifiers:['p:demo:1','p:demo:2','p:demo:4'],
    limits:{doubleRoundMode:'faults_only'},outcomes:[],doubleRoundOrder:['p:1','p:2','p:4'],
  };
  const faultsOnly=obsFinishedLiveRows(data);
  assert.deepEqual(faultsOnly.map(r=>[r.place,r.marks]),[
    ['1°','0 / 64,20 / 4 / 52,80'],['1°','4 / 65,48 / 0 / 61,52'],['3°','8 / 62,60'],['1°','0 / 70,09 / 0 / 54,29'],
  ]);
  const regular=obsFinishedLiveRows({...data,limits:{}});
  assert.deepEqual(regular.map(r=>r.marks),faultsOnly.map(r=>r.marks));
  assert.deepEqual(regular.map(r=>r.place),['1°','2°','3°','1°']);
});

test('OBS uses one compact score cell without mixing format rules',()=>{
  const first={faults:4,seconds:57.52}, second={faults:0,seconds:42.12}, empty={faults:null,seconds:null};
  assert.equal(obsResultMarks({name:'TC'},first,empty),'57,52');
  assert.equal(obsResultMarks({name:'1D'},first,empty),'4 / 57,52');
  assert.equal(obsResultMarks({name:'1D'},first,second),'4 / 0 / 42,12');
  assert.equal(obsResultMarks({name:'2FE'},first,second),'4 / 42,12');
});

test('OBS keeps the R2 terminal status next to the last qualifier place, before nonqualifiers',()=>{
  const data:ObsData = {
    entry:{name:'1,50 m · DR'},versionId:'demo',finishedAt:'2026-12-18',
    entries:[1,2,3].map(position=>({position,rider:'Jinete '+position,horse:'Caballo '+position,category:'PRIMERA'})),
    marks:[
      {position:1,obstacle_faults:0,time_seconds:60,phase2_faults:0,phase2_seconds:59},
      {position:2,obstacle_faults:0,time_seconds:61,phase2_faults:null,phase2_seconds:null},
      {position:3,obstacle_faults:4,time_seconds:62,phase2_faults:null,phase2_seconds:null},
    ],
    manual:[],noShows:[],manualNoShows:[],qualifiers:['p:demo:1','p:demo:2'],limits:{},
    outcomes:[{entry_key:'p:2',part:2,status:'no_show',known_faults:null}],
  };
  for (const name of ['1,50 m · DR','1,50 m · 1D']){
    const rows=obsFinishedLiveRows({...data,entry:{name}});
    assert.deepEqual(rows.map(r=>[r.rider,r.place]),[['Jinete 1','1°'],['Jinete 2','2°'],['Jinete 3','3°']]);
    assert.equal(rows[1].marks,'0 / 61,00 / NSP');
  }
});
