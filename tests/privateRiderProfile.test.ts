import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { privateRiderMarks, sortPrivateResults, filterPrivateResults, groupPrivateUpcoming, isPrivateRiderPath, isPrivateRiderPortal, privateRiderPath, privateRiderSlugFromPath, privateRiderDate, privateRiderRank, privateRiderStartList, privateRiderResultsPath, privateRiderTime, readPrivateRiderSession, savePrivateRiderSession } from '../src/utils/privateRiderProfile.ts';

test('private route matches only its exact path, with optional trailing slash', () => {
 assert.equal(isPrivateRiderPath('/matias-albarracin'),true);
 assert.equal(isPrivateRiderPath('/matias-albarracin/'),true);
 assert.equal(isPrivateRiderPath('/matias-albarracin/fotos'),false);
 assert.equal(isPrivateRiderPath('/matias-albarracin-jr'),false);
});

test('roster-generated profile URLs accept only a valid exact slug and preserve the old Matías link', () => {
 assert.equal(privateRiderPath('matias-albarracin'),'/matias-albarracin');
 assert.equal(privateRiderPath('jinete-ejemplo-42'),'/perfil/jinete-ejemplo-42');
 assert.equal(privateRiderSlugFromPath('/perfil/jinete-ejemplo-42/'),'jinete-ejemplo-42');
 for (const path of ['/perfil','/perfil/','/perfil/Jinete','/perfil/jinete.ejemplo','/perfil/jinete%2Fejemplo','/perfil/jinete-hijo/interno','/perfil/abc--def','/perfil/'+'x'.repeat(101)]) {
  assert.equal(privateRiderSlugFromPath(path),undefined,path);
 }
});

const base = { date:'2026-12-19', event:'Concurso prueba', arena:'Césped', class_name:'1,40 m', class_number:'04', horse:'Caballo de prueba' };
test('groups upcoming binomios only when date, contest, arena and class agree', () => {
 const a = {...base, entry_number:'1'};
 const b = {...base, entry_number:'3', horse:'Otro caballo'};
 const c = {...base, entry_number:'5', arena:'Arena'};
 const d = {...base, entry_number:'6', class_number:'05'};
 assert.deepEqual(groupPrivateUpcoming([a,b,c,d]),[[a,b],[c],[d]]);
});
test('filters by horse and year without altering official results or converting statuses', () => {
 const first = {...base,rank:'1'};
 const second = {...base,rank:'RET',date:'2025-12-19'};
 const other = {...base,rank:'2',horse:'Otro caballo'};
 assert.deepEqual(filterPrivateResults([first,second,other],base.horse,'2026'),[first]);
 assert.equal(privateRiderDate(base.date),'19/12/2026');
 assert.equal(privateRiderRank(first.rank),'1°');
 assert.equal(privateRiderRank(second.rank),'RET');
});
test('labels times and only links to same-origin start list paths', () => {
 assert.equal(privateRiderTime('12:40:00','estimated'),'12:40 aprox.');
 assert.equal(privateRiderTime('16:50','official'),'16:50 oficial');
 assert.equal(privateRiderTime('25:00','official'),'');
 assert.equal(privateRiderStartList('//example.com'),undefined);
 assert.equal(privateRiderStartList('/nacionales-cha/start-list/5603aa45-16c3-41ea-a123-ed37df870c30'),'/nacionales-cha/start-list/5603aa45-16c3-41ea-a123-ed37df870c30');
});

test('sorts numeric places with ties intact and non-places last; horse order is separate', () => {
 const rows = [{...base, rank:'12',horse:'Álamo'}, {...base,rank:'2',horse:'Zorzal'},
   {...base,rank:'ELIM',horse:'Bayo'}, {...base,rank:'2',horse:'Álamo',date:'2024-12-19'}];
 assert.deepEqual(sortPrivateResults(rows,'rank').map(r=>r.rank),['2','2','12','ELIM']);
 assert.deepEqual(sortPrivateResults(rows,'rank').slice(0,2).map(r=>r.horse),['Zorzal','Álamo']);
 assert.deepEqual(sortPrivateResults(rows,'horse').map(r=>r.horse),['Álamo','Álamo','Bayo','Zorzal']);
 assert.equal(rows[0].rank,'12');
});

test('private profile shows the same compact sequences as OBS', () => {
 const first = {label:'Recorrido 1',faults:'0',time:'65,81'};
 const second = {label:'Recorrido 2',faults:'4',time:'58.80'};
 assert.equal(privateRiderMarks({marks:[first,second]}).text,'0 / 65,81 / 4 / 58,80');
 assert.equal(privateRiderMarks({marks:[first]}).text,'0 / 65,81');
 assert.equal(privateRiderMarks({marks:[first,{...second,label:'Desempate'}]}).text,'0 / 4 / 58,80');
 assert.equal(privateRiderMarks({marks:[{...first,label:'Fase 1'},{...second,label:'Fase 2'}]}).text,'4 / 58,80');
 assert.equal(privateRiderMarks({marks:[{label:'',time:'69,15'}]}).text,'69,15');
 assert.equal(privateRiderMarks({marks:[{label:'',faults:'0'}]}).text,'0 / –');
 assert.equal(privateRiderMarks({}).text,'–');
});

test('accepts only an internal official result route',()=>{
 const uuid='5603aa45-16c3-41ea-a123-ed37df870c30';
 const inside='/nacionales-cha/results/'+uuid;
 assert.equal(privateRiderResultsPath(inside),inside);
 for(const path of ['//example.org'+inside,'https://example.org'+inside,inside+'?private=1',inside+'#footer','/nacionales-cha/start-list/'+uuid,undefined]) {
   assert.equal(privateRiderResultsPath(path),undefined);
 }
});

test('restores per-tab, per-profile session tokens without storing passwords',()=>{
 const values=new Map<string,string>();
 const store={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v)},removeItem:(k:string)=>{values.delete(k)}};
 const token='a'.repeat(64);
 savePrivateRiderSession('matias-albarracin',token,store);
 assert.equal(readPrivateRiderSession('matias-albarracin',store),token);
 assert.equal(readPrivateRiderSession('damian',store),'');
 savePrivateRiderSession('matias-albarracin','',store);
 assert.equal(readPrivateRiderSession('matias-albarracin',store),'');
 savePrivateRiderSession('matias-albarracin','not-a-session-token',store);
 assert.equal(values.size,0);
 const blocked={...store,getItem:()=>{throw Error('blocked')},setItem:()=>{throw Error('blocked')}};
 assert.equal(readPrivateRiderSession('matias-albarracin',blocked),'');
 assert.doesNotThrow(()=>savePrivateRiderSession('matias-albarracin',token,blocked));
});

test('common rider entry is separate from the public rider search and existing private URLs',()=>{
 assert.equal(isPrivateRiderPortal('/jinetes'),true);
 assert.equal(isPrivateRiderPortal('/jinetes/'),true);
 assert.equal(isPrivateRiderPortal('/buscar/jinetes'),false);
 assert.equal(isPrivateRiderPortal('/perfil/damian-3256'),false);
});
