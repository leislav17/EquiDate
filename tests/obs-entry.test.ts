import test from 'node:test';
import assert from 'node:assert/strict';
import type { ObsData } from '../src/utils/obsLive.ts';
import { compactCategoryList } from '../src/utils/displayCatalog.ts';
import { isObsEntryLogo, normalizeObsEntryOptions, obsEntryActivePair, obsEntryOrderLabel, obsEntryRiderCaption, effectiveObsEntryOptions, obsEntryLabels, obsEntrySourceUrl, obsEntryUrl, obsLogoFilename, obsUploadedLogoChoice, obsUploadedLogoPath, readObsEntryOptions } from '../src/utils/obsEntry.ts';

const classId='de96a7ca-0f26-4648-a4c5-81732f13b6ca';
const logo='abca7bdc-0f26-4648-a4c5-81732f13b6ca';
test('OBS entry overrides travel with a copied URL without requiring the operator session',()=>{
  const opts={title:'  Final 1,00 m & Copa ',categories:'Tercera Mayor / Menor',broadcaster:logo,club:''};
  const url=obsEntryUrl('https://test.example',classId,opts);
  assert.equal(url.pathname,'/obs/zocalo/'+classId);
  assert.equal(url.searchParams.has('vista'),false);
  assert.deepEqual(readObsEntryOptions(url.searchParams),{...opts,title:'Final 1,00 m & Copa'});
  assert.ok(obsEntryUrl('https://test.example',classId,opts,true).searchParams.has('vista'));
});
test('blank fields use the trial title and the current pair category',()=>{
  const opts=normalizeObsEntryOptions({title:'  ',categories:'  '});
  assert.deepEqual(obsEntryLabels(opts,'1,00 m · Final','Tercera Menor'),{title:'1,00 m · Final',categories:'TERCERA MENOR'});
  assert.equal(obsEntryUrl('https://test.example',classId,opts).search,'');
});
test('manual override text is bounded and logo params are IDs, not URLs',()=>{
  const opts=readObsEntryOptions(new URLSearchParams({prueba:'ñ'.repeat(90),transmision:'https://example.test/a.png'}));
  assert.equal(opts.title.length,80);
  assert.equal(opts.broadcaster,'');
  assert.equal(isObsEntryLogo({id:logo,name:'a',image_url:'https://example.test/a.png'}),true);
  assert.equal(isObsEntryLogo({id:logo,name:'a',image_url:'javascript:alert(1)'}),false);
  assert.equal(isObsEntryLogo({id:logo,name:'a',image_url:'https://user@example.test/a.png'}),false);
});
test('numbered and manual pairs advance, unmark, and ignore absences',()=>{
  const p={position:1,rider:'Uno',horse:'A'}, q={position:2,rider:'Dos',horse:'B'}, m={id:logo,rider:'Manual',horse:'C'};
  assert.equal(obsEntryActivePair([p,q],[m],{current_position:1},null),p);
  assert.equal(obsEntryActivePair([p,q],[m],{current_position:2},null),q);
  assert.equal(obsEntryActivePair([p,q],[m],{current_position:1},{current_manual_id:logo}),m);
  assert.equal(obsEntryActivePair([p,q],[m],{current_position:1,no_shows:[1]},null),null);
  assert.equal(obsEntryActivePair([p,q],[m],{current_position:null},null),null);
  assert.equal(obsEntryActivePair([p,q],[],{current_position:2},{current_manual_id:logo}),null);
});
test('an uploaded logo stays in its contest and survives copying the source link',()=>{
  const file=obsLogoFilename('Escudo Núñez & Cía.WEBP',logo);
  assert.equal(file,logo+'--escudo-nunez-cia.png');
  const selection=obsUploadedLogoChoice(file);
  const url=obsEntryUrl('https://test.example',classId,{title:'',categories:'',broadcaster:'',club:selection});
  assert.equal(readObsEntryOptions(url.searchParams).club,selection);
  assert.equal(obsUploadedLogoPath(classId,selection),classId+'/'+file);
  assert.equal(obsUploadedLogoPath('../otro',selection),'');
  assert.equal(obsUploadedLogoPath(classId,'archivo:../'+file),'');
});
test('saved values, including a reset, override any legacy link without changing the new source URL',()=>{
  const legacy=readObsEntryOptions(new URLSearchParams({prueba:'Texto viejo',categorias:'Segunda'}));
  const empty=normalizeObsEntryOptions(null);
  assert.deepEqual(effectiveObsEntryOptions(null,legacy),legacy);
  assert.deepEqual(effectiveObsEntryOptions(empty,legacy),empty);
  assert.equal(effectiveObsEntryOptions({...empty,title:'Texto nuevo'},legacy).title,'Texto nuevo');
  assert.equal(obsEntrySourceUrl('https://test.example',classId).href,'https://test.example/obs/zocalo/'+classId);
});

test('OBS zócalo displays saved or legacy manual category text without abbreviating it',()=>{
  const legacy=readObsEntryOptions(new URLSearchParams({categorias:'PRIMERA'}));
  assert.equal(obsEntryLabels(effectiveObsEntryOptions(null,legacy),'Prueba','Segunda',compactCategoryList).categories,'PRIMERA');
  const saved=effectiveObsEntryOptions({categories:'Primera / Invitados · Copa'},legacy);
  assert.equal(obsEntryLabels(saved,'Prueba','Segunda',compactCategoryList).categories,'Primera / Invitados · Copa');
  assert.equal(obsEntryLabels(normalizeObsEntryOptions({}), 'Prueba','Segunda',compactCategoryList).categories,'2DA');
});

test('the name line keeps the visible letter or BIS and omits an unassigned number',()=>{
  for (const [entry_label,position,caption] of [
    ['A',17,'A. MATÍAS ALBARRACÍN'],
    [' 1 bis ',2,'1 BIS. MATÍAS ALBARRACÍN'],
    [undefined,12,'12. MATÍAS ALBARRACÍN'],
    [null,null,'MATÍAS ALBARRACÍN'],
    ['',null,'MATÍAS ALBARRACÍN'],
    ['?',3,'MATÍAS ALBARRACÍN'],
  ] as const) {
    const pair={rider:'Matías Albarracín',horse:'Baloubelle',entry_label,position};
    assert.equal(obsEntryRiderCaption(pair.rider,obsEntryOrderLabel(pair,'p:2')),caption);
  }
  assert.equal(obsEntryRiderCaption('(1 bis) Matías Albarracín','1 BIS'),'1 BIS. MATÍAS ALBARRACÍN');
});

test('only double recorrido replaces the initial label with the saved live R2 number',()=>{
  const pair={position:2,entry_label:'1 bis',rider:'Matías Albarracín',horse:'Baloubelle',category:'Primera'};
  const data:ObsData={
    entry:{name:'1,50 m · DR'},versionId:'version',
    entries:[{position:1,rider:'Otro jinete',horse:'Otro caballo',category:'Primera'},pair],
    marks:[
      {position:1,obstacle_faults:4,time_seconds:72,phase2_faults:null,phase2_seconds:null},
      {position:2,obstacle_faults:0,time_seconds:69,phase2_faults:null,phase2_seconds:null},
    ],
    manual:[],noShows:[],manualNoShows:[],qualifiers:['p:version:1','p:version:2'],
    outcomes:[],limits:{doubleRoundMode:'faults_only'},doubleRoundOrder:['p:2','p:1'],
  };
  assert.equal(obsEntryOrderLabel(pair,'p:2',{...data,marks:data.marks.slice(1)}),'1 BIS');
  assert.equal(obsEntryOrderLabel(pair,'p:2',{...data,qualifiers:[]}),'1 BIS');
  assert.equal(obsEntryOrderLabel(pair,'p:2',data),'1');
  assert.equal(obsEntryOrderLabel(pair,'p:2',{...data,doubleRoundOrder:['p:1','p:2']}),'2');
  assert.equal(obsEntryOrderLabel(pair,'p:2',{...data,entry:{name:'1,50 m · 1D'}}),'1 BIS');
  assert.equal(obsEntryOrderLabel(pair,'p:2',{...data,entry:{name:'1,50 m · DC'}}),'1 BIS');
});
