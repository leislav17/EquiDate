import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { transformSync } from 'esbuild';

const endpoints = [
  ['external-assignments', 'live_list', 'live_start', {}],
  ['live-visibility', 'list', 'set', { visible: true }],
  ['double-round', 'list', 'set', { qualified: true, position: 1 }],
] as const;

async function request(slug: string, action: string, user: any, opts: {
  assigned?: boolean; discipline?: string; expired?: boolean; extra?: object;
} = {}) {
  let handler: any;
  const tables: string[] = [];
  const writes: any[] = [];
  const filters: [string,string,unknown][] = [];
  const event = { id: 'event', discipline: opts.discipline ?? 'jumping', end_date: opts.expired ? '2000-01-01' : '2099-01-01' };
  const client = { auth: { getUser: async () => ({ data: { user }, error: null }) }, rpc: async () => ({ data: false }) };
  const service = {
    from(name: string) {
      tables.push(name);
      const query = {
        select: () => query, eq: (key: string, value: unknown) => { filters.push([name,key,value]); return query; }, order: () => query, in: () => query,
        maybeSingle: async () => ({ data: name === 'events' ? event : opts.assigned ? { event } : null }),
        then: (resolve: any) => resolve({ data: [], error: null }),
      };
      return query;
    },
    rpc: async (...args: any[]) => { writes.push(args); return { error: null }; },
  };
  const shared = readFileSync('supabase/functions/_shared/live-access.ts', 'utf8').replace('export function', 'function');
  const source = readFileSync(`supabase/functions/${slug}/index.ts`, 'utf8').replace(/^import .*\n/gm, '');
  const js = transformSync(shared + '\n' + source, { loader: 'ts', target: 'es2022' }).code;
  vm.runInNewContext(js, {
    createClient: (_: string, key: string) => key === 'service' ? service : client,
    Deno: { env: { get: (key: string) => key === 'SUPABASE_SERVICE_ROLE_KEY' ? 'service' : 'anon' }, serve: (fn: any) => { handler = fn; } },
    Response,
  });
  const response = await handler(new Request('https://example.test', {
    method: 'POST',
    body: JSON.stringify({ action, eventId: 'event', classId: action === 'live_list' || action === 'list' ? undefined : 'class', ...opts.extra }),
  }));
  return { status: response.status, tables, filters, writes };
}

for (const [slug, list, write, extra] of endpoints) {
  test(`${slug}: Admin access does not require an external contest assignment`, async () => {
    for (const app_metadata of [{ equidate_admin: true }, { role: 'superadmin' }]) {
      const admin = { id: 'admin', app_metadata };
      const listed = await request(slug, list, admin, { expired: true });
      assert.equal(listed.status, 200);
      assert.equal(listed.tables.includes('external_event_assignments'), false);
      assert.equal((await request(slug, list, admin, { discipline: 'dressage' })).status, 403);
      const edited = await request(slug, write, admin, { extra });
      assert.equal(edited.status, 200);
      assert.equal(edited.writes[0][1].actor, 'admin');
      assert.equal(edited.writes[0][1].target_class, 'class');
    }
  });

  test(`${slug}: external access remains limited; no unsigned, banned or roster-editor access`, async () => {
    const external = { id: 'external', app_metadata: { equidate_external: true } };
    assert.equal((await request(slug, list, external)).status, 403);
    assert.equal((await request(slug, list, external, { assigned: true })).status, 200);
    assert.equal((await request(slug, list, external, { assigned: true, expired: true })).status, 403);
    assert.equal((await request(slug, list, null)).status, 401);
    const forged = { id: 'editor', app_metadata: { equidate_roster_editor: true }, user_metadata: { equidate_admin: true } };
    assert.equal((await request(slug, write, forged, { extra })).status, 403);
    const banned = { id: 'banned', app_metadata: { equidate_admin: true }, banned_until: '2099-01-01' };
    assert.equal((await request(slug, write, banned, { extra })).status, 403);
  });
}

for (const [slug,list] of endpoints) {
  test(`${slug}: active-class refresh scopes by both class and event without writes`, async () => {
    const classId = 'fab016b5-cac8-4257-ba7b-59d2d7633db8';
    const admin = { id: 'admin', app_metadata: { equidate_admin: true } };
    const scoped = await request(slug,list,admin,{extra:{classId}});
    assert.equal(scoped.status,200);
    assert.deepEqual(scoped.filters.filter(x=>x[0]==='competition_classes'),[
      ['competition_classes','event_id','event'],['competition_classes','id',classId],
    ]);
    assert.equal(scoped.writes.length,0);
    assert.equal((await request(slug,list,admin,{extra:{classId:'invalid'}})).status,400);
    const external = { id:'external', app_metadata:{ equidate_external:true } };
    assert.equal((await request(slug,list,external,{extra:{classId}})).status,403);
  });
}
