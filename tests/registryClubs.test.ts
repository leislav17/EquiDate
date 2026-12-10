import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clubDirectory,knownRegistryClub,registryClub,registryClubSearch} from '../src/utils/registryClubs.ts';
import {compareRegistryFields} from '../src/utils/numberedRegistry.ts';

test('confirmed clubs resolve both the acronym and the full name without matching partial codes',()=>{
 const americano={name:'Club Hípico Americano',abbreviation:'CHAM'};
 const argentino={name:'Club Hípico Argentino',abbreviation:'CHA'};
 for(const value of ['CHAM','C.H.A.M.','club hipico americano','CH Americano'])assert.deepEqual(registryClub(value).name,americano.name);
 for(const value of ['CHA','C.H.A.','Club Hípico Argentino'])assert.deepEqual(registryClub(value).name,argentino.name);
 assert.equal(knownRegistryClub('CH')?.name,undefined);
 assert.equal(knownRegistryClub('CHA Sur')?.name,undefined);
 assert.equal(registryClub('Club Ejemplo').abbreviation,null);
 assert.equal(registryClub(null).name,'');
 assert.match(registryClubSearch('CHAM'),/Club Hípico Americano/);
 assert.match(registryClubSearch('Club Hipico Argentino'),/CHA/);
 assert.equal(clubDirectory(['CHAM','Club Hipico Americano','CHA','Club Ejemplo','SIN CLUB']).length,3);
 assert.deepEqual(compareRegistryFields({name:'Demo',category:null,club:'CHAM'},{name:'Demo',category:null,club:americano.name}),[]);
});
