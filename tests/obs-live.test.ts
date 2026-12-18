import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OBS_SIZE, OBS_JUMP_OFF_SIZE, obsClassId, obsClassificationPages, obsDisplay, obsDoubleRoundFirstClears, obsJumpOffCategoryPages, obsJumpOffParticipants, obsPreTopThreeRoster, obsSecondRoundPages, obsSecondRoundParticipants, obsShowsClassification, type ObsData } from '../src/utils/obsLive.ts';

const row = (position: number, category = '3MY') => ({position, rider: 'Jinete ' + position, horse: 'Caballo ' + position, category});
const mark = (position: number, time_seconds: number | null, obstacle_faults = 0, phase2_seconds: number | null = null, phase2_faults: number | null = null) =>
  ({position, time_seconds, obstacle_faults, phase2_seconds, phase2_faults});
const data: ObsData = {
  entry: { name: '1,20 m · TD' },
  versionId: 'version', qualifiers: [], limits: { 1: {sharedAllowed: 77} },
  noShows: [], manualNoShows: [], outcomes: [], entries: [], manual: [], marks: [],
};

test('OBS links accept one UUID and no extra segments', () => {
  const id = 'f6c60411-38a6-40b6-8d03-8f97ca0a31cf';
  assert.equal(obsClassId('/obs/prueba/' + id + '/'), id);
  assert.equal(obsClassId('/obs/prueba/' + id + '/otro'), null);
  assert.equal(obsClassId('/otra/prueba/' + id), null);
});

test('takes the first three places of each provisional category using time faults', () => {
  const v = obsDisplay({...data,
    entries: [row(1),row(2),row(3),row(4),row(5,'3MN'),row(6,'3MN'),row(7,'3MN'),row(8,'3MN')],
    marks: [mark(1,78),mark(2,70),mark(3,71),mark(4,72),mark(5,63),mark(6,60),mark(7,62),mark(8,61)],
  });
  assert.deepEqual(v.map(g=>g.label), ['Tercera Mayor','Tercera Menor']);
  assert.deepEqual(v.map(g=>g.leaders.map(e=>[e.rank,e.key])), [[[1,'p:2'],[2,'p:3'],[3,'p:4']],[[1,'p:6'],[2,'p:8'],[3,'p:7']]]);
});

test('excludes withdrawn, eliminated, pending, absent and uncategorized starts', () => {
  const rows = Array.from({length:7}, (_,i)=>row(i+1, i===4 ? '' : '3MY'));
  const v = obsDisplay({...data,entries:rows,marks:rows.map(r=>mark(r.position,r.position===6?null:40)),
    noShows:[4],outcomes:[
      {entry_key:'p:1',part:1,status:'eliminated',known_faults:null},
      {entry_key:'p:2',part:1,status:'retired',known_faults:null},
      {entry_key:'p:3',part:1,status:'pending',known_faults:0},
    ],
  });
  assert.deepEqual(v.map(g=>g.leaders.map(r=>r.key)), [['p:7']]);
});

test('keeps true ties for third place and includes valid manual marks', () => {
  const v = obsDisplay({...data,
    entries:[row(1),row(2),row(3),row(4)],marks:[mark(1,63),mark(2,64),mark(3,65),mark(4,73)],
    manual:[{...row(9),...mark(9,65),id:'manual'}],
  });
  assert.deepEqual(v[0].leaders.map(e=>[e.rank,e.key]), [[1,'p:1'],[2,'p:2'],[3,'p:3'],[3,'m:manual']]);
});

test('shows total faults and the phase-two time in special two phases; does not rank an incomplete pair', () => {
  const v = obsDisplay({...data,entry:{...data.entry,name:'1,10 m · 2 fases especiales'},
    entries:[row(1),row(2),row(3)],marks:[mark(1,31,4,28,0),mark(2,35,0,32,0),mark(3,34)]});
  assert.deepEqual(v[0].leaders.map(e=>[e.key,e.faults,e.seconds]), [['p:2',0,32],['p:1',4,28]]);
});

test('shows nothing in a 1D before the first completed jump-off, even with completed initial results', () => {
  const v = obsDisplay({...data,entry:{...data.entry,name:'1,45 m · 1D'},
    entries:[row(1),row(2),row(3)], marks:[mark(1,61),mark(2,60),mark(3,58,4)],
    qualifiers:['p:version:1','p:version:2'],
  });
  assert.deepEqual(v, []);
});

test('ranks only clean qualifiers with a valid jump-off by second-part faults and time', () => {
  const v = obsDisplay({...data,entry:{...data.entry,name:'1,45 m · 1D'},
    entries:Array.from({length:9}, (_, i) => row(i + 1, i === 8 ? '3MN' : '3MY')),
    marks:[mark(1,61,0,31,4),mark(2,60),mark(3,58,4,29,0),mark(4,63,0,33,0),
      mark(5,70,0,32,0),mark(6,60,0,28,0),mark(7,60,0,25,0),mark(8,62,0,32,0),mark(9,61)],
    qualifiers:[1,2,3,4,5,7,8,9].map(position => 'p:version:' + position),
    outcomes:[{entry_key:'p:7',part:2,status:'eliminated',known_faults:null}],
  });
  assert.deepEqual(v.map(({label, leaders}) => [label, leaders.map(e=>[e.rank,e.key,e.faults,e.seconds,e.stage])]), [
    ['Tercera Mayor', [[1,'p:5',0,32,'Desempate'],[1,'p:8',0,32,'Desempate'],[3,'p:4',0,33,'Desempate']]],
  ]);
});

test('fills the jump-off top from first place and uses second-part faults rather than the initial zero', () => {
  const v = obsDisplay({...data,entry:{...data.entry,name:'1,45 m · 1D'},
    entries:[row(1),row(2),row(3)],
    marks:[mark(1,61,0,34,4),mark(2,60),mark(3,58,4)],
    qualifiers:['p:version:1','p:version:2'],
  });
  assert.deepEqual(v[0].leaders.map(e=>[e.rank,e.key,e.faults,e.seconds]), [[1,'p:1',4,34]]);
});

test('TOD requires an optimal time and only ranks complete marks', () => {
  const input={...data,entry:{...data.entry,name:'1,00 m · TOD'},
    entries:[row(1),row(2),row(3),row(4)],marks:[mark(1,61),mark(2,59),mark(3,58),mark(4,null)]};
  assert.deepEqual(obsDisplay({...input,limits:{}}), []);
  assert.deepEqual(obsDisplay({...input,limits:{1:{sharedOptimal:60}}})[0].leaders.map(e=>e.key), ['p:2','p:1','p:3']);
});

test('does not render a category before it has a result with a place', () => {
  const input = {...data, entries:[row(1),row(2,'3MN')]};
  assert.deepEqual(obsDisplay(input), []);
  const first = obsDisplay({...input, marks:[mark(1,60)]});
  assert.deepEqual(first.map(group => group.label), ['Tercera Mayor']);
  const next = obsDisplay({...input, marks:[mark(1,60),mark(2,63)]});
  assert.deepEqual(next.map(group => group.label), ['Tercera Mayor','Tercera Menor']);
  const noPlace = obsDisplay({...input, marks:[mark(1,60)], outcomes:[
    {entry_key:'p:2',part:1,status:'eliminated',known_faults:null},
  ]});
  assert.deepEqual(noPlace.map(group => group.label), ['Tercera Mayor']);
});

test('two-phase OBS uses the second-phase clock if the first-phase time is unknown', () => {
  const input={...data,entries:[row(1),row(2),row(3)],marks:[mark(1,null,0,40,4),mark(2,null,0,42,0),mark(3,null,4)]};
  for (const format of ['2F','2FE']) {
    const results=obsDisplay({...input,entry:{name:'1,10 m · '+format}});
    assert.deepEqual(results[0].leaders.map(row=>[row.rank,row.key,row.faults,row.seconds]),[[1,'p:2',0,42],[2,'p:1',4,40]]);
  }
});

test('the OBS jump-off roster follows entry order and not initial time or rank', () => {
  const input: ObsData = {...data,entry:{name:'1,45 m · 1D'},
    entries:[row(1),row(2),row(3),row(4),row(5)],
    marks:[mark(1,54),mark(2,58),mark(3,48),mark(4,47,4),mark(5,45)],
    manual:[{...row(7),...mark(7,66),id:'manual'}],
    qualifiers:['p:version:1','p:version:2','p:version:4','p:version:5','m:manual'],
    combinedOrder:['m:manual','p:2','p:1','p:3','p:4','p:5'],
    outcomes:[{entry_key:'p:5',part:1,status:'eliminated',known_faults:null}],
  };
  assert.deepEqual(obsJumpOffParticipants(input).map(pair=>pair.key),['m:manual','p:2','p:1']);
  assert.deepEqual(obsDisplay(input),[]);
  const firstJump={...input, marks:input.marks.map(m=>m.position===2?mark(2,58,0,33,4):m)};
  assert.deepEqual(obsDisplay(firstJump)[0].leaders.map(r=>[r.key,r.rank,r.faults,r.seconds]),[['p:2',1,4,33]]);
});

test('the OBS jump-off roster does not announce a sole clear round as a field', () => {
  const input: ObsData = {...data,entry:{name:'1,45 m · 1D'},entries:[row(1),row(2,'3MN')],
    marks:[mark(1,61),mark(2,59)],qualifiers:['p:version:1','p:version:2']};
  assert.deepEqual(obsJumpOffParticipants(input),[]);
});

test('DR OBS shows only qualified starters in the round-two order before a result, honoring manual order', () => {
  const input: ObsData = {...data, entry:{name:'1,30 m · DR'},
    entries:[row(1),row(2,'3MN'),row(3),row(4),row(5),row(6,'')],
    marks:[mark(1,52,0),mark(2,60,4),mark(3,65,4),mark(4,42,0),mark(5,60,8),mark(6,62,4)],
    qualifiers:[1,2,3,5,6].map(position=>'p:version:'+position),noShows:[5]};
  assert.deepEqual(obsDisplay(input),[]);
  assert.deepEqual(obsSecondRoundParticipants(input).map(r=>r.key),['p:3','p:2','p:1']);
  assert.deepEqual(obsSecondRoundParticipants({...input,doubleRoundOrder:['p:1','p:2','p:3']}).map(r=>r.key),['p:1','p:2','p:3']);
  const firstRoundPending = {...input, marks:input.marks.filter(m=>m.position!==4)};
  assert.deepEqual(obsSecondRoundParticipants(firstRoundPending),[]);
  assert.deepEqual(obsDisplay({...firstRoundPending,marks:firstRoundPending.marks.map(m=>m.position===1?mark(1,52,0,39,0):m)}),[]);
  assert.deepEqual(obsSecondRoundParticipants({...firstRoundPending,outcomes:[{entry_key:'p:4',part:1,status:'retired',known_faults:null}]}).map(r=>r.key),['p:3','p:2','p:1']);
});

test('DR OBS switches to per-category Top 3 of valid finalists by combined faults and the second clock', () => {
  const input: ObsData = {...data, entry:{name:'1,30 m · DR'},
    entries:[row(1),row(2),row(3),row(4),row(5),row(6,'3MN')],
    qualifiers:[1,2,3,4,6].map(position=>'p:version:'+position),
    marks:[mark(1,58,0,39,4),mark(2,59,4,38,0),mark(3,60,0,35,0),mark(4,60,0,31,0),mark(5,59,0,27,0),mark(6,61,0,36,0)],
    outcomes:[{entry_key:'p:4',part:2,status:'eliminated',known_faults:null}]};
  assert.deepEqual(obsDisplay(input).map(g=>g.leaders.map(r=>[r.rank,r.key,r.faults,r.seconds,r.stage])),
    [[[1,'p:3',0,35,'Total · Recorrido 2'],[2,'p:2',4,38,'Total · Recorrido 2'],[3,'p:1',4,39,'Total · Recorrido 2']],
     [[1,'p:6',0,36,'Total · Recorrido 2']]]);
});

test('Tabla C OBS orders by adjusted time, not by raw time or knockdowns alone', () => {
  const input: ObsData = {...data, entry:{name:'1,25 m · Tabla C'}, limits:{1:{knockdownSeconds:3}},
    entries:[row(1),row(2),row(3)], marks:[mark(1,52,2),mark(2,56,0),mark(3,53,1)]};
  assert.deepEqual(obsDisplay(input).flatMap(g=>g.leaders.map(r=>[r.rank,r.key,r.seconds,r.timeOnly])),
    [[1,'p:2',56,true],[1,'p:3',56,true],[3,'p:1',58,true]]);
});

test('OBS switches to awards only for a completed test with a positive category allowance', () => {
  const qualificationLimits = {terceramayor: 2};
  assert.equal(obsShowsClassification({...data, qualificationLimits}), false);
  assert.equal(obsShowsClassification({...data, finishedAt: 'done'}), false);
  assert.equal(obsShowsClassification({...data, finishedAt: 'done', qualificationLimits: {terceramayor: 0}}), false);
  assert.equal(obsShowsClassification({...data, finishedAt: 'done', qualificationLimits}), true);
});

test('OBS paginates awards in sets of four overall across categories preserving actual tied places and category cuts', () => {
  const entries = Array.from({length: 11}, (_,i) => row(i+1, i<8?'3MY':'3MN'));
  const pages = obsClassificationPages({...data, entries, marks: [51,52,53,54,55,56,56,58,59,60,61].map((seconds,i)=>mark(i+1,seconds)),
    finishedAt: 'done', qualificationLimits: {terceramayor:6, terceramenor:2}});
  assert.deepEqual(pages.map(page => page.map(p => [p.label, p.leaders.map(r => r.rank)])), [
    [['Tercera Mayor',[1,2,3,4]]],
    [['Tercera Mayor',[5,6,6]], ['Tercera Menor',[1]]],
    [['Tercera Menor',[2]]],
  ]);
});

test('finished jump-off OBS can award a round-one placing and never includes retired, eliminated or pending', () => {
  const pages = obsClassificationPages({...data, entry:{name:'1,30 m · 1D'}, finishedAt:'done',
    qualificationLimits:{terceramayor:6}, entries:[1,2,3,4,5,6].map(p=>row(p)),
    qualifiers:['p:version:1','p:version:2'], marks:[mark(1,65,0,35,0),mark(2,60,0,37,4),mark(3,60,4),mark(4,62),mark(5,60,4)],
    outcomes:[{entry_key:'p:4',part:1,status:'eliminated',known_faults:null},{entry_key:'p:5',part:1,status:'retired',known_faults:null}]});
  assert.deepEqual(pages[0][0].leaders.map(r=>[r.key,r.rank,r.seconds]), [['p:1',1,35],['p:2',2,37],['p:3',3,60]]);
});

test('finished TOD awards require the optimal time before displaying ranks', () => {
  const input = {...data, entry:{name:'0,90 m · TOD'}, finishedAt:'done', entries:[row(1),row(2)],
    qualificationLimits:{terceramayor:1}, marks:[mark(1,48),mark(2,59)]};
  assert.deepEqual(obsClassificationPages(input), []);
  assert.deepEqual(obsClassificationPages({...input,limits:{1:{sharedOptimal:60}}})[0][0].leaders.map(r=>r.key),['p:2']);
});

test('jump-off OBS rotates in groups of fifteen including short last groups; double round stays unchanged', () => {
  const ids=Array.from({length:31},(_,i)=>i+1);
  assert.deepEqual(obsSecondRoundPages(ids,true),[ids.slice(0,15),ids.slice(15,30),[31]]);
  assert.deepEqual(obsSecondRoundPages(ids.slice(0,16),true),[ids.slice(0,15),[16]]);
  assert.deepEqual(obsSecondRoundPages(ids.slice(0,15),true),[ids.slice(0,15)]);
  assert.deepEqual(obsSecondRoundPages([],true),[]);
  assert.deepEqual(obsSecondRoundPages(ids.slice(0,6),false),[ids.slice(0,5),[6]]);
  assert.equal(OBS_JUMP_OFF_SIZE.width,OBS_SIZE.width);
});

test('jump-off category pages never mix categories and retain order inside groups', () => {
 const rows=Array.from({length:35},(_,i)=>({n:i+1, category:i%2 ? '3MN' : i%4 ? 'Tercera Mayor' : '3MY'}));
 const pages=obsJumpOffCategoryPages(rows);
 assert.deepEqual(pages.map(p=>p.length),[15,3,15,2]);
 assert.deepEqual(pages.slice(0,2).flat().map(r=>r.n),rows.filter((_,i)=>i%2===0).map(r=>r.n));
 assert.deepEqual(pages.slice(2).flat().map(r=>r.n),rows.filter((_,i)=>i%2===1).map(r=>r.n));
 assert.deepEqual(obsJumpOffCategoryPages([]),[]);
});

test('DR OBS shows completed first-round clears even before confirming second-round qualifiers', () => {
  const input: ObsData = {...data,entry:{name:'1,30 m · DR'},
    entries:[row(1),row(2,'3MN'),row(3),row(4),row(5),row(6),row(7),row(8)],
    marks:[mark(1,61),mark(2,63),mark(3,78),mark(4,null),mark(5,56,4),mark(6,51),mark(7,53)],
    manual:[{...row(10),...mark(10,65),id:'clear'}],
    noShows:[7], outcomes:[{entry_key:'p:6',part:1,status:'eliminated',known_faults:null}],
    combinedOrder:['m:clear','p:1','p:2','p:3','p:4','p:5','p:6','p:7','p:8']};
  assert.deepEqual(obsDoubleRoundFirstClears(input).map(r=>r.key),['m:clear','p:1','p:2']);
  assert.deepEqual(obsJumpOffCategoryPages(obsDoubleRoundFirstClears(input)).map(page=>page.map(r=>r.key)),[['m:clear','p:1'],['p:2']]);
  assert.deepEqual(obsDoubleRoundFirstClears({...input,qualifiers:['p:version:5']}).map(r=>r.key),['m:clear','p:1','p:2']);
  assert.deepEqual(obsDoubleRoundFirstClears({...input,entry:{name:'1,30 m · 1D'}}),[]);
  assert.deepEqual(obsDoubleRoundFirstClears({...input,finishedAt:'2026-12-17T16:00:00Z'}),[]);
  assert.deepEqual(obsDisplay(input),[]);
});


test('DR OBS shows first-round clears then the full confirmed second-round order', () => {
  const input: ObsData = {...data,entry:{name:'1,40 m · DR'},
    entries:[row(1),row(2,'3MN'),row(3)],
    marks:[mark(1,60),mark(2,55,4),mark(3,50)]};
  const early = obsPreTopThreeRoster(input);
  assert.equal(early.title,'SIN FALTAS 1° RECORRIDO');
  assert.deepEqual(early.participants.map(r=>r.key),['p:1','p:3']);
  const confirmed = obsPreTopThreeRoster({...input,qualifiers:['p:version:1','p:version:2','p:version:3'],
    doubleRoundOrder:['p:1','p:2','p:3']});
  assert.equal(confirmed.title,'Participantes del segundo recorrido');
  assert.deepEqual(confirmed.participants.map(r=>r.key),['p:1','p:2','p:3']);
  assert.equal(confirmed.byCategory,false);
  assert.equal(obsPreTopThreeRoster({...input,entry:{name:'1,40 m · 1D'}}).title,'Participantes del desempate');
});

test('DR Solo faltas OBS follows the first-round running order inside ties and honors a manual override', () => {
  const dr: ObsData = {
    ...data, entry:{name:'1,50 m · DR'}, entries:[row(1),row(2),row(3),row(4)],
    marks:[mark(1,64,0),mark(2,56,4),mark(3,61,0),mark(4,63,4)],
    qualifiers:[1,2,3,4].map(i=>'p:version:'+i),
    combinedOrder:['p:4','p:3','p:2','p:1'], limits:{doubleRoundMode:'faults_only'},
  };
  assert.deepEqual(obsSecondRoundParticipants(dr).map(r=>r.key),['p:4','p:2','p:3','p:1']);
  assert.deepEqual(obsSecondRoundParticipants({...dr,doubleRoundOrder:['p:2','p:1','p:4','p:3']}).map(r=>r.key),
    ['p:2','p:1','p:4','p:3']);
});
