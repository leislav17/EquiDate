begin;

alter table public.competition_catalog drop constraint competition_catalog_check;
alter table public.competition_catalog add constraint competition_catalog_check check (
  (kind='definition' and behavior is not null and behavior in ('TD','2F','2FE','1D','DC','DR','TOD','TC'))
  or (kind<>'definition' and behavior is null)
);
insert into public.competition_catalog(id,kind,code,name,behavior,aliases,active)
values ('7ac575eb-015b-4bfd-8f51-085b90b8cff5','definition','TC','Tabla C','TC',array['Tabla C']::text[],true)
on conflict(kind,code) do nothing;

CREATE OR REPLACE FUNCTION public.equidate_set_class_catalog()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  definition jsonb;
  categories jsonb;
  category_count integer;
  height integer;
  second_height integer;
  special_name text;
  fee numeric;
begin
  if new.catalog is null then return new; end if;
  if tg_op = 'UPDATE' and (new.catalog - 'definition' - 'categories') = (old.catalog - 'definition' - 'categories') then
    new.catalog := old.catalog;
    new.name := old.name;
    new.live_format := old.live_format;
    return new;
  end if;

  select to_jsonb(d) - 'active' into definition
  from public.competition_catalog d
  where d.id = (new.catalog->>'definitionId')::uuid and d.kind = 'definition'
    and (d.active or (tg_op = 'UPDATE' and old.catalog->>'definitionId' = d.id::text));

  select jsonb_agg(to_jsonb(c) - 'active' order by item.ordinal), count(*)
    into categories, category_count
  from jsonb_array_elements_text(new.catalog->'categoryIds') with ordinality item(id, ordinal)
  join public.competition_catalog c on c.id = item.id::uuid
  where c.kind in ('rider','horse')
    and (c.active or (tg_op = 'UPDATE' and (old.catalog->'categoryIds') ? item.id));
  if definition is null or category_count < 1 or category_count <> jsonb_array_length(new.catalog->'categoryIds')
    or category_count <> (select count(distinct value) from jsonb_array_elements_text(new.catalog->'categoryIds')) then
    raise exception 'Seleccioná una definición y categorías válidas' using errcode = '22023';
  end if;

  height := (new.catalog->>'heightCm')::integer;
  second_height := (new.catalog->>'secondHeightCm')::integer;
  special_name := nullif(btrim(new.catalog->>'specialName'), '');
  fee := (new.catalog->>'entryFee')::numeric;
  if height is null or height not between 1 and 300
    or (second_height is not null and (second_height not between 1 and 300 or definition->>'behavior' in ('TD','TOD','TC')))
    or length(special_name) > 120 or fee < 0 or fee > 999999999 or fee <> round(fee, 2) then
    raise exception 'Revisá las alturas, el nombre especial y el costo' using errcode = '22023';
  end if;

  new.catalog := jsonb_build_object(
    'definitionId', definition->'id', 'definition', definition,
    'categoryIds', new.catalog->'categoryIds', 'categories', categories,
    'heightCm', height, 'secondHeightCm', second_height,
    'specialName', special_name, 'entryFee', fee
  );
  new.name := replace(to_char(height / 100.0, 'FM0.00'), '.', ',')
    || case when second_height is null then '' else '/' || replace(to_char(second_height / 100.0, 'FM0.00'), '.', ',') end
    || ' m · ' || (definition->>'code') || coalesce(' · ' || special_name, '');
  new.live_format := case when definition->>'behavior' = 'DR' then 'double_round' else null end;
  return new;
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
begin
  perform 1 from auth.users u
  where u.id = auth.uid() and u.raw_app_meta_data->>'equidate_external' = 'true'
    and (u.banned_until is null or u.banned_until <= clock_timestamp()) for share;
  if not found then raise exception 'Cuenta no autorizada' using errcode = '42501'; end if;

  select coalesce(c.catalog->'definition'->>'behavior' = 'TC',
      concat_ws(' ',c.name,c.description) ~* '\m(tc|tabla[[:space:]]+c)\M') into class_is_table_c
  from public.external_event_assignments a
  join public.events e on e.id = a.event_id
  join public.competition_classes c on c.event_id = e.id
  where a.user_id = auth.uid() and e.id = target_event and c.id = target_class
    and coalesce(e.discipline, 'jumping') = 'jumping'
    and (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date <= e.end_date + 1
  for share of a, e, c;
  if not found then raise exception 'Concurso no autorizado' using errcode = '42501'; end if;

  perform 1 from public.live_result_starts where class_id = target_class for update;
  if not found then raise exception 'La carga todavía no comenzó' using errcode = '42501'; end if;

  select settings into current_settings from public.live_time_limits where class_id = target_class;
  current_settings := coalesce(current_settings, '{}'::jsonb);
  if proposed is null then return current_settings; end if;
  if expected is distinct from current_settings then
    raise exception 'Otra sesión cambió los tiempos acordados' using errcode = '40001';
  end if;

  if jsonb_typeof(proposed) <> 'object' or octet_length(proposed::text) > 4096 then
    raise exception 'Tiempos inválidos' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(proposed) as p(key, value)
    where p.key not in ('1', '2') or jsonb_typeof(p.value) <> 'object') then
    raise exception 'Parte inválida' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_each(proposed) p cross join lateral jsonb_each(p.value) f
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
