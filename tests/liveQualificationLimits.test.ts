import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveQualifiedKeys, qualificationCategories, readQualificationLimits } from '../src/utils/liveQualificationLimits.ts';
import { liveStandings, type StandingsEntry } from '../src/utils/liveStandings.ts';

const row=(key:string, category:string, seconds:number, faults=0):StandingsEntry=>({key,rider:key,horse:'Demo',category,
  mark:{obstacle_faults:faults,time_seconds:seconds,phase2_faults:null,phase2_seconds:null}});

test('shows each canonical category once and validates saved limits',()=>{
  assert.deepEqual(qualificationCategories(null,['3MY','Tercera Mayor','3MN','Sin categoría','']),[
    {key:'terceramayor',label:'Tercera Mayor'},{key:'terceramenor',label:'Tercera Menor'},
  ]);
  assert.deepEqual(readQualificationLimits({terceramayor:3,terceramenor:1,invalid:-2,float:2.5}),{terceramayor:3,terceramenor:1});
});
test('marks both tied third places, keeps categories independent, and never marks eliminated',()=>{
  const input=[row('a','3MY',50),row('b','3MY',51),row('c','3MY',52),row('d','3MY',52),row('e','3MY',53),
    row('m1','3MN',60),row('m2','3MN',61),row('el','3MN',30)];
  const standings=liveStandings({name:'TD'},input,[{entry_key:'el',part:1,status:'eliminated',known_faults:null}],{});
  assert.deepEqual([...liveQualifiedKeys(standings.groups,{terceramayor:3,terceramenor:1})],['a','b','c','d','m1']);
  assert.equal(liveQualifiedKeys(standings.groups,{}).size,0);
});
test('TOD only awards a position when the optimum is known',()=>{
  const input=[row('a','3MY',61),row('b','3MY',61),row('c','3MY',56)];
  const limits={terceramayor:1};
  assert.equal(liveQualifiedKeys(liveStandings({name:'TOD'},input,[],{},{rankOptimal:true}).groups,limits).size,0);
  assert.deepEqual([...liveQualifiedKeys(liveStandings({name:'TOD'},input,[],{1:{sharedOptimal:60}},{rankOptimal:true}).groups,limits)],['a','b']);
});
