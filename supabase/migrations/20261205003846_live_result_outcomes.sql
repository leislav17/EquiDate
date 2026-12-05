create schema if not exists equidate_live_internal;
revoke all on schema equidate_live_internal from public, anon, authenticated;

create table public.live_result_outcomes (
  class_id uuid not null references public.live_start_snapshots(class_id) on delete cascade,
  entry_key text not null check (entry_key ~ '^(p:[1-9][0-9]*|m:[0-9a-f-]{36})$'),
  part smallint not null check (part in (1, 2)),
  recorded_order bigint generated always as identity,
  status text not null check (status in ('pending', 'retired', 'eliminated')),
  known_faults integer check (known_faults is null or (status='pending' and known_faults between 0 and 999)),
  primary key (class_id, entry_key, part)
);
alter table public.live_result_outcomes enable row level security;
revoke all on public.live_result_outcomes from public, anon, authenticated;
grant select on public.live_result_outcomes to anon, authenticated;
grant all on public.live_result_outcomes to service_role;
create policy live_result_outcomes_public on public.live_result_outcomes for select to anon, authenticated
  using (exists (select 1 from public.live_start_snapshots s where s.class_id=live_result_outcomes.class_id));

-- A manually added entry without a category becomes visible only after recording an
-- actual result or an explicit outcome. The existing restrictive sharing policy still applies.
alter policy manual_public on public.manual_live_entries using (
  exists (select 1 from public.competition_classes c join public.events e on e.id=c.event_id
    where c.id=class_id and e.status='published')
  and (trim(category)<>'' or time_seconds is not null or exists (
    select 1 from public.manual_live_tracking t
    where t.class_id=manual_live_entries.class_id and t.current_manual_id=manual_live_entries.id
  ) or exists (
    select 1 from public.live_result_outcomes o
    where o.class_id=manual_live_entries.class_id and o.entry_key='m:'||manual_live_entries.id::text
  ))
);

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
    select exists(select 1 from public.provisional_live_results r where r.class_id=target_class and r.start_version_id=listed_version and 'p:'||r.position::text=target_key and r.time_seconds is not null) into has_first;
  elsif target_key ~ '^m:[0-9a-f-]{36}$' then
    select true, m.time_seconds is not null into mark_exists,has_first from public.manual_live_entries m where m.class_id=target_class and 'm:'||m.id::text=target_key;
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
revoke all on function equidate_live_internal.manage_live_outcome(uuid,text,text,smallint,text,integer) from public, anon, authenticated;
grant usage on schema equidate_live_internal to authenticated;
grant execute on function equidate_live_internal.manage_live_outcome(uuid,text,text,smallint,text,integer) to authenticated;

create or replace function public.equidate_live_outcome(
  target_class uuid, operation text default 'list', target_key text default null,
  target_part smallint default null, target_status text default null, target_faults integer default null
) returns jsonb language sql security invoker set search_path='' as $$
  select equidate_live_internal.manage_live_outcome(target_class,operation,target_key,target_part,target_status,target_faults)
$$;
revoke all on function public.equidate_live_outcome(uuid,text,text,smallint,text,integer) from public, anon, authenticated;
grant execute on function public.equidate_live_outcome(uuid,text,text,smallint,text,integer) to authenticated;

-- The currently deployed numerical-save RPCs remain compatible. Resolving an outcome
-- by recording a newly completed score removes only that round's override.
create or replace function equidate_live_internal.clear_live_outcome_after_mark()
returns trigger language plpgsql security invoker set search_path='' as $$
declare k text;
begin
  k := case when tg_table_name='manual_live_entries' then 'm:'||(to_jsonb(new)->>'id')
            else 'p:'||(to_jsonb(new)->>'position') end;
  if new.time_seconds is not null then
    delete from public.live_result_outcomes where class_id=new.class_id and entry_key=k and part=1;
  end if;
  if new.phase2_seconds is not null and (tg_op='INSERT' or
     (new.phase2_seconds,new.phase2_faults) is distinct from (old.phase2_seconds,old.phase2_faults)) then
    delete from public.live_result_outcomes where class_id=new.class_id and entry_key=k and part=2;
  end if;
  return new;
end $$;
revoke all on function equidate_live_internal.clear_live_outcome_after_mark() from public,anon,authenticated;
create trigger clear_published_live_outcome after insert or update of time_seconds,phase2_seconds
  on public.provisional_live_results for each row execute function equidate_live_internal.clear_live_outcome_after_mark();
create trigger clear_manual_live_outcome after insert or update of time_seconds,phase2_seconds
  on public.manual_live_entries for each row execute function equidate_live_internal.clear_live_outcome_after_mark();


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
      if exists(select 1 from public.manual_live_entries m where m.class_id=target_class and m.id=manual_id and m.time_seconds is null)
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

-- Removing a participant from the live list also removes the orphaned live status.
create or replace function equidate_live_internal.prune_live_outcomes()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_table_name='manual_live_entries' then
    delete from public.live_result_outcomes where class_id=old.class_id and entry_key='m:'||old.id::text;
    return old;
  end if;
  delete from public.live_result_outcomes o where o.class_id=new.class_id and left(o.entry_key,2)='p:'
    and not exists (select 1 from jsonb_array_elements(new.entries) row where 'p:'||(row->>'position')=o.entry_key);
  return new;
end $$;
revoke all on function equidate_live_internal.prune_live_outcomes() from public,anon,authenticated;
create trigger prune_manual_live_outcome after delete on public.manual_live_entries
  for each row execute function equidate_live_internal.prune_live_outcomes();
create trigger prune_published_live_outcome after update of entries on public.live_start_snapshots
  for each row execute function equidate_live_internal.prune_live_outcomes();
