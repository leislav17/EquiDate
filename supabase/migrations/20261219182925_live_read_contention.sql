BEGIN;
-- Read paths do not acquire scoring row locks. Writes keep their auth, validation,
-- transaction locks and compare-and-set. Stale edits are HTTP 409, not SQLSTATE
-- 40001: PostgREST must not retry a deterministic conflict as serialization.
CREATE OR REPLACE FUNCTION public.equidate_live_qualification_limits(target_event uuid, target_class uuid, expected jsonb DEFAULT NULL::jsonb, proposed jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := auth.uid(); current_limits jsonb;
begin
  if proposed is null then
    select coalesce(q.limits,'{}'::jsonb) into current_limits
    from public.competition_classes c join public.events e on e.id=c.event_id
    join public.live_start_snapshots s on s.class_id=c.id
    left join public.live_qualification_limits q on q.class_id=c.id
    where c.id=target_class and e.id=target_event and coalesce(e.discipline,'jumping')='jumping'
      and equidate_live_internal.can_manage_event(actor,e.id,e.end_date);
    if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
    return current_limits;
  end if;
  perform 1 from public.competition_classes c
    join public.events e on e.id = c.event_id
    join public.live_start_snapshots s on s.class_id = c.id
  where c.id = target_class and e.id = target_event and coalesce(e.discipline,'jumping')='jumping'
    and equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
  for share of c, e, s;
  if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;


  if expected is null or jsonb_typeof(proposed) is distinct from 'object' or pg_column_size(proposed) > 12000 then
    raise exception 'Cantidades inválidas' using errcode='22023';
  end if;
  if exists (select 1 from jsonb_each(proposed) item
    where item.key !~ '^[a-z0-9]{1,100}$'
      or case when jsonb_typeof(item.value)='number' then
        (item.value::numeric < 0 or item.value::numeric > 9999 or trunc(item.value::numeric) <> item.value::numeric)
        else true end) then
    raise exception 'Cantidades inválidas' using errcode='22023';
  end if;

  insert into public.live_qualification_limits(class_id) values(target_class) on conflict do nothing;
  select q.limits into current_limits from public.live_qualification_limits q where q.class_id=target_class for update;
  if current_limits is distinct from expected then raise exception 'Los cupos cambiaron' using errcode='PT409'; end if;
  update public.live_qualification_limits set limits=proposed where class_id=target_class;
  return proposed;
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_live_time_limits(target_event uuid, target_class uuid, expected jsonb DEFAULT NULL::jsonb, proposed jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_settings jsonb;
  class_is_table_c boolean;
  class_is_dr boolean;
begin
  if proposed is null then
    perform 1 from public.events e join public.competition_classes c on c.event_id=e.id
      where e.id=target_event and c.id=target_class and coalesce(e.discipline,'jumping')='jumping'
        and equidate_live_internal.can_manage_event(auth.uid(), e.id, e.end_date);
    if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
    select coalesce(t.settings,'{}'::jsonb) into current_settings
      from public.live_result_starts r left join public.live_time_limits t on t.class_id=r.class_id
      where r.class_id=target_class;
    if not found then raise exception 'La carga todavía no comenzó' using errcode='42501'; end if;
    return current_settings;
  end if;

  select coalesce(c.catalog->'definition'->>'behavior' = 'TC',
      concat_ws(' ',c.name,c.description) ~* '\m(tc|tabla[[:space:]]+c)\M'),
    coalesce(c.catalog->'definition'->>'behavior' = 'DR',
      c.live_format = 'double_round', concat_ws(' ',c.name,c.description) ~* '\m(dr|doble[[:space:]]+recorrido)\M')
  into class_is_table_c, class_is_dr
  from public.events e
  join public.competition_classes c on c.event_id = e.id
  where e.id = target_event and c.id = target_class
    and coalesce(e.discipline, 'jumping') = 'jumping'
    and equidate_live_internal.can_manage_event(auth.uid(), e.id, e.end_date)
  for share of e, c;
  if not found then raise exception 'Concurso no autorizado' using errcode = '42501'; end if;

  perform 1 from public.live_result_starts where class_id = target_class for update;
  if not found then raise exception 'La carga todavía no comenzó' using errcode = '42501'; end if;

  select settings into current_settings from public.live_time_limits where class_id = target_class;
  current_settings := coalesce(current_settings, '{}'::jsonb);
  if expected is distinct from current_settings then
    raise exception 'Otra sesión cambió los tiempos acordados' using errcode = 'PT409';
  end if;

  if jsonb_typeof(proposed) <> 'object' or octet_length(proposed::text) > 4096 then
    raise exception 'Tiempos inválidos' using errcode = '22023';
  end if;
  if proposed ? 'doubleRoundMode' and
      (not class_is_dr or proposed->'doubleRoundMode' <> '"faults_only"'::jsonb) then
    raise exception 'Modalidad inválida' using errcode = '22023';
  end if;
  if (current_settings->'doubleRoundMode') is distinct from (proposed->'doubleRoundMode')
    and (exists (select 1 from public.live_second_round_qualifiers where class_id=target_class)
      or exists (select 1 from public.live_start_snapshots where class_id=target_class and finished_at is not null)
      or exists (select 1 from public.provisional_live_results where class_id=target_class and (phase2_faults is not null or phase2_seconds is not null))
      or exists (select 1 from public.manual_live_entries where class_id=target_class and (phase2_faults is not null or phase2_seconds is not null))
      or exists (select 1 from public.live_result_outcomes where class_id=target_class and part=2)) then
    raise exception 'La modalidad ya no puede cambiar' using errcode = '55000';
  end if;
  if exists (select 1 from jsonb_each(proposed - 'doubleRoundMode') as p(key, value)
    where p.key not in ('1', '2') or jsonb_typeof(p.value) <> 'object') then
    raise exception 'Parte inválida' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_each(proposed - 'doubleRoundMode') p cross join lateral jsonb_each(p.value) f
    where f.key not in ('distance', 'sharedAllowed', 'schoolAllowed', 'thirdAllowed',
      'sharedOptimal', 'schoolOptimal', 'thirdOptimal', 'knockdownSeconds')
      or (f.key = 'knockdownSeconds' and (p.key <> '1' or not class_is_table_c or f.value::text not in ('3','4')))
      or jsonb_typeof(f.value) <> 'number'
      or f.value::text !~ '^[1-9][0-9]{0,5}$'
  ) then
    raise exception 'Ingresá valores positivos en números enteros' using errcode = '22023';
  end if;

  insert into public.live_time_limits(class_id, settings) values (target_class, proposed)
  on conflict (class_id) do update set settings = excluded.settings;
  return proposed;
end $function$;
COMMIT;
