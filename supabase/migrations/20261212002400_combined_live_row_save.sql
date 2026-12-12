begin;

-- Reuses the existing authorized score and status operations in one transaction.
create function equidate_live_internal.save_live_row(
  target_class uuid, start_version uuid, target_key text, first_phase jsonb, second_phase jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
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
begin
  -- Check the same external assignment and contest window as existing outcome saves.
  perform equidate_live_internal.manage_live_outcome(target_class,'list',null,null,null,null);
  select c.event_id,s.version_id,coalesce(c.catalog->'definition'->>'behavior',
    case when c.live_format='double_round' or concat_ws(' ',c.name,c.description) ~* '\m(dr|doble recorrido)\M' then 'DR'
      when concat_ws(' ',c.name,c.description) ~* '\m(1[[:space:]]*(d|desempate)|un desempate)\M' then '1D' else null end)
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
  if (first_phase is null and second_phase is null)
     or (first_phase ? 'status' and second_phase is not null) then
    raise exception 'Completá primero el recorrido inicial' using errcode='22023';
  end if;
  foreach phase in array array[first_phase,second_phase] loop
    if phase is null then continue; end if;
    if jsonb_typeof(phase) <> 'object' or
      (not (phase ? 'status') and (jsonb_typeof(phase->'faults') is distinct from 'number' or not (phase ? 'seconds'))) then
      raise exception 'Datos inválidos' using errcode='22023';
    end if;
  end loop;
  if first_phase is not null and not (first_phase ? 'status') then
    first_f := (first_phase->>'faults')::integer;
    first_t := (first_phase->>'seconds')::numeric;
  end if;
  if second_phase is not null and not (second_phase ? 'status') then
    if mode in ('TD','TOD') or (mode in ('1D','DR') and not exists (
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
end $$;

revoke all on function equidate_live_internal.save_live_row(uuid,uuid,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function equidate_live_internal.save_live_row(uuid,uuid,text,jsonb,jsonb) to authenticated;
create function public.equidate_save_live_row(
  target_class uuid, start_version uuid, target_key text, first_phase jsonb, second_phase jsonb
) returns jsonb language sql security invoker set search_path='' as $$
  select equidate_live_internal.save_live_row(target_class,start_version,target_key,first_phase,second_phase)
$$;
revoke all on function public.equidate_save_live_row(uuid,uuid,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.equidate_save_live_row(uuid,uuid,text,jsonb,jsonb) to authenticated;

commit;
