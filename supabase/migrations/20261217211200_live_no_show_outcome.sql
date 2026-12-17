begin;

alter table public.live_result_outcomes
  drop constraint live_result_outcomes_status_check,
  add constraint live_result_outcomes_status_check
    check (status in ('pending','retired','eliminated','no_show'));

CREATE OR REPLACE FUNCTION equidate_live_internal.manage_live_outcome(target_class uuid, operation text, target_key text, target_part smallint, target_status text, target_faults integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      when concat_ws(' ',c.name,c.description) ~* '\m(1[[:space:]]*(d|desempate)|un desempate)\M' then '1D'
      when concat_ws(' ',c.name,c.description) ~* '\m(tc|tabla[[:space:]]+c)\M' then 'TC' else null end)
  into target_event, mode
  from public.competition_classes c join public.events e on e.id=c.event_id
  where c.id=target_class
    and coalesce(e.discipline,'jumping')='jumping'
    and equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
  for share of c, e;
  if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;

  if operation='list' then
    return coalesce((select jsonb_agg(to_jsonb(o)-'class_id') from public.live_result_outcomes o where o.class_id=target_class),'[]'::jsonb);
  end if;
  if operation is distinct from 'save' or target_key is null or target_part is null or target_part not in (1,2)
    or (target_status is not null and target_status not in ('pending','retired','eliminated','no_show'))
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
  if target_status is not null and target_part=2 and (has_first is not true or mode in ('TD','TOD','TC') or exists (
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
end $function$;

create or replace function equidate_live_internal.save_second_round_and_advance(
  target_class uuid, start_version uuid, target_key text, second_phase jsonb, stage_order text[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  snapshot jsonb;
  mode text;
  old_manual uuid;
  old_position integer;
  manual_absent uuid[];
  published_absent integer[];
  ready_keys text[];
  done_keys text[];
  next_key text;
  complete_save boolean;
  result jsonb;
begin
  perform equidate_live_internal.manage_live_outcome(target_class,'list',null,null,null,null);
  select s.entries,coalesce(c.catalog->'definition'->>'behavior',
    case when c.live_format='double_round' or concat_ws(' ',c.name,c.description) ~* '\m(dr|doble recorrido)\M' then 'DR'
      when concat_ws(' ',c.name,c.description) ~* '\m(1[[:space:]]*(d|desempate)|un desempate)\M' then '1D' end)
  into snapshot,mode from public.live_start_snapshots s
    join public.competition_classes c on c.id=s.class_id
    where s.class_id=target_class and s.version_id is not distinct from start_version for update of s;
  if not found then raise exception 'Listado cambiado' using errcode='40001'; end if;
  if mode is null or mode not in ('DR','1D') then raise exception 'Esta prueba no tiene segundo recorrido ni desempate' using errcode='22023'; end if;

  select t.current_manual_id,t.no_shows into old_manual,manual_absent
    from public.manual_live_tracking t where t.class_id=target_class for update;
  select t.current_position,t.no_shows into old_position,published_absent
    from public.live_tracking t where t.class_id=target_class and t.start_version_id=start_version for update;

  -- The supplied display order can differ from the initial order, but every key must belong to a current qualifying entry.
  with entries as (
    select 'p:'||(e->>'position') as key, 'p:'||start_version::text||':'||(e->>'position') as qualifier,
      not coalesce((e->>'position')::integer=any(published_absent),false) as present,
      r.obstacle_faults,r.time_seconds,r.phase2_faults,r.phase2_seconds
    from jsonb_array_elements(snapshot) e
    left join public.provisional_live_results r on r.class_id=target_class and r.start_version_id=start_version
      and r.position=(e->>'position')::integer
    union all
    select 'm:'||m.id::text,'m:'||m.id::text,not coalesce(m.id=any(manual_absent),false),
      m.obstacle_faults,m.time_seconds,m.phase2_faults,m.phase2_seconds
    from public.manual_live_entries m where m.class_id=target_class
  ), eligible as (
    select e.*, o2.status,
      e.present and e.obstacle_faults is not null and e.time_seconds is not null and o1.status is null as ready
    from entries e
    join public.live_second_round_qualifiers q on q.class_id=target_class and q.entry_key=e.qualifier
    left join public.live_result_outcomes o1 on o1.class_id=target_class and o1.entry_key=e.key and o1.part=1
    left join public.live_result_outcomes o2 on o2.class_id=target_class and o2.entry_key=e.key and o2.part=2
  )
  select array_agg(key) filter (where ready),
    array_agg(key) filter (where status in ('retired','eliminated','no_show') or
      (status is null and phase2_faults is not null and phase2_seconds is not null))
  into ready_keys,done_keys from eligible
  having coalesce(cardinality(stage_order),0)>0
    and cardinality(stage_order)=(select count(distinct x) from unnest(stage_order) x)
    and stage_order <@ coalesce(array_agg(key),'{}'::text[])
    and target_key=any(stage_order);
  if not found then raise exception 'El orden del segundo recorrido cambió. Actualizá antes de guardar.' using errcode='40001'; end if;

  if second_phase->'clear' = 'true'::jsonb then
    return equidate_live_internal.save_live_row(target_class,start_version,target_key,null,second_phase);
  end if;
  if not coalesce(target_key=any(ready_keys),false) then
    raise exception 'Primero completá el recorrido inicial y confirmá la clasificación' using errcode='22023';
  end if;

  complete_save := coalesce(second_phase->>'status' in ('retired','eliminated','no_show'),false)
    or coalesce(not(second_phase ? 'status') and jsonb_typeof(second_phase->'faults')='number'
      and jsonb_typeof(second_phase->'seconds')='number',false);

  if target_key is distinct from coalesce('m:'||old_manual::text,'p:'||old_position::text)
    or (coalesce(second_phase ? 'status',false) and not complete_save) then
    return equidate_live_internal.save_live_row(target_class,start_version,target_key,null,second_phase);
  end if;

  -- Numeric saves call the legacy first-round advancement. Suppress it for this transaction,
  -- then choose the next visible second-round entrant or restore the same rider for a correction.
  if old_manual is not null then
    update public.manual_live_tracking t set current_manual_id=null where t.class_id=target_class;
  else
    update public.live_tracking t set current_position=null where t.class_id=target_class and t.start_version_id=start_version;
  end if;
  result := equidate_live_internal.save_live_row(target_class,start_version,target_key,null,second_phase);
  if complete_save and not coalesce(target_key=any(done_keys),false) then
    select x.key into next_key from unnest(stage_order) with ordinality x(key,seq)
      where x.seq>array_position(stage_order,target_key) and x.key=any(ready_keys)
        and not coalesce(x.key=any(done_keys),false)
      order by x.seq limit 1;
  else
    next_key := target_key;
  end if;

  insert into public.manual_live_tracking(class_id,current_manual_id)
  values(target_class,case when left(next_key,2)='m:' then substring(next_key from 3)::uuid end)
  on conflict(class_id) do update set current_manual_id=excluded.current_manual_id;
  if start_version is not null then
    insert into public.live_tracking(class_id,start_version_id,current_position)
    values(target_class,start_version,case when left(next_key,2)='p:' then substring(next_key from 3)::integer end)
    on conflict(class_id,start_version_id) do update set current_position=excluded.current_position;
  end if;
  return result;
end $$;

commit;
