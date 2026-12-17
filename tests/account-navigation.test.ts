import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountModules,accountRole,adminModules,externalContestUrl,externalSection,supportsExternalSection } from '../src/utils/accountNavigation.ts';

test('only verified admins get every admin module; roster editors and external accounts are scoped',()=>{
  assert.deepEqual(accountModules(accountRole(true)).slice(1),Object.values(adminModules));
  assert.deepEqual(accountModules(accountRole(false,{equidate_roster_editor:true})),[adminModules.roster]);
  assert.deepEqual(accountModules(accountRole(false,{equidate_external:true})).map(m=>m.title),
    ['Mis concursos','Resultados en vivo','Gestionar transmisiones']);
  assert.deepEqual(accountModules(accountRole(false,{equidate_admin:true})),[]);
  assert.equal(accountRole(false,{equidate_external:'true'}),null);
  assert.equal(accountRole(true,{equidate_external:true}),'admin');
});

test('external module links select only supported contests, preserving section and escaped event id',()=>{
  const url=new URL(externalContestUrl('assigned 1&2','resultados'),'https://example.test');
  assert.equal(url.pathname,'/admin/mis-concursos');
  assert.equal(url.searchParams.get('externalEvent'),'assigned 1&2');
  assert.equal(externalSection(url.search),'resultados');
  assert.equal(externalSection('?section=admin'),undefined);
  assert.equal(supportsExternalSection('resultados','dressage'),false);
  assert.equal(supportsExternalSection('resultados','jumping'),true);
  assert.equal(supportsExternalSection('resultados',null),true);
  assert.equal(supportsExternalSection('transmisiones','dressage'),true);
});
