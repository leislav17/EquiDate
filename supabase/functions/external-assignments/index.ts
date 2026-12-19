import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.117.2';
import { isLiveAdmin } from '../_shared/live-access.ts';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
// An assignment is valid through the whole day after the event in Argentina.
const isCurrent = (end: string, now = new Date()) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return false;
  const next = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(next.getTime()) || next.toISOString().slice(0, 10) !== end) return false;
  next.setUTCDate(next.getUTCDate() + 1);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}` <= next.toISOString().slice(0, 10);
};
const youtubeId = (value: string) => {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase();
    let id: string | null = null;
    if (host === 'youtu.be') id = url.pathname.slice(1);
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host)) {
      id = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/(?:embed|live|shorts)\/([A-Za-z0-9_-]{11})\/?$/)?.[1] || null;
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch { return null; }
};
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Método no permitido.' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!;
  const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) return reply({ error: 'Sesión inválida.' }, 401);
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  let body; try { body = await req.json(); } catch { return reply({ error: 'Datos inválidos.' }, 400); }
  if (body.action === 'combined_reorder' || body.action === 'live_remove_entry' || body.action === 'live_edit_entry' || body.action === 'manual_save' || body.action === 'manual_result_save' || body.action === 'manual_tracking' || body.action === 'live_list' || body.action === 'live_start' || body.action === 'live_save' || body.action === 'live_tracking' || body.action === 'live_reorder') {
    const adminLive = isLiveAdmin(auth.user.app_metadata);
    if ((!adminLive && auth.user.app_metadata?.equidate_external !== true) || (auth.user.banned_until && new Date(auth.user.banned_until).getTime() > Date.now())) return reply({ error: 'Acceso denegado.' }, 403);
    if (typeof body.eventId !== 'string') return reply({ error: 'Concurso inválido.' }, 400);
    if(body.action==='manual_result_save') {
      if(typeof body.classId!=='string'||typeof body.startVersionId!=='string'||typeof body.manualId!=='string'||!Number.isInteger(body.faults)||(body.seconds!==null&&(typeof body.seconds!=='number'||!Number.isFinite(body.seconds))))return reply({error:'Datos inválidos.'},400);
      const {error}=await service.rpc('equidate_save_manual_combined',{actor:auth.user.id,target_event:body.eventId,target_class:body.classId,start_version:body.startVersionId||null,target_manual:body.manualId,faults:body.faults,seconds:body.seconds,second_faults:body.secondFaults??null,second_seconds:body.secondSeconds??null});
      return error?reply({error:'No se pudo guardar la marca.'},403):reply({success:true});
    }
    if (body.action === 'manual_tracking') {
      if(typeof body.classId!=='string' || typeof body.manualId!=='string' || !['current','absent','restore'].includes(body.operation))return reply({error:'Datos inválidos.'},400);
      const {error}=await service.rpc('equidate_manual_tracking_action',{actor:auth.user.id,target_event:body.eventId,target_class:body.classId,target_manual:body.manualId,action:body.operation});
      return error ? reply({error:'No se pudo actualizar el estado.'},403) : reply({success:true});
    }
    if (body.action === 'live_start') {
      if (typeof body.classId !== 'string') return reply({error:'Prueba inválida.'},400);
      const differences = body.confirmedDifferences;
      if (differences != null && (!Array.isArray(differences) || differences.some((label: unknown) => typeof label !== 'string'))) {
        return reply({error:'Confirmación inválida.'},400);
      }
      const {data, error} = await service.rpc('equidate_start_catalog_live', {
        actor: auth.user.id, target_event: body.eventId, target_class: body.classId,
        confirmed_differences: differences ?? null,
      });
      return error ? reply({error:'No se pudo iniciar la carga. Verificá tu acceso.'},403) : reply(data?.length ? {differences: data} : {success:true});
    }
    if (body.action === 'combined_reorder') {
      if (typeof body.classId !== 'string' || typeof body.startVersionId !== 'string' ||
          !Number.isSafeInteger(body.revision) || !Array.isArray(body.order) ||
          !body.order.every((key: unknown) => typeof key === 'string'))
        return reply({error:'Datos inválidos.'},400);
      const {data, error} = body.startVersionId
        ? await service.rpc('equidate_set_combined_live_order', {actor:auth.user.id,target_event:body.eventId,target_class:body.classId,start_version:body.startVersionId,expected_revision:body.revision,new_entries:body.order})
        : await service.rpc('equidate_set_manual_only_order', {actor:auth.user.id,target_event:body.eventId,target_class:body.classId,expected_revision:body.revision,new_entries:body.order});
      if (error) return reply({error:'El orden cambió o tu acceso venció. Actualizá e intentá nuevamente.'},409);
      return reply({success:true, revision:data});
    }
    if (body.action === 'live_reorder') {
      if (typeof body.classId !== 'string' || typeof body.startVersionId !== 'string' || !Array.isArray(body.expectedOrder) || !Array.isArray(body.newOrder) || !body.expectedOrder.every(Number.isInteger) || !body.newOrder.every(Number.isInteger)) return reply({ error: 'Datos inválidos.' }, 400);
      const { error } = await service.rpc('equidate_reorder_live', { actor: auth.user.id, target_event: body.eventId, target_class: body.classId, start_version: body.startVersionId, expected_order: body.expectedOrder, new_order: body.newOrder });
      if (error) return reply({ error: 'El orden cambió o tu acceso no está vigente. Actualizá e intentá nuevamente.' }, 409);
      return reply({ success: true });
    }
    if (body.action === 'live_tracking') {
      if (typeof body.classId !== 'string' || typeof body.startVersionId !== 'string' || !Number.isInteger(body.position) || !['current','absent','restore'].includes(body.operation)) return reply({ error: 'Datos inválidos.' }, 400);
      const { error } = await service.rpc('equidate_published_tracking_action', { actor: auth.user.id, target_event: body.eventId, target_class: body.classId, start_version: body.startVersionId, target_position: body.position, action: body.operation });
      if (error) return reply({ error: 'No se pudo actualizar el estado.' }, 403);
      return reply({ success: true });
    }
    if (body.action === 'live_save') {
      if (typeof body.classId !== 'string' || typeof body.startVersionId !== 'string' || !Number.isInteger(body.position) || !Number.isInteger(body.faults) || (body.seconds !== null && (typeof body.seconds !== 'number' || !Number.isFinite(body.seconds)))) return reply({ error: 'Datos inválidos.' }, 400);
      const { error } = await service.rpc('equidate_save_published_combined', { actor: auth.user.id, target_event: body.eventId, target_class: body.classId, start_version: body.startVersionId, target_position: body.position, faults: body.faults, seconds: body.seconds, second_faults: body.secondFaults ?? null, second_seconds: body.secondSeconds ?? null });
      if (error) return reply({ error: 'No se pudo guardar. Comprobá tu acceso y que el listado no haya cambiado.' }, 403);
      return reply({ success: true });
    }
    const eventResult = adminLive
      ? await service.from('events').select('id,end_date,discipline').eq('id',body.eventId).maybeSingle()
      : await service.from('external_event_assignments').select('event:events(id,end_date,discipline)').eq('user_id',auth.user.id).eq('event_id',body.eventId).maybeSingle();
    const event = eventResult.data && ('event' in eventResult.data ? eventResult.data.event : eventResult.data);
    if (eventResult.error || !event || (!adminLive && !isCurrent(event.end_date)) || (event.discipline && event.discipline !== 'jumping')) return reply({ error: 'Concurso no autorizado.' }, 403);
    if (body.action === 'live_remove_entry') {
      if (typeof body.classId !== 'string' ||
          (body.startVersionId != null && typeof body.startVersionId !== 'string') ||
          (body.manualId != null && typeof body.manualId !== 'string') ||
          (body.position != null && !Number.isSafeInteger(body.position)) ||
          ((body.manualId == null) === (body.position == null))) {
        return reply({ error: 'Binomio inválido.' }, 400);
      }
      const { error } = await service.rpc('equidate_remove_live_entry', {
        actor: auth.user.id, target_event: body.eventId, target_class: body.classId,
        start_version: body.startVersionId ?? null, target_position: body.position ?? null,
        target_manual: body.manualId ?? null,
      });
      return error ? reply({ error: 'No se pudo quitar el binomio.' }, 400) : reply({ success: true });
    }

    if (body.action === 'live_edit_entry' || body.action === 'manual_save') {
      const row = body.row;
      if (typeof body.classId !== 'string' || !row ||
          ![row.rider, row.horse, row.category].every(value =>
            typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= 160)) {
        return reply({ error: 'Completá jinete, caballo y categoría.' }, 400);
      }
      const names = { rider: row.rider.trim(), horse: row.horse.trim(), category: row.category.trim() };
      if (body.action === 'live_edit_entry') {
        const { error } = await service.rpc('equidate_edit_live_entry', {
          actor: auth.user.id, target_event: body.eventId, target_class: body.classId,
          start_version: body.startVersionId ?? null, target_position: body.position ?? null,
          target_manual: body.manualId ?? null, rider_name: names.rider,
          horse_name: names.horse, category_name: names.category,
        });
        return error ? reply({ error: 'No se pudo editar el binomio.' }, 400) : reply({ success: true });
      }

      if (body.edit || typeof row.id !== 'string' ||
          (row.entry_label != null && (typeof row.entry_label !== 'string' ||
            !/^(?:[A-Z]|[1-9][0-9]{0,15}(?: bis)?)$/.test(row.entry_label)))) {
        return reply({ error: 'Binomio inválido.' }, 400);
      }
      const { data: allowed } = await service.from('competition_classes').select('id')
        .eq('event_id', body.eventId).eq('id', body.classId).maybeSingle();
      if (!allowed) return reply({ error: 'Prueba no autorizada.' }, 403);
      const { data: live } = await service.from('live_start_snapshots').select('class_id')
        .eq('class_id', allowed.id).maybeSingle();
      if (!live) return reply({ error: 'La carga del vivo todavía no comenzó.' }, 409);

      const { error } = await service.from('manual_live_entries').insert({
        ...names, id: row.id, class_id: allowed.id, entry_label: row.entry_label ?? null,
      });
      return error ? reply({ error: 'No se pudo agregar el binomio.' }, 400) : reply({ success: true });
    }
    const classScope = body.classId;
    if (classScope !== undefined && (typeof classScope !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(classScope))) {
      return reply({error:'Prueba inválida.'},400);
    }
    const classesQuery = service.from('competition_classes').select('id,number,name,description,event_date,arena_id,sort_order,catalog').eq('event_id', body.eventId).order('event_date').order('sort_order');
    if (classScope !== undefined) classesQuery.eq('id',classScope);
    const { data: classes, error: classesError } = await classesQuery;
    if (classesError) return reply({ error: 'No se pudieron consultar las pruebas.' }, 500);
    const ids = (classes || []).map((c: {id:string}) => c.id);
    if (!ids.length) return reply({ classes: [] });
    const { data: snapshots, error: snapshotsError } = await service
      .from('live_start_snapshots').select('class_id,version_id,entries').in('class_id', ids);
    if (snapshotsError) return reply({ error: 'No se pudo consultar la lista del vivo.' }, 500);
    const versionIds = (snapshots ?? []).flatMap(row => row.version_id ? [row.version_id] : []);
    const manual = await service.from('manual_live_entries').select('*').in('class_id',ids).order('created_at');
    if (manual.error) return reply({error:'No se pudieron leer los binomios.'},500);
    const [marks, tracking, combined, manualOrder, manualTracking] = await Promise.all([
      service.from('provisional_live_results').select('class_id,start_version_id,position,obstacle_faults,time_seconds,phase2_faults,phase2_seconds').in('class_id', ids).in('start_version_id', versionIds),
      service.from('live_tracking').select('class_id,start_version_id,current_position,no_shows,live_order').in('class_id', ids).in('start_version_id', versionIds),
      service.from('live_combined_order').select('class_id,start_version_id,entries,revision').in('class_id',ids).in('start_version_id',versionIds),
      service.from('live_manual_only_order').select('class_id,entries,revision').in('class_id',ids),
      service.from('manual_live_tracking').select('class_id,current_manual_id,no_shows').in('class_id',ids),
    ]);
    if (marks.error || tracking.error || combined.error || manualOrder.error || manualTracking.error) return reply({ error: 'No se pudieron consultar las marcas.' }, 500);
    return reply({ classes: (classes || []).flatMap((c: {id:string}) => {
      const snapshot = (snapshots ?? []).find(row => row.class_id === c.id);
      const versionId = snapshot?.version_id;
      return [{ ...c, manualTracking:(manualTracking.data||[]).find((t:{class_id:string})=>t.class_id===c.id)||null, started: !!snapshot, combined: versionId ? (combined.data || []).find((o: {class_id:string,start_version_id:string}) => o.class_id === c.id && o.start_version_id === versionId) || null : (manualOrder.data || []).find((o: {class_id:string})=>o.class_id===c.id) || null, manual: manual.data.filter(row=>row.class_id===c.id), versionId: versionId ?? '', entries: snapshot?.entries ?? [], tracking: (tracking.data || []).find((t: {class_id:string,start_version_id:string}) => t.class_id === c.id && t.start_version_id === versionId) || null, marks: (marks.data || []).filter((m: {class_id:string,start_version_id:string}) => m.class_id === c.id && m.start_version_id === versionId) }];
    }) });
  }
  if (body.action === 'streams_list' || body.action === 'streams_save') {
    if (auth.user.app_metadata?.equidate_external !== true || (auth.user.banned_until && new Date(auth.user.banned_until).getTime() > Date.now())) return reply({ error: 'Acceso denegado.' }, 403);
    if (typeof body.eventId !== 'string') return reply({ error: 'Concurso inválido.' }, 400);
    if (body.action === 'streams_save') {
      if (typeof body.dayId !== 'string' || typeof body.arenaId !== 'string' || typeof body.url !== 'string') return reply({ error: 'Datos inválidos.' }, 400);
      const url = body.url.trim();
      if (url && !youtubeId(url)) return reply({ error: 'Ingresá un enlace válido de YouTube.' }, 400);
      const { error } = await service.rpc('equidate_external_save_stream', { actor: auth.user.id, target_event: body.eventId, target_day: body.dayId, target_arena: body.arenaId, video_url: url || null });
      if (error) return reply({ error: 'No se pudo guardar. Verificá que el acceso siga habilitado.' }, 403);
      return reply({ success: true });
    }
    const { data: assignment, error: assignmentError } = await service.from('external_event_assignments').select('event:events(id,name,end_date)').eq('user_id', auth.user.id).eq('event_id', body.eventId).maybeSingle();
    if (assignmentError || !assignment?.event || !isCurrent(assignment.event.end_date)) return reply({ error: 'Concurso no autorizado.' }, 403);
    const [days, arenas, streams] = await Promise.all([
      service.from('competition_days').select('id,event_date').eq('event_id', body.eventId).order('event_date'),
      service.from('competition_arenas').select('id,name,sort_order').eq('event_id', body.eventId).order('sort_order'),
      service.from('competition_streams').select('day_id,arena_id,youtube_url').eq('event_id', body.eventId),
    ]);
    if (days.error || arenas.error || streams.error) return reply({ error: 'No se pudieron cargar las transmisiones.' }, 500);
    return reply({ days: days.data, arenas: arenas.data, streams: streams.data });
  }
  if (body.action === 'mine') {
    if (auth.user.app_metadata?.equidate_external !== true || (auth.user.banned_until && new Date(auth.user.banned_until).getTime() > Date.now())) return reply({ error: 'Acceso denegado.' }, 403);
    const { data, error } = await service.from('external_event_assignments').select('event:events(id,name,start_date,end_date,discipline)').eq('user_id', auth.user.id);
    if (error) return reply({ error: 'No se pudieron consultar tus concursos.' }, 500);
    return reply({ events: (data || []).map((row: { event: { end_date: string } | null }) => row.event).filter((event: { end_date: string } | null) => event && isCurrent(event.end_date)) });
  }
  const { data: admin, error: adminError } = await client.rpc('equidate_is_admin');
  if (adminError || admin !== true) return reply({ error: 'Acceso reservado para administradores.' }, 403);
  if (body.action === 'list') {
    const users = [];
    for (let page = 1; ; page++) {
      const { data, error } = await service.auth.admin.listUsers({ page, perPage: 200 });
      if (error) return reply({ error: 'No se pudieron consultar los usuarios.' }, 500);
      users.push(...data.users.filter(u => (u.app_metadata?.equidate_external === true || u.app_metadata?.equidate_roster_editor === true)).map(u => ({ accountRole: u.app_metadata?.equidate_roster_editor === true ? 'roster' : 'live', id: u.id, email: u.email, disabled: !!u.banned_until && new Date(u.banned_until).getTime() > Date.now() })));
      if (data.users.length < 200) break;
    }
    const { data: assignments, error } = await service.from('external_event_assignments').select('user_id,event_id,event:events(end_date)');
    if (error) return reply({ error: 'No se pudieron consultar las asignaciones.' }, 500);
    return reply({ users, assignments: (assignments || []).map((a: { user_id: string; event_id: string; event: { end_date: string } | null }) => ({ user_id: a.user_id, event_id: a.event_id, current: !!a.event && isCurrent(a.event.end_date) })) });
  }
  if (['disable', 'enable', 'password', 'email', 'delete'].includes(body.action) && typeof body.userId === 'string') {
    const { data, error } = await service.auth.admin.getUserById(body.userId);
    if (error || !data.user || (data.user.app_metadata?.equidate_external !== true && data.user.app_metadata?.equidate_roster_editor !== true) || data.user.app_metadata?.equidate_admin === true || data.user.app_metadata?.role === 'superadmin') return reply({ error: 'Usuario externo inválido.' }, 400);
    if (body.action === 'password' && (typeof body.password !== 'string' || body.password.length < 8)) return reply({ error: 'La contraseña debe tener al menos 8 caracteres.' }, 400);
    if (body.action === 'email' && (typeof body.email !== 'string' || !body.email.trim())) return reply({ error: 'Correo inválido.' }, 400);
    if (body.action === 'delete') {
      const result = await service.auth.admin.deleteUser(body.userId);
      if (result.error) return reply({ error: 'No se pudo eliminar el usuario.' }, 400);
      return reply({ success: true });
    }
    const attributes = body.action === 'password' ? { password: body.password } : body.action === 'email' ? { email: body.email.trim().toLowerCase(), email_confirm: true } : { ban_duration: body.action === 'disable' ? '876000h' : 'none' };
    const result = await service.auth.admin.updateUserById(body.userId, attributes);
    if (result.error) return reply({ error: 'No se pudo actualizar el usuario.' }, 400);
    return reply({ success: true });
  }
  if (body.action === 'replace' && typeof body.userId === 'string' && typeof body.newUserId === 'string' && typeof body.eventId === 'string') {
    const { data, error } = await service.auth.admin.getUserById(body.newUserId);
    const next = data?.user;
    if (error || !next || next.app_metadata?.equidate_external !== true || next.app_metadata?.equidate_roster_editor === true || next.app_metadata?.equidate_admin === true || next.app_metadata?.role === 'superadmin' || (next.banned_until && new Date(next.banned_until).getTime() > Date.now())) return reply({ error: 'Usuario de reemplazo inválido o desactivado.' }, 400);
    const result = await service.rpc('equidate_replace_external_assignment', { target_event: body.eventId, old_user: body.userId, new_user: body.newUserId });
    if (result.error) return reply({ error: 'No se pudo reemplazar la asignación.' }, 400);
    return reply({ success: true });
  }
  if (body.action === 'unassign' && typeof body.userId === 'string' && typeof body.eventId === 'string') {
    const { error } = await service.from('external_event_assignments').delete().eq('user_id', body.userId).eq('event_id', body.eventId);
    if (error) return reply({ error: 'No se pudo quitar el concurso.' }, 400);
    return reply({ success: true });
  }
  if (body.action === 'assign' && typeof body.userId === 'string' && typeof body.eventId === 'string') {
    const { data, error } = await service.auth.admin.getUserById(body.userId);
    if (error || data.user?.app_metadata?.equidate_external !== true || data.user.app_metadata?.equidate_roster_editor === true) return reply({ error: 'Usuario externo inválido.' }, 400);
    const result = await service.from('external_event_assignments').upsert({ user_id: body.userId, event_id: body.eventId }, { onConflict: 'user_id,event_id', ignoreDuplicates: true });
    if (result.error) return reply({ error: 'No se pudo asignar el concurso.' }, 400);
    return reply({ success: true });
  }
  return reply({ error: 'Operación inválida.' }, 400);
});
