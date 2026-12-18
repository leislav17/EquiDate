import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveStandings, type StandingsEntry, type LiveOutcome } from '../src/utils/liveStandings.ts';

const shot=(key:string, faults:number, seconds:number|null, extra:Partial<StandingsEntry>={}, second?:[number,number]):StandingsEntry=>({
  key,rider:key,horse:'Polo',category:'Primera',
  mark:{obstacle_faults:faults,time_seconds:seconds,phase2_faults:second?.[0]??null,phase2_seconds:second?.[1]??null},...extra,
});
test('TD sorts actual total faults then time; ties share their place and categories are separate',()=>{
  const rows=[shot('a',0,79.03),shot('b',0,77),shot('c',0,77),shot('d',0,42,{category:'Segunda'})];
  const view=liveStandings({name:'1,30 m · TD'},rows,[],{'1':{sharedAllowed:77}});
  assert.deepEqual(view.groups.map(g=>g.ranked.map(r=>[r.key,r.rank,r.first.faults])),[[['b',1,0],['c',1,0],['a',3,3]],[['d',1,0]]]);
});

test('1D ranks completed jump-off separately, keeps waiters unranked and initial round intact',()=>{
  const rows=[shot('a',0,54,{qualified:true},[4,34]),shot('b',0,66,{qualified:true},[0,40]),shot('c',0,50,{qualified:true}),shot('d',4,67)];
  const view=liveStandings({name:'1,45 m · 1D'},rows,[],{});
  assert.deepEqual(view.groups[0].ranked.map(r=>[r.key,r.rank]),[['b',1],['a',2]]);
  assert.deepEqual(view.groups[0].waiting.map(r=>[r.key,r.rank]),[['c',undefined]]);
  assert.equal(view.groups[0].initial[0].rank,4);
  const retired=liveStandings({name:'1,45 m · 1D'},rows,[{entry_key:'b',part:2,status:'retired',known_faults:null}],{});
  assert.equal(retired.groups[0].secondTerminal?.[0].first.seconds,66);
  assert.equal(retired.groups[0].secondTerminal?.[0].rank,3);
});

test('missing category, explicit pending and RET/ELIM do not acquire a scored position',()=>{
  const rows=[shot('a',4,74,{category:''}),shot('b',0,70,{mark:null}),shot('c',0,70,{mark:null}),shot('d',0,70,{mark:null}),shot('e',0,70,{mark:null})];
  const outcomes:LiveOutcome[]=[{entry_key:'b',part:1,status:'pending',known_faults:0},{entry_key:'c',part:1,status:'retired',known_faults:null},{entry_key:'d',part:1,status:'eliminated',known_faults:null}];
  const view=liveStandings({name:'TD'},rows,outcomes,{});
  assert.deepEqual(view.pending.map(r=>[r.key,r.rank,r.first.faults,r.first.seconds]),[['a',undefined,4,74],['b',undefined,0,null],['e',undefined,null,null]]);
  assert.deepEqual(view.groups[0].terminal.map(r=>[r.key,r.first.status,r.rank]),[['c','retired',1],['d','eliminated',2]]);
  assert.equal(liveStandings({name:'TOD'},[shot('f',0,70)],[],{}).groups[0].ranked[0].rank,undefined);
});


test('RET and ELIM close the same results table by recording order; missing category stays separate',()=>{
  const view=liveStandings({name:'TD'},[shot('first',0,45,{mark:null}),shot('second',0,45,{mark:null}),shot('scored',0,70,{club:'CAE'}),shot('unknown-category',0,45,{category:'',mark:null})],[
    {entry_key:'first',part:1,status:'retired',known_faults:null,recorded_order:12},
    {entry_key:'second',part:1,status:'eliminated',known_faults:null,recorded_order:3},
    {entry_key:'unknown-category',part:1,status:'retired',known_faults:null,recorded_order:1},
  ],{});
  assert.deepEqual(view.groups[0].ranked.map(x=>x.key),['scored']);
  assert.equal(view.groups[0].ranked[0].club,'CAE');
  assert.deepEqual(view.groups[0].terminal.map(x=>[x.key,x.first.status,x.rank]),[['second','eliminated',2],['first','retired',3]]);
  assert.deepEqual(view.groups[1].terminal.map(x=>[x.key,x.rank]),[['unknown-category',undefined]]);
  assert.equal(view.pending.length,0);
});

test('TOD without an optimal time sorts by faults then ascending time, without assigning places',()=>{
  const rows=[
    shot('four',4,65),shot('zero-slow',0,72),shot('zero-fast',0,57),
    shot('zero-no-time',0,0,{mark:null}),shot('eight',8,50),
    shot('unknown',0,0,{mark:null}),shot('due',0,0,{mark:null}),
    shot('missing-category',0,50,{category:''}),shot('retired',0,0,{mark:null}),
    shot('no-show',0,0,{mark:null,absent:true}),
  ];
  const view=liveStandings({name:'0,90 m · TOD'},rows,[
    {entry_key:'zero-no-time',part:1,status:'pending',known_faults:0},
    {entry_key:'unknown',part:1,status:'pending',known_faults:null},
    {entry_key:'retired',part:1,status:'retired',known_faults:null},
  ],{});
  assert.equal(view.isTod,true);
  assert.equal(view.todUsesOptimal,false);
  assert.deepEqual(view.groups[0].ranked.map(r=>[r.key,r.rank,r.first.faults,r.first.seconds]),[
    ['zero-fast',undefined,0,57],['zero-slow',undefined,0,72],['zero-no-time',undefined,0,null],
    ['four',undefined,4,65],['eight',undefined,8,50],
  ]);
  assert.deepEqual(view.pending.map(r=>[r.key,r.reason]),[
    ['unknown','Pendiente'],['due','Sin resultado'],['missing-category','Sin categoría'],
  ]);
  assert.deepEqual(view.groups[0].terminal.map(r=>[r.key,r.rank]),[['retired',undefined]]);
});

test('TOD with the saved shared optimal sorts by faults, proximity, then shorter time when equally close',()=>{
  const rows=[
    shot('zero-far',0,55,{category:'3MY'}),shot('zero-over',0,69.11,{category:'3MY'}),
    shot('four-exact',4,68,{category:'3MY'}),shot('zero-under',0,66.89,{category:'3MY'}),
    shot('zero-exact',0,68,{category:'3MY'}),shot('unknown-time',0,0,{category:'3MY',mark:null}),
    shot('excess-allowed',0,79,{category:'3MY'}),
  ];
  const view=liveStandings({name:'0,90 m · TOD'},rows,[{entry_key:'unknown-time',part:1,status:'pending',known_faults:0}],
    {'1':{sharedAllowed:78,sharedOptimal:68}});
  assert.equal(view.todUsesOptimal,true);
  assert.deepEqual(view.optimalTimes,[{group:'shared',seconds:68}]);
  assert.deepEqual(view.groups[0].ranked.map(r=>[r.key,r.first.faults]),[
    ['zero-exact',0],['zero-under',0],['zero-over',0],['zero-far',0],['unknown-time',0],
    ['excess-allowed',1],['four-exact',4],
  ]);
});

test('TOD uses each group’s optimal time and retains category separation',()=>{
  const rows=[shot('school-nearer-third',0,68,{category:'Escuela Mayor'}),shot('school-on-optimal',0,64,{category:'Escuela Mayor'}),
    shot('third-nearer-school',0,64,{category:'Tercera Mayor'}),shot('third-on-optimal',0,68,{category:'Tercera Mayor'})];
  const view=liveStandings({name:'0,90 m · TOD'},rows,[],{'1':{schoolOptimal:64,thirdOptimal:68}});
  assert.deepEqual(view.optimalTimes,[{group:'school',seconds:64},{group:'third',seconds:68}]);
  assert.deepEqual(view.groups.map(g=>g.ranked.map(r=>r.key)),[
    ['school-on-optimal','school-nearer-third'],['third-on-optimal','third-nearer-school'],
  ]);
});

test('2FE uses aggregate penalties and second-phase time within each category, even without time limits', () => {
  const rows = [
    shot('more-faults', 4, 29, {}, [4, 31]), shot('fast', 4, 47, {}, [0, 34]),
    shot('slow', 0, 30, {}, [4, 39]), shot('tied', 0, 35, {}, [4, 34]),
    shot('clear', 0, 40, {}, [0, 45]), shot('another-category', 4, 30, {category:'Segunda'}, [4, 40]),
    shot('first-only', 0, 42), shot('time-missing', 0, 40, {}, [0, 0]), shot('out', 0, 39),
  ];
  const view = liveStandings({name:'1,10 m · 2 fases especiales',description:'Modalidad 2FE'}, rows,
    [{entry_key:'out',part:2,status:'eliminated',known_faults:null}], {});
  assert.equal(view.configured, true);
  assert.deepEqual(view.groups.map(g => g.ranked.map(r => [r.key, r.rank])), [
    [['clear',1],['fast',2],['tied',2],['slow',4],['more-faults',5]], [['another-category',1]],
  ]);
  assert.deepEqual(view.pending.map(r => r.key), ['first-only','time-missing']);
  assert.deepEqual(view.groups[0].terminal.map(r=>[r.key,r.rank]), [['out',undefined]]);
});

test('2FE can be detected from title alone, and each time limit contributes penalties', () => {
  const rows = [shot('over-in-both',0,39.01,{},[0,38.01]),shot('within',0,39,{},[0,38])];
  const view = liveStandings({name:'1,10 m · Doble faz especial'}, rows, [], {1:{sharedAllowed:39},2:{sharedAllowed:38}});
  assert.equal(view.labels.first,'Fase 1');
  assert.equal(view.twoPhases,true);
  assert.deepEqual(view.groups[0].ranked.map(r => [r.key,r.rank,r.first.faults,r.second.faults]), [['within',1,0,0],['over-in-both',2,1,1]]);
  assert.equal(liveStandings({name:'2 fases',description:'Doble faz común'},rows,[],{}).configured,true);
});

test('2FE ranks by total and phase two when first-phase time was not observed', () => {
  const rows=[shot('clear-slower',0,35,{},[0,39]),shot('fault-untimed',4,null,{},[0,30]),
    shot('clear-untimed',0,null,{},[0,32]),shot('first-only',4,null)];
  const result=liveStandings({name:'2FE'},rows,[],{1:{sharedAllowed:34}});
  assert.deepEqual(result.groups[0].ranked.map(row=>[row.key,row.rank,row.first.seconds,row.first.faults]),
    [['clear-untimed',1,null,0],['clear-slower',2,35,1],['fault-untimed',3,null,4]]);
  assert.deepEqual(result.pending.map(row=>[row.key,row.first.seconds]),[['first-only',null]]);
});

test('2F ranks completed clear qualifiers by second mark and never invents a first-time tiebreak', () => {
  const rows=[shot('second-clear',0,null,{},[0,38]),shot('second-fault',0,null,{},[4,33]),
    shot('nonqualifier',4,null),shot('still-incomplete',0,null),shot('over-in-first',0,47,{},[0,30])];
  const result=liveStandings({name:'Doble Faz'},rows,[],{1:{sharedAllowed:45}});
  assert.deepEqual(result.groups[0].ranked.map(row=>[row.key,row.rank]),
    [['second-clear',1],['second-fault',2],['nonqualifier',undefined],['still-incomplete',undefined],['over-in-first',undefined]]);
  assert.equal(liveStandings({name:'1D'},[shot('untimed',0,null,{qualified:true},[0,33])],[],{}).groups.length,0);
});

test('1D keeps qualified riders unranked in entrance order until each completes the jump-off',()=>{
  const rows = [
    shot('first-starter',0,70,{qualified:true}),
    shot('quickest-starter',0,51,{qualified:true}),
    shot('third-starter',0,61,{qualified:true}),
    shot('not-confirmed',0,59),
    shot('with-faults',4,53),
  ];
  const stage = (entries: StandingsEntry[]) => liveStandings({name:'1,45 m · 1D'},entries,[],{}).groups[0];
  const before = stage(rows);
  assert.deepEqual(before.waiting.map(r=>[r.key,r.rank,r.first.seconds]), [
    ['first-starter',undefined,70],['quickest-starter',undefined,51],['third-starter',undefined,61],['not-confirmed',undefined,59],
  ]);
  assert.deepEqual(before.ranked, []);
  assert.deepEqual(before.initial.map(r=>[r.key,r.rank]), [['with-faults',5]]);

  rows[1] = shot('quickest-starter',0,51,{qualified:true},[0,34]);
  const during = stage(rows);
  assert.deepEqual(during.ranked.map(r=>[r.key,r.rank,r.second.seconds]), [['quickest-starter',1,34]]);
  assert.deepEqual(during.waiting.map(r=>[r.key,r.rank]), [['first-starter',undefined],['third-starter',undefined],['not-confirmed',undefined]]);
});

test('1D ranks a sole clear first, then reserves the clear places on a second clear in the same category', ()=>{
  const first = shot('one',0,75,{qualified:true});
  const faults = shot('four',4,53);
  const next = shot('eight',8,55);
  const other = shot('other-category',0,49,{category:'Segunda'});
  const initial = liveStandings({name:'1,45 m · 1D'},[first,faults,next,other],[],{}).groups;
  assert.deepEqual(initial[0].ranked.map(r=>[r.key,r.rank]),[['one',1],['four',2],['eight',3]]);
  assert.deepEqual(initial[0].waiting,[]);
  const after = liveStandings({name:'1,45 m · 1D'},[first,faults,next,other,shot('two',0,52)],[],{}).groups;
  assert.deepEqual(after[0].waiting.map(r=>[r.key,r.rank]),[['one',undefined],['two',undefined]]);
  assert.deepEqual(after[0].initial.map(r=>[r.key,r.rank]),[['four',3],['eight',4]]);
  assert.deepEqual(after[1].ranked.map(r=>[r.key,r.rank]),[['other-category',1]]);
});

test('DR second-round entry queue reverses first-round total faults and elapsed time, and preserves ties', () => {
  const rows = [
    shot('clear',0,50,{qualified:true}),
    shot('slow-four',4,65,{qualified:true},[0,44]),
    shot('fast-four-a',4,60,{qualified:true}),
    shot('unselected',12,60),
    shot('fast-four-b',4,60,{qualified:true}),
    shot('time-faults',0,75.2,{qualified:true}),
    shot('not-yet',0,null,{qualified:true}),
    shot('absent',12,60,{qualified:true,absent:true}),
    shot('no-initial-mark',0,55,{qualified:true}),
    shot('retired-second',0,52,{qualified:true}),
  ];
  const view = liveStandings({name:'1,20 m · DR', liveFormat:'double_round'},rows,[
    {entry_key:'no-initial-mark',part:1,status:'retired',known_faults:null},
    {entry_key:'retired-second',part:2,status:'retired',known_faults:null},
  ],{'1':{sharedAllowed:70}});
  assert.deepEqual(view.secondRoundOrder.map(row=>[row.key,row.first.faults,row.rank]), [
    ['time-faults',6,undefined], ['slow-four',4,undefined], ['fast-four-a',4,undefined],
    ['fast-four-b',4,undefined], ['retired-second',0,undefined], ['clear',0,undefined],
  ]);
  assert.equal(view.secondRoundOrder[1].second.seconds,44);
  assert.equal(view.secondRoundOrder[4].second.status,'retired');
  assert.equal(liveStandings({name:'1,20 m · 1D'},rows,[],{}).secondRoundOrder.length,0);
});

test('public DR hides ranks until round two starts and preserves cutoff positions', () => {
  const rules = { name:'1,20 m · DR', liveFormat:'double_round' };
  const options = {rankDoubleRound:true};
  const qualified = {qualified:true};
  const initial = [shot('best',0,53,qualified),shot('middle',0,56,qualified),shot('third',4,56,qualified),
    shot('outside-first',4,63),shot('outside-tie',4,63),shot('outside-last',8,59)];
  const incomplete = [...initial,{...shot('not-ridden',0,50),mark:null}];
  const early = liveStandings(rules,incomplete,[],{},options);
  assert.equal(early.secondRoundPublished,false);
  assert.deepEqual(early.groups[0].ranked.map(r=>r.key),['best','middle','third','outside-first','outside-tie','outside-last']);
  assert(early.groups[0].ranked.every(r=>r.rank===undefined));
  const eliminated = liveStandings(rules,incomplete,[
    {entry_key:'not-ridden',part:1,status:'eliminated',known_faults:null},
  ],{},options);
  assert.equal(eliminated.secondRoundPublished,true);
  assert.deepEqual(eliminated.groups[0].terminal.map(r=>[r.key,r.rank]),[['not-ridden',undefined]]);
  const absent = liveStandings(rules,[...initial,{...shot('absent',0,50,{absent:true}),mark:null}],[],{},options);
  assert.equal(absent.secondRoundPublished,true);
  const before = liveStandings(rules, initial, [], {}, options);
  assert.equal(before.secondRoundPublished,true);
  assert.equal(before.secondRoundStarted,false);
  assert.deepEqual(before.groups[0].ranked.map(row=>[row.key,row.rank]),[
    ['outside-first',undefined],['outside-tie',undefined],['outside-last',undefined],
  ]);
  assert.deepEqual(before.secondRoundOrder.map(row=>row.key),['third','middle','best']);
  const onlyPending = liveStandings(rules, initial,
    [{ entry_key:'third',part:2,status:'pending',known_faults:null }],{},options);
  assert.equal(onlyPending.secondRoundStarted,false);
  assert.deepEqual(onlyPending.groups[0].ranked.map(r=>r.rank),[undefined,undefined,undefined]);

  const during = liveStandings(rules, initial.map(row=>row.key==='third'?shot('third',4,56,qualified,[0,39]):row),[],{},options);
  assert.equal(during.secondRoundStarted,true);
  assert.deepEqual(during.groups[0].ranked.map(row=>[row.key,row.rank]),[['third',1]]);
  assert.deepEqual(during.secondRoundWaiting.map(row=>[row.key,row.first.faults,row.first.seconds,row.rank]),[
    ['middle',0,56,undefined],['best',0,53,undefined],
  ]);
  assert.deepEqual(during.groups[0].initial.map(row=>[row.key,row.rank]),[
    ['outside-first',4],['outside-tie',4],['outside-last',6],
  ]);

  const after = liveStandings(rules, [
    shot('best',0,53,qualified,[4,43]),shot('middle',0,56,qualified,[0,49]),shot('third',4,56,qualified,[0,39]),
    ...initial.slice(3),
  ],[],{},options);
  assert.deepEqual(after.groups[0].ranked.map(row=>[row.key,row.rank]),[['middle',1],['third',2],['best',3]]);
  assert.deepEqual(after.groups[0].initial.map(row=>[row.key,row.rank]),during.groups[0].initial.map(row=>[row.key,row.rank]));
  assert.equal(after.secondRoundWaiting.length,0);
  assert.equal(liveStandings(rules,initial,[],{}).groups[0].ranked[0].rank,undefined);
});

test('a DR retirement opens round two and reserves the last qualifying place', () => {
  const rows = [shot('retired',0,54,{qualified:true}),shot('waiting',0,55,{qualified:true}),shot('outside',8,60)];
  const view=liveStandings({name:'DR'},rows,[{entry_key:'retired',part:2,status:'retired',known_faults:null}],{},{rankDoubleRound:true});
  assert.equal(view.secondRoundStarted,true);
  assert.deepEqual(view.secondRoundWaiting.map(row=>row.key),['waiting']);
  assert.deepEqual(view.groups[0].initial.map(row=>row.rank),[3]);
  assert.deepEqual(view.groups[0].secondTerminal?.map(row=>[row.key,row.rank]),[['retired',2]]);
});

test('TC ranks only by adjusted time, with an explicit penalty of 3 or 4 seconds per knockdown', () => {
  const rows=[shot('one',1,54.24),shot('zero',0,57.5),shot('two',2,52.0),shot('pending',1,null),
    shot('retained-status',0,null),shot('tie',0,57.24)];
  const outcomes:LiveOutcome[]=[{entry_key:'retained-status',part:1,status:'eliminated',known_faults:null}];
  const three=liveStandings({name:'1,20 m · TC'},rows,outcomes,{'1':{knockdownSeconds:3,sharedAllowed:53}});
  assert.equal(three.tableC,true);
  assert.equal(three.twoPhases,false);
  assert.deepEqual(three.groups[0].ranked.map(r=>[r.key,r.first.seconds,r.rank]),[
    ['one',57.24,1],['tie',57.24,1],['zero',57.5,3],['two',58,4],
  ]);
  assert.deepEqual(three.groups[0].terminal.map(r=>[r.key,r.rank]),[['retained-status',undefined]]);
  assert.equal(three.pending[0].key,'pending');
  const four=liveStandings({description:'Tabla C'},rows,outcomes,{'1':{knockdownSeconds:4}});
  assert.deepEqual(four.groups[0].ranked.map(r=>[r.key,r.first.seconds]),[
    ['tie',57.24],['zero',57.5],['one',58.24],['two',60],
  ]);
  const unknown=liveStandings({name:'TC'},rows,outcomes,{});
  assert.equal(unknown.knockdownSeconds,null);
  assert.equal(unknown.groups[0].ranked.length,0);
});

test('DR manual round-two ordering changes the queue, not the ranking or cutoff places',()=>{
  const mk=(key:string,f:number,s:number,second?:[number,number])=>shot(key,f,s,{qualified:true},second);
  const entries=[mk('a',0,55,[4,38]),mk('b',4,59,[4,40]),mk('c',0,56),shot('outside',8,64)];
  const rules={name:'1,20 m · DR'};
  const actual=liveStandings(rules,entries,[],{},{rankDoubleRound:true,doubleRoundOrder:['a','b','c']});
  assert.deepEqual(actual.secondRoundOrder.map(x=>x.key),['a','b','c']);
  assert.deepEqual(actual.groups[0].ranked.map(x=>[x.key,x.rank]),[['a',1],['b',2]]);
  assert.deepEqual(actual.groups[0].initial.map(x=>[x.key,x.rank]),[['outside',4]]);
  assert.deepEqual(actual.secondRoundWaiting.map(x=>x.key),['c']);
});

test('a DR cutoff can preview every eligible entry before anyone is picked using published total faults', () => {
  const entries = [shot('fast',0,49),shot('slow',0,51),shot('knockdown',4,59),shot('over-time',0,68.22),
    shot('incomplete',0,null),shot('absent',8,57,{absent:true}),shot('eliminated',0,64)];
  const view=liveStandings({name:'DR'},entries,[{entry_key:'eliminated',part:1,status:'eliminated',known_faults:null}],
    {'1':{sharedAllowed:61}});
  assert.deepEqual(view.doubleRoundCandidates.map(row=>[row.key,row.first.faults]),[['over-time',8],['knockdown',4],['slow',0],['fast',0]]);
  assert.equal(view.secondRoundOrder.length,0);
});

test('second-stage panels can show the stored first round with time faults and outcomes', () => {
  const rows=[shot('ready',4,72.13,{qualified:true},[0,41]),shot('unknown',0,null,{mark:null}),shot('retired',0,null)];
  for (const name of ['1,45 m · DR','1,45 m · 1D']) {
    const view=liveStandings({name},rows,[{entry_key:'retired',part:1,status:'retired',known_faults:4}],{1:{sharedAllowed:72}});
    assert.deepEqual(view.firstScores.get('ready'),{faults:5,seconds:72.13});
    assert.deepEqual(view.firstScores.get('unknown'),{faults:null,seconds:null});
    assert.deepEqual(view.firstScores.get('retired'),{faults:4,seconds:null,status:'retired'});
  }
});

test('DR Solo faltas starts worst to best, keeps R1 order within tied faults, and shares places', () => {
  const rows=[
    shot('p:8',0,68,{qualified:true},[0,40]),
    shot('p:2',0,51,{qualified:true},[0,32]),
    shot('p:5',4,52,{qualified:true},[0,31]),
    shot('p:3',0,54,{qualified:true},[4,33]),
    shot('p:7',8,44),
    shot('p:1',8,53),
  ];
  const view=liveStandings({name:'1,40 m · DR'},rows,[],{doubleRoundMode:'faults_only'},{rankDoubleRound:true});
  assert.deepEqual(view.doubleRoundCandidates.map(x=>x.key),['p:7','p:1','p:5','p:8','p:2','p:3']);
  assert.deepEqual(view.secondRoundOrder.map(x=>x.key),['p:5','p:8','p:2','p:3']);
  const customized=liveStandings({name:'1,40 m · DR'},rows,[],{doubleRoundMode:'faults_only'},{
    rankDoubleRound:true,doubleRoundOrder:['p:3','p:2','p:8','p:5'],
  });
  assert.deepEqual(customized.secondRoundOrder.map(x=>x.key),['p:3','p:2','p:8','p:5']);
  assert.deepEqual(view.groups[0].ranked.map(x=>[x.key,x.rank]),[['p:8',1],['p:2',1],['p:5',3],['p:3',3]]);
  assert.deepEqual(view.groups[0].initial.map(x=>[x.key,x.rank]),[['p:7',5],['p:1',5]]);
  const standard=liveStandings({name:'1,40 m · DR'},rows,[],{},{rankDoubleRound:true});
  assert.deepEqual(standard.secondRoundOrder.map(x=>x.key),['p:5','p:8','p:3','p:2']);
  assert.deepEqual(standard.groups[0].ranked.map(x=>[x.key,x.rank]),[['p:2',1],['p:8',2],['p:5',3],['p:3',4]]);
});

test('NSP counts as a completed stage, with a place only for a qualified R2', () => {
  const rows = [shot('p:1',0,60,{qualified:true},[0,35]),shot('p:2',0,52,{qualified:true}),shot('p:3',0,0,{mark:null})];
  const outcomes:LiveOutcome[]=[
    {entry_key:'p:3',part:1,status:'no_show',known_faults:null},
    {entry_key:'p:2',part:2,status:'no_show',known_faults:null},
  ];
  const results=liveStandings({name:'DR'},rows,outcomes,{},{rankDoubleRound:true});
  assert.equal(results.secondRoundStarted,true);
  assert.deepEqual(results.secondRoundWaiting,[]);
  assert.deepEqual(results.groups[0].ranked.map(row=>[row.key,row.rank]),[['p:1',1]]);
  assert.deepEqual(results.groups[0].terminal.map(row=>[row.key,row.rank]),[['p:3',undefined]]);
  assert.deepEqual(results.groups[0].secondTerminal?.map(row=>[row.key,row.rank]),[['p:2',2]]);
  const direct=liveStandings({name:'TD'},rows,outcomes.filter(row=>row.part===1),{});
  assert.equal(direct.groups[0].terminal[0].rank,undefined);
  assert.deepEqual(direct.groups[0].terminal[0].first,{faults:null,seconds:null,status:'no_show'});
});

test('DR and 1D put R2 ELIM, RET and NSP at the last qualifying place, before nonqualifiers',()=>{
  for(const name of ['1,50 m · DR','1,50 m · 1D']){
    const rows = Array.from({length:20},(_,i)=>i<17
      ? shot('q'+i,0,64,{qualified:true},[0,45+i])
      : shot('q'+i,0,64,{qualified:true}));
    rows.push(shot('outside',4,66));
    for(const doubleRoundMode of [undefined,'faults_only'] as const){
      const outcomes:LiveOutcome[] = [
        {entry_key:'q17',part:2,status:'eliminated',known_faults:null},
        {entry_key:'q18',part:2,status:'retired',known_faults:null},
        {entry_key:'q19',part:2,status:'no_show',known_faults:null},
      ];
      const {groups:[g]}=liveStandings({name},rows,outcomes,{doubleRoundMode},{rankDoubleRound:true});
      assert.deepEqual(g.secondTerminal?.map(row=>[row.key,row.rank,row.second.status]),
        [['q17',20,'eliminated'],['q18',20,'retired'],['q19',20,'no_show']]);
      assert.deepEqual(g.initial.map(row=>[row.key,row.rank]),[['outside',21]]);
      assert.deepEqual(g.terminal,[]);
    }
  }
});
