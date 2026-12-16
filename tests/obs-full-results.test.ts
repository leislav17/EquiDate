import assert from 'node:assert/strict';
import {test} from 'node:test';
import {obsClassId, type ObsData} from '../src/utils/obsLive.ts';
import {obsFinishedLiveRows, obsOfficialRows, obsResultPlace} from '../src/utils/obsFullResults.ts';
import {OBS_FULL_RESULTS_PATH, OBS_START_PATH, obsStartPage} from '../src/utils/obsStartOrder.ts';

test('the full results source has a separate URL and no artificial ranks', () => {
  const id='6df2ed22-6cfe-4bdd-82a2-492ff81b0e8c';
  assert.equal(obsClassId(OBS_FULL_RESULTS_PATH+id,OBS_FULL_RESULTS_PATH),id);
  assert.equal(obsClassId(OBS_START_PATH+id,OBS_FULL_RESULTS_PATH),null);
  assert.deepEqual([1,' 2º ', '3.er', 'ELIM', '', undefined].map(obsResultPlace),['1°','2°','3°','ELIM','–','–']);
  const published=obsOfficialRows(Array.from({length:12},(_,i)=>({
    position:i+1,rider:'Jinete '+i,horse:'Caballo '+i,rank:i<2?'1':String(i+1), club:'CHA',
  })));
  assert.deepEqual(published.slice(0,3).map(row=>row.place),['1°','1°','3°']);
  assert.deepEqual([0,1].map(page=>obsStartPage(published,page).length), [10,2]);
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
  assert.deepEqual(places,{'Jinete 0':'1°','Jinete 1':'1°','Jinete 2':'3°','Jinete 3':'ELIM','Jinete 4':'1°','Jinete 5':'NP'});
  assert.ok(finished.every(row=>row.club==='CHA'));
});
