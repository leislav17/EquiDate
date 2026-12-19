import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeLiveOptions, type HomeStreamRow } from '../src/utils/homeLiveStreams.ts';

const today='2026-12-19';
const row=(arena:string,sort:number=1,other:Partial<HomeStreamRow>={}):HomeStreamRow=>({
 event_id:'contest', day_id:'current-day', arena_id:arena, youtube_url:'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
 day:{event_date:today}, arena:{name:arena,is_primary:sort===0,sort_order:sort}, ...other,
});
test('home live shortcuts only read current-day configured videos, in arena order',()=>{
 const result=homeLiveOptions([row('Cubierta',2),row('Césped',0),row('Arena',3),row('Arena',3),
 row('Futura',1,{day:{event_date:'2026-12-20'}}),row('Pasada',1,{day:{event_date:'2026-12-18'}}),
 row('Sin streaming',0,{youtube_url:null}),row('No YouTube',0,{youtube_url:'https://example.org'}),
 row('Sin relación',0,{arena:null}),row('Otro concurso',0,{event_id:'otro'})],new Set(['contest']),today);
 assert.deepEqual(result.get('contest')?.map(x=>x.name),['Césped','Cubierta','Arena']);
 assert.equal(result.get('contest')?.[1].href,'#transmission/current-day/Cubierta');
 assert.equal(result.has('otro'),false);
});
test('no transmission shortcut if every candidate is for another day',()=>{
 const result=homeLiveOptions([row('Pista',0,{day:{event_date:'2026-12-18'}})],new Set(['contest']),today);
 assert.equal(result.size,0);
});
