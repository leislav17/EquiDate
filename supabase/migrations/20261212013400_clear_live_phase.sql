begin;

create or replace function equidate_live_internal.clear_live_outcome_after_mark()
returns trigger language plpgsql security invoker set search_path='' as $$
declare k text;
begin
  k := case when tg_table_name='manual_live_entries' then 'm:'||(to_jsonb(new)->>'id')
            else 'p:'||(to_jsonb(new)->>'position') end;
  -- Clearing only the second phase must not remove the first phase's special status.
  if tg_op='UPDATE' and new.phase2_faults is null and new.phase2_seconds is null
     and (new.phase2_faults,new.phase2_seconds) is distinct from (old.phase2_faults,old.phase2_seconds)
     and (new.obstacle_faults,new.time_seconds) is not distinct from (old.obstacle_faults,old.time_seconds) then
    return new;
  end if;
  if new.obstacle_faults is not null then
    delete from public.live_result_outcomes where class_id=new.class_id and entry_key=k and part=1;
  end if;
  if new.phase2_seconds is not null and (tg_op='INSERT' or
     (new.phase2_seconds,new.phase2_faults) is distinct from (old.phase2_seconds,old.phase2_faults)) then
    delete from public.live_result_outcomes where class_id=new.class_id and entry_key=k and part=2;
  end if;
  return new;
end $$;

CREATE OR REPLACE FUNCTION equidate_live_internal.save_live_row(target_class uuid, start_version uuid, target_key text, first_phase jsonb, second_phase jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  event_id uuid;
  mode text;
  listed_version uuid;
  numbered_position integer;
  manual_id uuid;
  first_f integer;
  first_t numeric;
  second_f integer;
  second_t numeric;
  phase jsonb;
  clear_first boolean := coalesce(first_phase->'clear' = 'true'::jsonb, false);
  clear_second boolean := coalesce(second_phase->'clear' = 'true'::jsonb, false);
begin
  -- Check the same external assignment and contest window as existing outcome saves.
  perform equidate_live_internal.manage_live_outcome(target_class,'list',null,null,null,null);
  select c.event_id,s.version_id,coalesce(c.catalog->'definition'->>'behavior',
    case when c.live_format='double_round' or concat_ws(' ',c.name,c.description) ~* '\m(dr|doble recorrido)\M' then 'DR'
      when concat_ws(' ',c.name,c.description) ~* '\m(1[[:space:]]*(d|desempate)|un desempate)\M' then '1D'
      when concat_ws(' ',c.name,c.description) ~* '\m(tc|tabla[[:space:]]+c)\M' then 'TC' else null end)
    into event_id,listed_version,mode
    from public.live_start_snapshots s join public.competition_classes c on c.id=s.class_id
    where s.class_id=target_class for update of s;
  if not found or listed_version is distinct from start_version then
    raise exception 'Listado cambiado' using errcode='40001';
  end if;
  if target_key ~ '^p:[1-9][0-9]{0,8}$' then
    numbered_position := substring(target_key from 3)::integer;
    select r.obstacle_faults,r.time_seconds,r.phase2_faults,r.phase2_seconds into first_f,first_t,second_f,second_t
      from public.provisional_live_results r where r.class_id=target_class and r.start_version_id=listed_version and r.position=numbered_position;
  elsif target_key ~ '^m:[0-9a-f-]{36}$' then
    manual_id := substring(target_key from 3)::uuid;
    select m.obstacle_faults,m.time_seconds,m.phase2_faults,m.phase2_seconds into first_f,first_t,second_f,second_t
      from public.manual_live_entries m where m.class_id=target_class and m.id=manual_id;
  else
    raise exception 'Binomio inválido' using errcode='22023';
  end if;
  -- Clear is distinct from a missing payload, an explicit 0, and removing just a special status.
  if clear_first or clear_second then
    if (clear_first and (first_phase <> '{"clear":true}'::jsonb or second_phase is not null))
      or (clear_second and (second_phase <> '{"clear":true}'::jsonb or first_phase is not null)) then
      raise exception 'Borrá un recorrido a la vez' using errcode='22023';
    end if;
    if clear_first and (second_f is not null or second_t is not null or exists (
      select 1 from public.live_result_outcomes o where o.class_id=target_class and o.entry_key=target_key and o.part=2
    )) then
      raise exception 'Borrá primero el resultado de la segunda parte' using errcode='22023';
    end if;
    -- Null status validates the exact entry/snapshot, deletes only this part's status, and does not advance tracking.
    perform equidate_live_internal.manage_live_outcome(target_class,'save',target_key,
      (case when clear_first then 1 else 2 end)::smallint,null,null);
    if manual_id is not null then
      if clear_first then
        update public.manual_live_entries m set obstacle_faults=null, time_seconds=null, updated_at=clock_timestamp()
          where m.class_id=target_class and m.id=manual_id;
      else
        update public.manual_live_entries m set phase2_faults=null, phase2_seconds=null, updated_at=clock_timestamp()
          where m.class_id=target_class and m.id=manual_id and (m.phase2_faults is not null or m.phase2_seconds is not null);
      end if;
    elsif clear_first then
      delete from public.provisional_live_results r
        where r.class_id=target_class and r.start_version_id=listed_version and r.position=numbered_position;
    else
      update public.provisional_live_results r set phase2_faults=null, phase2_seconds=null, updated_at=clock_timestamp()
        where r.class_id=target_class and r.start_version_id=listed_version and r.position=numbered_position and (r.phase2_faults is not null or r.phase2_seconds is not null);
    end if;
    return equidate_live_internal.manage_live_outcome(target_class,'list',null,null,null,null);
  end if;
  if (first_phase is null and second_phase is null)
     or (first_phase ? 'status' and second_phase is not null) then
    raise exception 'Completá primero el recorrido inicial' using errcode='22023';
  end if;
  foreach phase in array array[first_phase,second_phase] loop
    if phase is null then continue; end if;
    if jsonb_typeof(phase) <> 'object' or (phase ? 'clear') or
      (not (phase ? 'status') and (jsonb_typeof(phase->'faults') is distinct from 'number' or not (phase ? 'seconds'))) then
      raise exception 'Datos inválidos' using errcode='22023';
    end if;
  end loop;
  if first_phase is not null and not (first_phase ? 'status') then
    first_f := (first_phase->>'faults')::integer;
    first_t := (first_phase->>'seconds')::numeric;
  end if;
  if second_phase is not null and not (second_phase ? 'status') then
    if mode in ('TD','TOD','TC') or (mode in ('1D','DR') and not exists (
      select 1 from public.live_second_round_qualifiers q where q.class_id=target_class
      and q.entry_key=case when manual_id is not null then target_key else 'p:'||listed_version::text||':'||numbered_position::text end
    )) then raise exception 'El binomio no está habilitado para la segunda parte' using errcode='22023'; end if;
    second_f := (second_phase->>'faults')::integer;
    second_t := (second_phase->>'seconds')::numeric;
    if second_t is null then raise exception 'Ingresá el tiempo de la segunda fase' using errcode='22023'; end if;
  end if;

  if (first_phase is not null and not (first_phase ? 'status'))
     or (second_phase is not null and not (second_phase ? 'status')) then
    if first_f is null then raise exception 'Completá primero el recorrido inicial' using errcode='22023'; end if;
    if first_phase is null and exists(select 1 from public.live_result_outcomes o
      where o.class_id=target_class and o.entry_key=target_key and o.part=1) then
      raise exception 'El recorrido inicial tiene un estado especial' using errcode='22023';
    end if;
    if manual_id is null then
      perform public.equidate_save_published_combined(actor,event_id,target_class,listed_version,numbered_position,first_f,first_t,second_f,second_t);
    else
      perform public.equidate_save_manual_combined(actor,event_id,target_class,listed_version,manual_id,first_f,first_t,second_f,second_t);
    end if;
  end if;
  if first_phase is not null then
    perform equidate_live_internal.manage_live_outcome(target_class,'save',target_key,1::smallint,first_phase->>'status',
      case when first_phase->>'status'='pending' then (first_phase->>'faults')::integer end);
  end if;
  if second_phase is not null then
    perform equidate_live_internal.manage_live_outcome(target_class,'save',target_key,2::smallint,second_phase->>'status',
      case when second_phase->>'status'='pending' then (second_phase->>'faults')::integer end);
  end if;
  return equidate_live_internal.manage_live_outcome(target_class,'list',null,null,null,null);
end $function$;

commit;
