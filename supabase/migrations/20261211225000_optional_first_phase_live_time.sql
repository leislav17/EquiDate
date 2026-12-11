begin;

-- A 2F/2FE first phase can have known faults without an observed time.
-- No sentinel/derived time is stored and second-phase completeness is unchanged.
alter table public.provisional_live_results alter column time_seconds drop not null;
alter table public.manual_live_entries
  drop constraint manual_live_entries_check,
  drop constraint manual_live_entries_check2,
  add constraint manual_live_first_time_requires_faults check (time_seconds is null or obstacle_faults is not null),
  add constraint manual_live_second_phase_requires_first_faults check (phase2_seconds is null or obstacle_faults is not null);

create or replace function equidate_live_internal.first_phase_time_optional(class_catalog jsonb, format text, title text)
returns boolean language sql immutable security invoker set search_path='' as $$
  select case
    when class_catalog->'definition'->>'behavior' is not null then class_catalog->'definition'->>'behavior' in ('2F','2FE')
    when format is not null or title ~* '\m(dr|doble[[:space:]]+recorrido|1[[:space:]]*(d|desempate)|un[[:space:]]+desempate)\M' then false
    else coalesce(title ~* '\m(2[[:space:]]*fe?|(doble|dos|2)[[:space:]]+(fase|fases|faz|fazes))\M',false)
  end;
$$;
revoke all on function equidate_live_internal.first_phase_time_optional(jsonb,text,text) from public,anon,authenticated;

create or replace function public.equidate_external_save_live_result(actor uuid, target_event uuid, target_class uuid, start_version uuid, target_position integer, faults integer, seconds numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare event_end date;
begin
  if actor is null or target_event is null or target_class is null or start_version is null or target_position is null or target_position < 1 or faults is null or faults not between 0 and 999 or seconds < 0 or seconds > 9999999 or seconds <> round(seconds, 2) then raise exception 'Datos inválidos'; end if;
  perform 1 from auth.users u where u.id=actor and u.raw_app_meta_data->>'equidate_external'='true' and (u.banned_until is null or u.banned_until<=clock_timestamp()) for share;
  if not found then raise exception 'Cuenta no autorizada' using errcode='42501'; end if;
  select e.end_date into event_end from public.events e where e.id=target_event and coalesce(e.discipline,'jumping')='jumping' for share;
  if event_end is null or (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date > event_end+1 then raise exception 'Acceso vencido o concurso inválido' using errcode='42501'; end if;
  perform 1 from public.external_event_assignments a where a.user_id=actor and a.event_id=target_event for share;
  if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
  perform 1 from public.competition_classes c where c.id=target_class and c.event_id=target_event for share;
  if not found then raise exception 'Prueba inv�lida'; end if;
  if seconds is null and not exists (
    select 1 from public.competition_classes c where c.id=target_class
      and equidate_live_internal.first_phase_time_optional(c.catalog,c.live_format,concat_ws(' ',c.name,c.description))
  ) then raise exception 'El tiempo es obligatorio en este formato' using errcode='22023'; end if;
  perform 1 from public.live_start_snapshots h where h.class_id=target_class and h.version_id=start_version for share;
  if not found then raise exception 'El orden publicado cambió. Actualizá antes de guardar.' using errcode='40001'; end if;
  perform 1 from public.live_start_snapshots v, jsonb_array_elements(v.entries) item where v.class_id=target_class and v.version_id=start_version and (item->>'position')::integer=target_position;
  if not found then raise exception 'Binomio inválido'; end if;
  insert into public.provisional_live_results(class_id,start_version_id,position,obstacle_faults,time_seconds)
  values(target_class,start_version,target_position,faults,seconds)
  on conflict(class_id,start_version_id,position) do update set obstacle_faults=excluded.obstacle_faults,time_seconds=excluded.time_seconds,updated_at=clock_timestamp();
end $$;

create or replace function public.equidate_save_manual_combined(actor uuid,target_event uuid,target_class uuid,start_version uuid,target_manual uuid,faults integer,seconds numeric,second_faults integer,second_seconds numeric)
returns void language plpgsql security definer set search_path='' as $$
begin
  if faults is null or faults not between 0 and 999 or seconds<0 or seconds>9999999 or seconds<>round(seconds,2) or (second_faults is null)<>(second_seconds is null) or second_faults not between 0 and 999 or second_seconds<0 or second_seconds>9999999 or second_seconds<>round(second_seconds,2) then raise exception 'Datos inválidos'; end if;
  perform public.equidate_manual_tracking_action(actor,target_event,target_class,target_manual,'restore');
  if seconds is null and not exists (
    select 1 from public.competition_classes c where c.id=target_class
      and equidate_live_internal.first_phase_time_optional(c.catalog,c.live_format,concat_ws(' ',c.name,c.description))
  ) then raise exception 'El tiempo es obligatorio en este formato' using errcode='22023'; end if;
  update public.manual_live_entries set obstacle_faults=faults,time_seconds=seconds,phase2_faults=second_faults,phase2_seconds=second_seconds where id=target_manual and class_id=target_class;
  perform public.equidate_advance_combined(actor,target_event,target_class,start_version,'m:'||target_manual::text);
end $$;

create or replace function public.equidate_manual_tracking_action(actor uuid, target_event uuid, target_class uuid, target_manual uuid, action text)
returns void language plpgsql security definer set search_path='' as $$
declare was_current boolean; version_id uuid;
begin
  if actor is null or target_event is null or target_class is null or target_manual is null or action not in ('current','absent','restore','advance') then raise exception 'Datos inválidos'; end if;
  perform 1 from auth.users u where u.id=actor and u.raw_app_meta_data->>'equidate_external'='true' and (u.banned_until is null or u.banned_until<=clock_timestamp()) for share;
  if not found then raise exception 'Cuenta no autorizada' using errcode='42501'; end if;
  perform 1 from public.external_event_assignments a join public.events e on e.id=a.event_id join public.competition_classes c on c.event_id=e.id
    where a.user_id=actor and e.id=target_event and c.id=target_class and coalesce(e.discipline,'jumping')='jumping'
      and (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date<=e.end_date+1 for share of a,e,c;
  if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
  if not exists(select 1 from public.live_start_snapshots where class_id=target_class) then raise exception 'La carga no comenzó'; end if;
  perform 1 from public.manual_live_entries m where m.class_id=target_class and m.id=target_manual for share;
  if not found then raise exception 'Binomio inválido'; end if;
  insert into public.manual_live_tracking(class_id) values(target_class) on conflict do nothing;
  perform 1 from public.manual_live_tracking where class_id=target_class for update;
  if action='current' then
    if exists(select 1 from public.manual_live_tracking where class_id=target_class and target_manual=any(no_shows)) then raise exception 'No se presentó'; end if;
    update public.live_tracking set current_position=null where class_id=target_class;
    update public.manual_live_tracking set current_manual_id=target_manual where class_id=target_class;
  elsif action='restore' then
    update public.manual_live_tracking set no_shows=array_remove(no_shows,target_manual) where class_id=target_class;
  elsif action='absent' then
    if exists(select 1 from public.manual_live_entries where id=target_manual and obstacle_faults is not null) then raise exception 'Ya tiene resultado'; end if;
    select current_manual_id=target_manual into was_current from public.manual_live_tracking where class_id=target_class;
    update public.manual_live_tracking set no_shows=array_append(array_remove(no_shows,target_manual),target_manual) where class_id=target_class;
    if was_current then
      select h.version_id into version_id from public.live_start_snapshots h where h.class_id=target_class;
      perform public.equidate_advance_combined(actor,target_event,target_class,version_id,'m:'||target_manual::text);
    end if;
  elsif action='advance' then
    update public.manual_live_tracking set current_manual_id=null where class_id=target_class and current_manual_id=target_manual;
  end if;
end $$;

create or replace function public.equidate_advance_combined(actor uuid,target_event uuid,target_class uuid,start_version uuid,current_key text)
returns void language plpgsql security definer set search_path='' as $$
declare sequence text[]; next_key text; pos integer; manual_id uuid; current_manual uuid; current_position integer;
begin
  perform 1 from auth.users u where u.id=actor and u.raw_app_meta_data->>'equidate_external'='true' and (u.banned_until is null or u.banned_until<=clock_timestamp()) for share;
  if not found then raise exception 'Cuenta no autorizada' using errcode='42501'; end if;
  perform 1 from public.external_event_assignments a join public.events e on e.id=a.event_id join public.competition_classes c on c.event_id=e.id
    where a.user_id=actor and e.id=target_event and c.id=target_class and coalesce(e.discipline,'jumping')='jumping' and (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date<=e.end_date+1 for share of a,e,c;
  if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
  if not exists(select 1 from public.live_start_snapshots where class_id=target_class and version_id is not distinct from start_version) then raise exception 'Listado cambiado' using errcode='40001'; end if;
  insert into public.manual_live_tracking(class_id) values(target_class) on conflict do nothing;
  select current_manual_id into current_manual from public.manual_live_tracking where class_id=target_class for update;
  if start_version is not null then
    insert into public.live_tracking(class_id,start_version_id) values(target_class,start_version) on conflict do nothing;
    select t.current_position into current_position from public.live_tracking t where t.class_id=target_class and t.start_version_id=start_version for update;
  end if;
  if current_key is distinct from coalesce('m:'||current_manual::text, 'p:'||current_position::text) then return; end if;
  if start_version is not null then
    select entries into sequence from public.live_combined_order where class_id=target_class and start_version_id=start_version;
    if sequence is null or cardinality(sequence)=0 then
      select array_agg('p:'||p::text order by ord) into sequence from unnest(coalesce((select live_order from public.live_tracking where class_id=target_class and start_version_id=start_version),
        (select array_agg((item->>'position')::integer order by (item->>'position')::integer) from public.live_start_snapshots v cross join lateral jsonb_array_elements(v.entries) item where v.version_id=start_version and v.class_id=target_class))) with ordinality x(p,ord);
    end if;
  else select entries into sequence from public.live_manual_only_order where class_id=target_class; end if;
  sequence:=coalesce(sequence,'{}')||coalesce((select array_agg('m:'||m.id::text order by m.created_at) from public.manual_live_entries m where m.class_id=target_class and not ('m:'||m.id::text=any(coalesce(sequence,'{}')))),'{}');
  for next_key in select value from unnest(sequence) with ordinality x(value,idx) where idx>coalesce(array_position(sequence,current_key),cardinality(sequence)) order by idx loop
    if exists (select 1 from public.live_result_outcomes o where o.class_id=target_class and o.entry_key=next_key and o.part=1) then
      next_key:=null;
      continue;
    end if;
    if left(next_key,2)='m:' then
      manual_id:=substring(next_key from 3)::uuid;
      if exists(select 1 from public.manual_live_entries m where m.class_id=target_class and m.id=manual_id and m.obstacle_faults is null)
        and not exists(select 1 from public.manual_live_tracking t where t.class_id=target_class and manual_id=any(t.no_shows)) then exit; end if;
    elsif left(next_key,2)='p:' then
      pos:=substring(next_key from 3)::integer;
      if not exists(select 1 from public.provisional_live_results r where r.class_id=target_class and r.start_version_id=start_version and r.position=pos)
        and not exists(select 1 from public.live_tracking t where t.class_id=target_class and t.start_version_id=start_version and pos=any(t.no_shows)) then exit; end if;
    end if;
    next_key:=null;
  end loop;
  update public.manual_live_tracking set current_manual_id=case when left(next_key,2)='m:' then substring(next_key from 3)::uuid else null end where class_id=target_class;
  if start_version is not null then update public.live_tracking set current_position=case when left(next_key,2)='p:' then substring(next_key from 3)::integer else null end where class_id=target_class and start_version_id=start_version; end if;
end $$;

create or replace function public.equidate_stamp_manual_live_mark()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.updated_at := case when new.obstacle_faults is not null then pg_catalog.clock_timestamp() end;
  elsif (old.obstacle_faults, old.time_seconds, old.phase2_faults, old.phase2_seconds)
      is distinct from (new.obstacle_faults, new.time_seconds, new.phase2_faults, new.phase2_seconds)
      or (old.updated_at is null and new.obstacle_faults is not null) then
    new.updated_at := case when new.obstacle_faults is not null then pg_catalog.clock_timestamp() end;
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end $$;

create or replace function equidate_live_internal.clear_live_outcome_after_mark()
returns trigger language plpgsql security invoker set search_path='' as $$
declare k text;
begin
  k := case when tg_table_name='manual_live_entries' then 'm:'||(to_jsonb(new)->>'id')
            else 'p:'||(to_jsonb(new)->>'position') end;
  if new.obstacle_faults is not null then
    delete from public.live_result_outcomes where class_id=new.class_id and entry_key=k and part=1;
  end if;
  if new.phase2_seconds is not null and (tg_op='INSERT' or
     (new.phase2_seconds,new.phase2_faults) is distinct from (old.phase2_seconds,old.phase2_faults)) then
    delete from public.live_result_outcomes where class_id=new.class_id and entry_key=k and part=2;
  end if;
  return new;
end $$;

create or replace function equidate_live_internal.manage_live_outcome(
  target_class uuid, operation text, target_key text, target_part smallint,
  target_status text, target_faults integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  target_event uuid;
  listed_version uuid;
  snapshot_entries jsonb;
  mark_exists boolean;
  has_first boolean;
  mode text;
begin
  select c.event_id, coalesce(c.catalog->'definition'->>'behavior',
    case when c.live_format='double_round' or concat_ws(' ',c.name,c.description) ~* '\m(dr|doble recorrido)\M' then 'DR'
      when concat_ws(' ',c.name,c.description) ~* '\m(1[[:space:]]*(d|desempate)|un desempate)\M' then '1D' else null end)
  into target_event, mode
  from public.competition_classes c join public.events e on e.id=c.event_id
  join public.external_event_assignments a on a.event_id=e.id and a.user_id=actor
  join auth.users u on u.id=actor
  where c.id=target_class and u.raw_app_meta_data->>'equidate_external'='true'
    and (u.banned_until is null or u.banned_until<=clock_timestamp())
    and coalesce(e.discipline,'jumping')='jumping'
    and (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date<=e.end_date+1
  for share of c,e,a,u;
  if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;

  if operation='list' then
    return coalesce((select jsonb_agg(to_jsonb(o)-'class_id') from public.live_result_outcomes o where o.class_id=target_class),'[]'::jsonb);
  end if;
  if operation is distinct from 'save' or target_key is null or target_part is null or target_part not in (1,2)
    or (target_status is not null and target_status not in ('pending','retired','eliminated'))
    or (target_faults is not null and (target_status is distinct from 'pending' or target_faults not between 0 and 999)) then
    raise exception 'Datos inválidos' using errcode='22023';
  end if;

  select s.version_id,s.entries into listed_version,snapshot_entries
    from public.live_start_snapshots s where s.class_id=target_class for update;
  if not found then raise exception 'El vivo no está iniciado' using errcode='40001'; end if;
  if target_key ~ '^p:[1-9][0-9]*$' then
    select exists(select 1 from jsonb_array_elements(snapshot_entries) item where item->>'position'=substring(target_key from 3)) into mark_exists;
    select exists(select 1 from public.provisional_live_results r where r.class_id=target_class and r.start_version_id=listed_version and 'p:'||r.position::text=target_key and r.obstacle_faults is not null) into has_first;
  elsif target_key ~ '^m:[0-9a-f-]{36}$' then
    select true, m.obstacle_faults is not null into mark_exists,has_first from public.manual_live_entries m where m.class_id=target_class and 'm:'||m.id::text=target_key;
  end if;
  if mark_exists is not true then raise exception 'Binomio inválido' using errcode='22023'; end if;
  if target_status is not null and target_part=2 and (has_first is not true or mode in ('TD','TOD') or exists (
       select 1 from public.live_result_outcomes o where o.class_id=target_class and o.entry_key=target_key and o.part=1
    ) or (mode in ('1D','DR') and not exists (
       select 1 from public.live_second_round_qualifiers q where q.class_id=target_class
       and q.entry_key=case when left(target_key,2)='m:' then target_key else 'p:'||listed_version::text||':'||substring(target_key from 3) end
    ))) then raise exception 'Primero completá el recorrido anterior y confirmá la clasificación' using errcode='22023';
  end if;

  if target_status is null then
    delete from public.live_result_outcomes o where o.class_id=target_class and o.entry_key=target_key and o.part=target_part;
  else
    insert into public.live_result_outcomes(class_id,entry_key,part,status,known_faults)
    values(target_class,target_key,target_part,target_status,target_faults)
    on conflict(class_id,entry_key,part) do update set status=excluded.status,known_faults=excluded.known_faults;
    if target_part=1 then
      perform public.equidate_advance_combined(actor,target_event,target_class,listed_version,target_key);
    end if;
  end if;
  return coalesce((select jsonb_agg(to_jsonb(o)-'class_id') from public.live_result_outcomes o where o.class_id=target_class),'[]'::jsonb);
end $$;

commit;
