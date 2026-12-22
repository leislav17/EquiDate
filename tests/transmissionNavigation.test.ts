import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTransmissionRoute,transmissionPath,transmissionSelectionAvailable,type TransmissionSelection} from '../src/utils/transmissionNavigation.ts';
import {eventReference,resourceHash,resourceSuffix} from '../src/utils/navigation.ts';
import {resolveShareTitle} from '../src/utils/shareMetadata.ts';

const event={id:'event-1',slug:'nacionales-cha',name:'Campeonatos finales',status:'published'};
const dayId='day-1',arenaId='cesped';
const kinds=['start-list','live-results','championship-live-results','results','document'] as const;

test('every selected panel shares a portable URL keeping day, arena and class/document together',()=>{
  for(const kind of kinds){
    const selection={kind,id:'class-41'};
    const path=transmissionPath(event,{dayId,arenaId,selection});
    const location={pathname:path,search:'',hash:''};
    const resource=resourceHash(location);
    assert.equal(path,`/nacionales-cha/transmission/day-1/cesped/${kind}/class-41`);
    assert.equal(eventReference(location),'nacionales-cha');
    assert.equal(resourceSuffix(resource),path.replace('/nacionales-cha',''));
    assert.deepEqual(parseTransmissionRoute(resource.slice('#transmission/'.length)),{dayId,arenaId,selection});
  }
});

test('old track links and routes without arena remain compatible; malformed panels fall back to the agenda',()=>{
  assert.deepEqual(parseTransmissionRoute('day-1'),{dayId});
  assert.deepEqual(parseTransmissionRoute('day-1/cesped'),{dayId,arenaId,selection:undefined});
  assert.deepEqual(parseTransmissionRoute('day-1/live-results/class-41'),{dayId,arenaId:undefined,selection:{kind:'live-results',id:'class-41'}});
  assert.deepEqual(parseTransmissionRoute('day-1/cesped/unknown/class-41'),{dayId,arenaId,selection:undefined});
  assert.equal(parseTransmissionRoute('day-1/cesped/live-results/').selection,undefined);
  assert.equal(parseTransmissionRoute('day-1/cesped/live-results/class-41/extra').selection,undefined);
  assert.equal(parseTransmissionRoute('day-1/cesped/live-results/%2F').selection,undefined);
  assert.equal(transmissionPath(event,{dayId,arenaId}),'/nacionales-cha/transmission/day-1/cesped');
});

test('direct links never open a class or document from a different track, day, or competition',()=>{
  const track={eventId:event.id,date:'2026-12-20',arenaId};
  const matching={id:'class-41',...track};
  const classes=[matching,{id:'wrong-track',...track,arenaId:'arena'},{id:'wrong-day',...track,date:'2026-12-19'},{id:'wrong-event',...track,eventId:'event-2'}];
  const documents=[{id:'doc',eventId:track.eventId,eventDate:track.date,classId:'class-41'},{id:'wrong-doc',eventId:track.eventId,eventDate:track.date,classId:'wrong-track'}];
  for(const kind of ['start-list','live-results','championship-live-results','results'] as const){
    assert.equal(transmissionSelectionAvailable({kind,id:'class-41'},track,classes,documents),true);
    for(const id of ['wrong-track','wrong-day','wrong-event','not-found']) assert.equal(transmissionSelectionAvailable({kind,id},track,classes,documents),false);
  }
  assert.equal(transmissionSelectionAvailable({kind:'document',id:'doc'},track,classes,documents),true);
  assert.equal(transmissionSelectionAvailable({kind:'document',id:'wrong-doc'},track,classes,documents),false);
});

test('share previews distinguish transmission with live results and with championship standings',()=>{
  for(const [kind,title] of [
    ['live-results','EquiDate | Transmisión en vivo y resultados en vivo · Campeonatos finales'],
    ['championship-live-results','EquiDate | Transmisión en vivo y campeonato en vivo · Campeonatos finales']
  ] as const){
    const selection: TransmissionSelection={kind,id:'class-41'};
    const pathname=transmissionPath(event,{dayId,arenaId,selection});
    assert.equal(resolveShareTitle({pathname,search:'',hash:''},[event]),title);
  }
});
