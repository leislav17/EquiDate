begin;
-- A saved partial fault count keeps the binomio on the track.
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
    if target_part=1 and not (target_status='pending' and target_faults is not null) then
      perform public.equidate_advance_combined(actor,target_event,target_class,listed_version,target_key);
    end if;
  end if;
  return coalesce((select jsonb_agg(to_jsonb(o)-'class_id') from public.live_result_outcomes o where o.class_id=target_class),'[]'::jsonb);
end $function$;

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
  hold_current boolean := false;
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
    -- First-phase marks and a partial second-phase count may arrive together
    -- in 2F/2FE. Suppress the legacy numeric auto-advance atomically.
    if second_phase->>'status'='pending' and second_phase->>'faults' is not null then
      if manual_id is null then
        update public.live_tracking set current_position=null
          where class_id=target_class and start_version_id=listed_version and current_position=numbered_position;
      else
        update public.manual_live_tracking set current_manual_id=null
          where class_id=target_class and current_manual_id=manual_id;
      end if;
      hold_current := found;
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
  if hold_current then
    if manual_id is null then
      update public.live_tracking set current_position=numbered_position
        where class_id=target_class and start_version_id=listed_version;
    else
      update public.manual_live_tracking set current_manual_id=manual_id
        where class_id=target_class;
    end if;
  end if;
  return equidate_live_internal.manage_live_outcome(target_class,'list',null,null,null,null);
end $function$;


commit;
