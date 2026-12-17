import assert from 'node:assert/strict';
import test from 'node:test';
import { frontendEnvironment } from '../src/lib/frontendEnvironment.ts';

test('public hosts always disable OBS simulation and label analytics production', () => {
  for (const host of ['equidate.com.ar', 'www.equidate.com.ar', 'equidatecal.netlify.app']) {
    for (const context of ['', 'branch-deploy', 'deploy-preview', 'production', 'dev']) {
      assert.equal(frontendEnvironment(host, context), 'production');
    }
  }
});

test('only development and preview environments opt in', () => {
  assert.equal(frontendEnvironment('main--equidatecal.netlify.app'), 'test');
  assert.equal(frontendEnvironment('localhost'), 'test');
  assert.equal(frontendEnvironment('unknown.example'), 'production');
  assert.equal(frontendEnvironment('preview.example', 'deploy-preview'), 'test');
  assert.equal(frontendEnvironment('branch.example', 'branch-deploy'), 'test');
  assert.equal(frontendEnvironment('alias.example', 'production'), 'production');
});
