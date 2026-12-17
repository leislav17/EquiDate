import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';
import {obsFinishedLiveRows} from '../src/utils/obsFullResults.ts';

const {outputFiles}=await build({
  entryPoints:['src/lib/obsLiveData.ts'], bundle:true, write:false, format:'iife', globalName:'reader',
  plugins:[{name:'obs-fixture',setup(b){
    b.onResolve({filter:/^\.\/supabase$/},()=>({path:'supabase',namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const supabase = globalThis.fakeSupabase;'}));
  }}],
});

function fixture() {
  const seen:string[]=[];
  const snapshot={version_id:'live',finished_at:'2026-12-16T21:00:00Z',entries:[
    {position:1,rider:'LUNA',horse:'COMETA',category:'AMT'},
    {position:2,rider:'ANA',horse:'ESTRELLA',category:'AMT'},
  ]};
  const marks=[
    {position:1, obstacle_faults:0,time_seconds:50,phase2_faults:null,phase2_seconds:null},
    {position:2, obstacle_faults:0,time_seconds:60,phase2_faults:null,phase2_seconds:null},
  ];
  const data:Record<string,unknown>={
    competition_classes:{name:'1,00 m · TD',live_format:null},
    live_start_snapshots:snapshot,
    provisional_live_results:marks,
    result_lists:{version_id:'official'},
    documents:[{id:'official-pdf'}],
  };
  const fakeSupabase={from(name:string){
    seen.push(name);
    const value={data:data[name]??null,error:null};
    const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,abortSignal:()=>q,maybeSingle:async()=>value,
      then:(resolve:(row:typeof value)=>unknown)=>resolve(value)};
    return q;
  }};
  const {readLive}=runInNewContext(outputFiles[0].text+'\nreader',{fakeSupabase}) as typeof import('../src/lib/obsLiveData.ts');
  return {readLive,seen,data,snapshot,marks};
}

test('OBS full results only uses live rows even if official results and a PDF exist',async()=>{
  const {readLive,seen,marks}=fixture();
  const signal=new AbortController().signal;
  const standings=async()=>{
    const view=await readLive('test-class',signal,'finished-live');
    assert.equal(view.status,'live');
    return JSON.parse(JSON.stringify(obsFinishedLiveRows(view.data).map(row=>[row.place,row.rider])));
  };
  assert.deepEqual(await standings(),[['1°','LUNA'],['2°','ANA']]);
  marks[1].time_seconds=45;
  assert.deepEqual(await standings(),[['1°','ANA'],['2°','LUNA']]);
  assert.equal(seen.includes('result_lists'),false);
  assert.equal(seen.includes('documents'),false);
});

test('the full-results gate still requires a shared, finished snapshot; the scoreboard is unchanged',async()=>{
  const {readLive,snapshot,data,seen}=fixture();
  const signal=new AbortController().signal;
  assert.equal((await readLive('test-class',signal)).status,'hidden');
  assert.ok(seen.includes('result_lists'));
  assert.ok(seen.includes('documents'));
  data.live_start_snapshots={...snapshot,finished_at:null};
  assert.equal((await readLive('test-class',signal,'finished-live')).status,'hidden');
  data.live_start_snapshots=null; // sharing switched off, so the public snapshot is not readable
  assert.equal((await readLive('test-class',signal,'finished-live')).status,'hidden');
});
