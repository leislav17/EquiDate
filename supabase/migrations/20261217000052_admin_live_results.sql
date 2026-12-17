BEGIN;
-- The live editor accepts existing full Admins without creating external assignments.
-- Keep the external window and row lock, along with each operation's class and snapshot checks.
CREATE FUNCTION equidate_live_internal.can_manage_event(p_actor uuid, p_event uuid, p_end date)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE metadata jsonb;
BEGIN
  SELECT u.raw_app_meta_data INTO metadata FROM auth.users u
  WHERE u.id = p_actor AND (u.banned_until IS NULL OR u.banned_until <= clock_timestamp())
  FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF metadata->'equidate_admin' = 'true'::jsonb OR metadata->>'role' = 'superadmin' THEN
    RETURN true;
  END IF;
  IF metadata->>'equidate_external' IS DISTINCT FROM 'true' OR p_end IS NULL
     OR (clock_timestamp() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date > p_end + 1 THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM public.external_event_assignments a
  WHERE a.user_id = p_actor AND a.event_id = p_event FOR SHARE;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION equidate_live_internal.can_manage_event(uuid,uuid,date) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION equidate_live_internal.manage_double_round_order(target_class uuid, start_version uuid, expected_revision integer, new_entries text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid:=auth.uid(); current_order text[]; current_revision integer;
  snapshot jsonb; mode text;
begin
  select coalesce(c.catalog->'definition'->>'behavior',
    case when c.live_format='double_round' or concat_ws(' ',c.name,c.description) ~* '\m(dr|doble recorrido)\M' then 'DR' end)
    into mode
  from public.competition_classes c join public.events e on e.id=c.event_id
  where c.id=target_class and coalesce(e.discipline,'jumping')='jumping'
    and equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
  for share of c, e;
  if not found or mode is distinct from 'DR' then raise exception 'Prueba no autorizada' using errcode='42501'; end if;

  select s.entries into snapshot from public.live_start_snapshots s
    where s.class_id=target_class and s.version_id is not distinct from start_version
    for update;
  if not found then raise exception 'El listado cambió' using errcode='40001'; end if;
  select entries,revision into current_order,current_revision from public.live_double_round_order d
    where d.class_id=target_class and d.start_version_id is not distinct from start_version;
  current_order:=coalesce(current_order,'{}');
  current_revision:=coalesce(current_revision,0);
  if new_entries is null then return jsonb_build_object('entries',current_order,'revision',current_revision); end if;
  if expected_revision is distinct from current_revision then raise exception 'Otra sesión cambió el orden' using errcode='40001'; end if;

  if cardinality(new_entries)>1500 or array_ndims(new_entries)>1 or array_position(new_entries,null::text) is not null
     or (select count(distinct k) from unnest(new_entries) as keys(k))<>cardinality(new_entries)
     or exists (
       select 1 from unnest(new_entries) as keys(k)
       where not exists (
          select 1 from public.live_second_round_qualifiers q where q.class_id=target_class and
          ((k ~ '^m:[0-9a-f-]{36}$' and q.entry_key=k and exists(
             select 1 from public.manual_live_entries m where m.class_id=target_class and 'm:'||m.id::text=k))
           or (k ~ '^p:[1-9][0-9]{0,8}$' and q.entry_key='p:'||start_version::text||':'||substring(k from 3) and exists(
             select 1 from jsonb_array_elements(snapshot) part where part->>'position'=substring(k from 3))))
       )
     ) then raise exception 'El orden puede incluir solo binomios del segundo recorrido' using errcode='22023'; end if;

  insert into public.live_double_round_order(class_id,start_version_id,entries,revision)
  values(target_class,start_version,new_entries,current_revision+1)
  on conflict(class_id) do update set start_version_id=excluded.start_version_id,entries=excluded.entries,revision=excluded.revision;
  return jsonb_build_object('entries',new_entries,'revision',current_revision+1);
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
  where c.id=target_class
    and coalesce(e.discipline,'jumping')='jumping'
    and equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
  for share of c, e;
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

CREATE OR REPLACE FUNCTION public.equidate_add_ordered_live_entry(target_event uuid, target_class uuid, start_version uuid, rider_name text, horse_name text, category_name text, entry_number text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid := auth.uid(); all_rows text[]; saved_order text[]; sequence text[]; new_id uuid;
        label text; target_number numeric; is_bis boolean; anchor integer; i integer; k text; other text; item jsonb;
        snapshot jsonb; other_number numeric;
BEGIN
  IF coalesce(length(btrim(rider_name)),0) NOT BETWEEN 1 AND 160
     OR coalesce(length(btrim(horse_name)),0) NOT BETWEEN 1 AND 160
     OR coalesce(length(btrim(category_name)),0) NOT BETWEEN 1 AND 160
  THEN RAISE EXCEPTION 'Completá jinete, caballo y categoría' USING ERRCODE='22023'; END IF;
  label := nullif(upper(regexp_replace(coalesce(entry_number,''),'^[[:space:]]+|[[:space:]]+$','','g')),'');
  IF label IS NOT NULL AND label !~ '^[A-Z]$' THEN
    IF label !~ '^[0-9]{1,16}([[:space:]]*BIS)?$' THEN RAISE EXCEPTION 'Orden inválido' USING ERRCODE='22023'; END IF;
    label := regexp_replace(label,'[[:space:]]+','','g');
    is_bis := right(label,3)='BIS';
    target_number := regexp_replace(label,'BIS$','')::numeric;
    IF target_number < 1 OR target_number > 9007199254740991 THEN
      RAISE EXCEPTION 'Orden inválido' USING ERRCODE='22023';
    END IF;
    label := target_number::text || CASE WHEN is_bis THEN ' bis' ELSE '' END;
  END IF;

  PERFORM 1 FROM public.competition_classes c
    JOIN public.events e ON e.id=c.event_id
  WHERE c.id=target_class AND e.id=target_event AND coalesce(e.discipline,'jumping')='jumping'
    AND equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
  for share of e, c;
  IF NOT FOUND THEN RAISE EXCEPTION 'Concurso no autorizado' USING ERRCODE='42501'; END IF;
  SELECT s.entries INTO snapshot FROM public.live_start_snapshots s
  WHERE s.class_id=target_class AND s.version_id IS NOT DISTINCT FROM start_version FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El listado cambió o no empezó el vivo' USING ERRCODE='40001'; END IF;

  IF start_version IS NULL THEN
    INSERT INTO public.live_manual_only_order(class_id) VALUES(target_class) ON CONFLICT DO NOTHING;
    SELECT entries INTO saved_order FROM public.live_manual_only_order WHERE class_id=target_class FOR UPDATE;
    all_rows := '{}';
  ELSE
    INSERT INTO public.live_combined_order(class_id,start_version_id) VALUES(target_class,start_version) ON CONFLICT DO NOTHING;
    SELECT entries INTO saved_order FROM public.live_combined_order WHERE class_id=target_class AND start_version_id=start_version FOR UPDATE;
    SELECT array_agg('p:'||p::text ORDER BY ord) INTO all_rows
    FROM unnest(coalesce(
      (SELECT live_order FROM public.live_tracking WHERE class_id=target_class AND start_version_id=start_version),
      (SELECT array_agg((source.value->>'position')::integer ORDER BY (source.value->>'position')::integer) FROM jsonb_array_elements(snapshot) AS source(value))
    )) WITH ORDINALITY x(p,ord);
    FOR item IN SELECT value FROM jsonb_array_elements(snapshot) LOOP
      k := 'p:'||(item->>'position');
      IF NOT (k=ANY(coalesce(all_rows,'{}'))) THEN all_rows:=array_append(all_rows,k); END IF;
    END LOOP;
  END IF;
  all_rows:=coalesce(all_rows,'{}')||coalesce((SELECT array_agg('m:'||id::text ORDER BY created_at,id) FROM public.manual_live_entries WHERE class_id=target_class),'{}');
  SELECT coalesce(array_agg(key ORDER BY first_index),'{}') INTO sequence
    FROM (SELECT key,min(idx) AS first_index
      FROM unnest(coalesce(saved_order,'{}')||all_rows) WITH ORDINALITY AS u(key,idx)
      WHERE key=ANY(all_rows) GROUP BY key) AS merged;

  anchor := null;
  IF label IS NOT NULL THEN
    IF is_bis THEN
      -- Anchor to the plain number even when another row was manually moved.
      SELECT idx::integer INTO anchor
      FROM unnest(sequence) WITH ORDINALITY AS u(key,idx)
      WHERE equidate_live_internal.visible_live_entry_label(snapshot,target_class,key)=target_number::text
      ORDER BY idx LIMIT 1;
      IF anchor IS NOT NULL THEN
        anchor := anchor+1;
        WHILE anchor <= cardinality(sequence) LOOP
          other:=equidate_live_internal.visible_live_entry_label(snapshot,target_class,sequence[anchor]);
          IF other IS DISTINCT FROM label THEN EXIT; END IF;
          anchor:=anchor+1;
        END LOOP;
      END IF;
    END IF;
    IF anchor IS NULL THEN
      FOR i IN 1..cardinality(sequence) LOOP
        k:=sequence[i];
        other:=equidate_live_internal.visible_live_entry_label(snapshot,target_class,k);
        IF target_number IS NULL THEN
          IF other IS NULL OR other !~ '^[A-Z]$' OR other COLLATE "C" > label COLLATE "C" THEN anchor:=i; EXIT; END IF;
        ELSIF other ~ '^[0-9]+( bis)?$' THEN
          other_number:=replace(other,' bis','')::numeric;
          IF other_number>target_number OR (other_number=target_number AND NOT is_bis AND right(other,4)=' bis') THEN
            anchor:=i; EXIT;
          END IF;
        END IF;
      END LOOP;
    END IF;
  END IF;

  INSERT INTO public.manual_live_entries(id,class_id,rider,horse,category,entry_label)
  VALUES(gen_random_uuid(),target_class,btrim(rider_name),btrim(horse_name),btrim(category_name),label) RETURNING id INTO new_id;
  k:='m:'||new_id::text;
  IF anchor IS NULL THEN sequence:=array_append(sequence,k);
  ELSE sequence:=sequence[1:anchor-1]||ARRAY[k]||sequence[anchor:cardinality(sequence)]; END IF;
  IF start_version IS NULL THEN
    UPDATE public.live_manual_only_order SET entries=sequence,revision=revision+1 WHERE class_id=target_class;
  ELSE
    UPDATE public.live_combined_order SET entries=sequence,revision=revision+1 WHERE class_id=target_class AND start_version_id=start_version;
  END IF;
  RETURN new_id;
END $function$;

CREATE OR REPLACE FUNCTION public.equidate_advance_combined(actor uuid, target_event uuid, target_class uuid, start_version uuid, current_key text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare sequence text[]; next_key text; pos integer; manual_id uuid; current_manual uuid; current_position integer;
begin
  perform 1 from public.events e join public.competition_classes c on c.event_id=e.id
    where e.id=target_event and c.id=target_class and coalesce(e.discipline,'jumping')='jumping' and equidate_live_internal.can_manage_event(actor, e.id, e.end_date) for share of e, c;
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
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_clear_live_current(target_event uuid, target_class uuid, start_version uuid, target_position integer, target_manual uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid := auth.uid();
BEGIN
  IF (target_position IS NULL) = (target_manual IS NULL) THEN
    RAISE EXCEPTION 'Binomio inválido' USING ERRCODE='22023';
  END IF;
  IF target_manual IS NOT NULL THEN
    PERFORM public.equidate_manual_tracking_action(actor,target_event,target_class,target_manual,'advance');
  ELSE
    -- The restore action also clears no-shows, so validate permission directly instead.
    PERFORM 1 FROM public.competition_classes c
      JOIN public.events e ON e.id=c.event_id
      JOIN public.live_start_snapshots s ON s.class_id=c.id AND s.version_id=start_version
    WHERE c.id=target_class AND e.id=target_event AND coalesce(e.discipline,'jumping')='jumping'
      AND equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
    for share of e, c, s;
    IF NOT FOUND THEN RAISE EXCEPTION 'Concurso no autorizado' USING ERRCODE='42501'; END IF;
    UPDATE public.live_tracking SET current_position=NULL
    WHERE class_id=target_class AND start_version_id=start_version AND current_position=target_position;
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.equidate_edit_live_entry(actor uuid, target_event uuid, target_class uuid, start_version uuid, target_position integer, target_manual uuid, rider_name text, horse_name text, category_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if (target_position is null) = (target_manual is null)
     or coalesce(length(btrim(rider_name)), 0) not between 1 and 160
     or coalesce(length(btrim(horse_name)), 0) not between 1 and 160
     or coalesce(length(btrim(category_name)), 0) not between 1 and 160 then
    raise exception 'Datos inválidos' using errcode = '22023';
  end if;
  perform 1 from public.events e
  join public.competition_classes c on c.event_id = e.id
  where e.id = target_event and c.id = target_class
    and coalesce(e.discipline, 'jumping') = 'jumping'
    and equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
  for share of e, c;
  if not found then raise exception 'Concurso no autorizado' using errcode = '42501'; end if;

  perform 1 from public.live_start_snapshots
  where class_id = target_class and version_id is not distinct from start_version for update;
  if not found then raise exception 'La lista del vivo cambió' using errcode = '40001'; end if;

  if target_manual is not null then
    update public.manual_live_entries
    set rider = btrim(rider_name), horse = btrim(horse_name), category = btrim(category_name)
    where class_id = target_class and id = target_manual;
  else
    update public.live_start_snapshots s
    set entries = (
      select jsonb_agg(
        case when (item->>'position')::integer = target_position
          then item || jsonb_build_object('rider', btrim(rider_name), 'horse', btrim(horse_name), 'category', btrim(category_name))
          else item end order by ordinal
      )
      from jsonb_array_elements(s.entries) with ordinality as rows(item, ordinal)
    )
    where s.class_id = target_class and exists (
      select 1 from jsonb_array_elements(s.entries) item
      where (item->>'position')::integer = target_position
    );
  end if;
  if not found then raise exception 'No se encontró el binomio' using errcode = '22023'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_external_save_live_result(actor uuid, target_event uuid, target_class uuid, start_version uuid, target_position integer, faults integer, seconds numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare event_end date;
begin
  if actor is null or target_event is null or target_class is null or start_version is null or target_position is null or target_position < 1 or faults is null or faults not between 0 and 999 or seconds < 0 or seconds > 9999999 or seconds <> round(seconds, 2) then raise exception 'Datos inválidos'; end if;
  select e.end_date into event_end from public.events e where e.id=target_event and coalesce(e.discipline,'jumping')='jumping' for share;
  if not found or not equidate_live_internal.can_manage_event(actor, target_event, event_end) then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_live_qualification_limits(target_event uuid, target_class uuid, expected jsonb DEFAULT NULL::jsonb, proposed jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := auth.uid(); current_limits jsonb;
begin
  perform 1 from public.competition_classes c
    join public.events e on e.id = c.event_id
    join public.live_start_snapshots s on s.class_id = c.id
  where c.id = target_class and e.id = target_event and coalesce(e.discipline,'jumping')='jumping'
    and equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
  for share of c, e, s;
  if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;

  if proposed is null then
    select q.limits into current_limits from public.live_qualification_limits q where q.class_id=target_class;
    return coalesce(current_limits,'{}'::jsonb);
  end if;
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
  if current_limits is distinct from expected then raise exception 'Los cupos cambiaron' using errcode='40001'; end if;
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
begin

  select coalesce(c.catalog->'definition'->>'behavior' = 'TC',
      concat_ws(' ',c.name,c.description) ~* '\m(tc|tabla[[:space:]]+c)\M') into class_is_table_c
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

CREATE OR REPLACE FUNCTION public.equidate_live_tracking_action(actor uuid, target_event uuid, target_class uuid, start_version uuid, target_position integer, action text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare event_end date; current_pos integer; next_pos integer;
begin
  if actor is null or target_event is null or target_class is null or start_version is null or target_position is null or target_position < 1 or action not in ('current','absent','restore','advance') then raise exception 'Datos inv�lidos'; end if;
  select e.end_date into event_end from public.events e where e.id=target_event and coalesce(e.discipline,'jumping')='jumping' for share;
  if not found or not equidate_live_internal.can_manage_event(actor, target_event, event_end) then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
  perform 1 from public.competition_classes c where c.id=target_class and c.event_id=target_event for share;
  if not found then raise exception 'Prueba inv�lida'; end if;
  perform 1 from public.live_start_snapshots h where h.class_id=target_class and h.version_id=start_version for share;
  if not found then raise exception 'El orden publicado cambi�' using errcode='40001'; end if;
  perform 1 from public.live_start_snapshots v, jsonb_array_elements(v.entries) item where v.class_id=target_class and v.version_id=start_version and (item->>'position')::integer=target_position;
  if not found then raise exception 'Binomio inv�lido'; end if;
  insert into public.live_tracking(class_id,start_version_id) values(target_class,start_version) on conflict do nothing;
  select current_position into current_pos from public.live_tracking where class_id=target_class and start_version_id=start_version for update;
  if action='current' then
    if exists(select 1 from public.live_tracking where class_id=target_class and start_version_id=start_version and target_position=any(no_shows)) then raise exception 'El binomio no se present�'; end if;
    update public.live_tracking set current_position=target_position where class_id=target_class and start_version_id=start_version;
  elsif action='restore' then
    update public.live_tracking set no_shows=array_remove(no_shows,target_position) where class_id=target_class and start_version_id=start_version;
  elsif action='absent' then
    if exists(select 1 from public.provisional_live_results where class_id=target_class and start_version_id=start_version and position=target_position) then raise exception 'Ya tiene resultado'; end if;
    update public.live_tracking set no_shows=array_append(array_remove(no_shows,target_position),target_position) where class_id=target_class and start_version_id=start_version;
  end if;
  if current_pos=target_position and action in ('absent','advance') then
    select candidate.pos into next_pos from unnest(coalesce(
      (select live_order from public.live_tracking where class_id=target_class and start_version_id=start_version),
      (select array_agg((item->>'position')::integer order by (item->>'position')::integer) from public.live_start_snapshots v cross join lateral jsonb_array_elements(v.entries) item where v.class_id=target_class and v.version_id=start_version)
    )) with ordinality candidate(pos,idx)
    where candidate.idx > coalesce(array_position(coalesce((select live_order from public.live_tracking where class_id=target_class and start_version_id=start_version),
      (select array_agg((item->>'position')::integer order by (item->>'position')::integer) from public.live_start_snapshots v cross join lateral jsonb_array_elements(v.entries) item where v.class_id=target_class and v.version_id=start_version)),target_position),0)
      and not exists(select 1 from public.provisional_live_results r where r.class_id=target_class and r.start_version_id=start_version and r.position=candidate.pos)
      and not exists(select 1 from public.live_tracking t where t.class_id=target_class and t.start_version_id=start_version and candidate.pos=any(t.no_shows)) order by candidate.idx limit 1;
    update public.live_tracking set current_position=next_pos where class_id=target_class and start_version_id=start_version;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_manual_tracking_action(actor uuid, target_event uuid, target_class uuid, target_manual uuid, action text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare was_current boolean; version_id uuid;
begin
  if actor is null or target_event is null or target_class is null or target_manual is null or action not in ('current','absent','restore','advance') then raise exception 'Datos inválidos'; end if;
  perform 1 from public.events e join public.competition_classes c on c.event_id=e.id
    where e.id=target_event and c.id=target_class and coalesce(e.discipline,'jumping')='jumping'
      and equidate_live_internal.can_manage_event(actor, e.id, e.end_date) for share of e, c;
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
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_remove_live_entry(actor uuid, target_event uuid, target_class uuid, start_version uuid, target_position integer, target_manual uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  removed_key text;
  qualifier_key text;
begin
  if (target_position is null) = (target_manual is null) then
    raise exception 'Datos inválidos' using errcode = '22023';
  end if;
  perform 1 from public.events e
  join public.competition_classes c on c.event_id = e.id
  where e.id = target_event and c.id = target_class
    and coalesce(e.discipline, 'jumping') = 'jumping'
    and equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
  for share of e, c;
  if not found then raise exception 'Concurso no autorizado' using errcode = '42501'; end if;

  perform 1 from public.live_start_snapshots
  where class_id = target_class and version_id is not distinct from start_version for update;
  if not found then raise exception 'La lista del vivo cambió' using errcode = '40001'; end if;

  if target_manual is not null then
    perform 1 from public.manual_live_entries
    where class_id = target_class and id = target_manual for update;
    if not found then return; end if;
    removed_key := 'm:' || target_manual;
    qualifier_key := removed_key;

    update public.manual_live_tracking
    set current_manual_id = case when current_manual_id = target_manual then null else current_manual_id end,
        no_shows = array_remove(no_shows, target_manual)
    where class_id = target_class;

    delete from public.manual_live_entries
    where class_id = target_class and id = target_manual;
  else
    if start_version is null then raise exception 'Binomio inválido' using errcode = '22023'; end if;
    if not exists (
      select 1 from public.live_start_snapshots s
      cross join lateral jsonb_array_elements(s.entries) item
      where s.class_id = target_class and (item->>'position')::integer = target_position
    ) then return; end if;
    removed_key := 'p:' || target_position;
    qualifier_key := 'p:' || start_version || ':' || target_position;

    update public.live_start_snapshots s
    set entries = coalesce((
      select jsonb_agg(item order by ordinal)
      from jsonb_array_elements(s.entries) with ordinality as rows(item, ordinal)
      where (item->>'position')::integer <> target_position
    ), '[]'::jsonb)
    where s.class_id = target_class;

    update public.live_tracking
    set current_position = case when current_position = target_position then null else current_position end,
        no_shows = array_remove(no_shows, target_position),
        live_order = array_remove(live_order, target_position)
    where class_id = target_class and start_version_id = start_version;

    delete from public.provisional_live_results
    where class_id = target_class and start_version_id = start_version and position = target_position;
  end if;

  delete from public.live_second_round_qualifiers
  where class_id = target_class and entry_key = qualifier_key;

  if start_version is null then
    update public.live_manual_only_order
    set entries = array_remove(entries, removed_key), revision = revision + 1
    where class_id = target_class;
  else
    update public.live_combined_order
    set entries = array_remove(entries, removed_key), revision = revision + 1
    where class_id = target_class and start_version_id = start_version;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_reorder_live(actor uuid, target_event uuid, target_class uuid, start_version uuid, expected_order integer[], new_order integer[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare event_end date; original_order integer[]; actual_order integer[]; n integer;
begin
  if actor is null or target_event is null or target_class is null or start_version is null or expected_order is null or new_order is null then raise exception 'Datos inv�lidos'; end if;
  select e.end_date into event_end from public.events e where e.id=target_event and coalesce(e.discipline,'jumping')='jumping' for share;
  if not found or not equidate_live_internal.can_manage_event(actor, target_event, event_end) then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
  perform 1 from public.competition_classes c where c.id=target_class and c.event_id=target_event for share;
  if not found then raise exception 'Prueba inv�lida'; end if;
  perform 1 from public.live_start_snapshots h where h.class_id=target_class and h.version_id=start_version for share;
  if not found then raise exception 'El orden publicado cambi�' using errcode='40001'; end if;
  select array_agg((item->>'position')::integer order by (item->>'position')::integer) into original_order from public.live_start_snapshots v cross join lateral jsonb_array_elements(v.entries) item where v.class_id=target_class and v.version_id=start_version;
  if original_order is null or cardinality(new_order) <> cardinality(original_order) or array_position(new_order,null) is not null then raise exception 'Orden inv�lido'; end if;
  select count(distinct x) into n from unnest(new_order) x;
  if n <> cardinality(original_order) or not (new_order @> original_order and original_order @> new_order) then raise exception 'Orden inv�lido'; end if;
  insert into public.live_tracking(class_id,start_version_id) values(target_class,start_version) on conflict do nothing;
  select coalesce(live_order,original_order) into actual_order from public.live_tracking where class_id=target_class and start_version_id=start_version for update;
  if expected_order is distinct from actual_order then raise exception 'El orden cambi�; actualiz�' using errcode='40001'; end if;
  update public.live_tracking set live_order=new_order where class_id=target_class and start_version_id=start_version;
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_set_combined_live_order(actor uuid, target_event uuid, target_class uuid, start_version uuid, expected_revision bigint, new_entries text[])
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actual_revision bigint; valid_entries text[]; result_revision bigint;
begin
  if actor is null or new_entries is null or array_position(new_entries, null) is not null
    then raise exception 'Datos inv�lidos'; end if;
  perform 1 from public.events e
    join public.competition_classes c on c.event_id=e.id
    join public.live_start_snapshots h on h.class_id=c.id
    where e.id=target_event and c.id=target_class
      and h.version_id=start_version and coalesce(e.discipline,'jumping')='jumping'
      and equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
    for share of e, c, h;
  if not found then raise exception 'Acceso o listado inv�lido' using errcode='42501'; end if;
  select array_agg(k order by k) into valid_entries from (
    select 'p:' || (item->>'position') as k
      from public.live_start_snapshots v cross join lateral jsonb_array_elements(v.entries) item
      where v.class_id=target_class and v.version_id=start_version
    union all
    select 'm:' || m.id::text from public.manual_live_entries m where m.class_id=target_class
  ) entries;
  if coalesce(cardinality(valid_entries),0) <> cardinality(new_entries)
     or (select array_agg(x order by x) from unnest(new_entries) x)
       is distinct from valid_entries then raise exception 'Orden inv�lido'; end if;
  insert into public.live_combined_order(class_id,start_version_id)
    values(target_class,start_version) on conflict do nothing;
  select revision into actual_revision from public.live_combined_order
    where class_id=target_class and start_version_id=start_version for update;
  if actual_revision <> expected_revision then
    raise exception 'El orden cambi�; actualiz�' using errcode='40001';
  end if;
  update public.live_combined_order set entries=new_entries, revision=revision+1
    where class_id=target_class and start_version_id=start_version returning revision into result_revision;
  insert into public.live_tracking(class_id,start_version_id,live_order)
    values(target_class,start_version, array(select substring(k from 3)::integer from unnest(new_entries) with ordinality as t(k,n) where k like 'p:%' order by n))
    on conflict(class_id,start_version_id) do update set live_order=excluded.live_order;
  return result_revision;
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_set_live_visibility(actor uuid, target_event uuid, target_class uuid, visible boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare event_end date;
begin
  if actor is null or target_event is null or target_class is null or visible is null then raise exception 'Datos inválidos'; end if;
  select e.end_date into event_end from public.events e where e.id=target_event and coalesce(e.discipline,'jumping')='jumping' for share;
  if not found or not equidate_live_internal.can_manage_event(actor, target_event, event_end) then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
  perform 1 from public.competition_classes c where c.id=target_class and c.event_id=target_event for share;
  if not found then raise exception 'Prueba inválida' using errcode='42501'; end if;
  update public.live_result_starts set public_visible=visible where class_id=target_class;
  if not found then raise exception 'La carga todavía no comenzó'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_set_manual_only_order(actor uuid, target_event uuid, target_class uuid, expected_revision bigint, new_entries text[])
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actual_revision bigint; valid_entries text[]; result_revision bigint;
begin
  if actor is null or target_event is null or target_class is null or expected_revision is null or new_entries is null or array_position(new_entries,null) is not null then raise exception 'Datos inv�lidos'; end if;
  perform 1 from public.events e join public.competition_classes c on c.event_id=e.id
    where e.id=target_event and c.id=target_class and coalesce(e.discipline,'jumping')='jumping'
    and equidate_live_internal.can_manage_event(actor, e.id, e.end_date) for share of e, c;
  if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
  perform 1 from public.live_start_snapshots h
    where h.class_id=target_class and h.version_id is null for share;
  if not found then raise exception 'El listado cambió' using errcode='40001'; end if;
  select array_agg('m:'||m.id::text order by 'm:'||m.id::text) into valid_entries from public.manual_live_entries m where m.class_id=target_class;
  if coalesce(cardinality(valid_entries),0)<>cardinality(new_entries) or (select array_agg(x order by x) from unnest(new_entries) x) is distinct from valid_entries then raise exception 'Orden inv�lido'; end if;
  insert into public.live_manual_only_order(class_id) values(target_class) on conflict do nothing;
  select revision into actual_revision from public.live_manual_only_order where class_id=target_class for update;
  if actual_revision<>expected_revision then raise exception 'El orden cambi�' using errcode='40001'; end if;
  update public.live_manual_only_order set entries=new_entries,revision=revision+1 where class_id=target_class returning revision into result_revision;
  return result_revision;
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_set_second_round_qualification(actor uuid, target_event uuid, target_class uuid, start_version uuid, target_position integer, target_manual uuid, qualified boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare event_end date; selected_key text;
begin
  if actor is null or target_event is null or target_class is null or qualified is null or ((target_manual is null)=(target_position is null)) then raise exception 'Datos inv�lidos'; end if;
  select e.end_date into event_end from public.events e where e.id=target_event and coalesce(e.discipline,'jumping')='jumping' for share;
  if not found or not equidate_live_internal.can_manage_event(actor, target_event, event_end) then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
  perform 1 from public.competition_classes c where c.id=target_class and c.event_id=target_event and (case when c.catalog is not null then c.catalog->'definition'->>'behavior' in ('1D','DR') else (c.live_format='double_round' or (c.live_format is null and (coalesce(c.name,'') || ' ' || coalesce(c.description,'')) ~* '(^|[^[:alnum:]_])(dr|doble[[:space:]]+recorrido|1[[:space:]]*(d|desempate)|un[[:space:]]+desempate)($|[^[:alnum:]_])')) end) for share;
  if not found then raise exception 'Prueba no autorizada o modalidad inv�lida' using errcode='42501'; end if;
  if not exists(select 1 from public.live_start_snapshots where class_id=target_class) then raise exception 'La carga no comenzó'; end if;
  if target_manual is not null then
    perform 1 from public.manual_live_entries m where m.id=target_manual and m.class_id=target_class for share;
    if not found then raise exception 'Binomio inv�lido'; end if;
    selected_key:='m:'||target_manual::text;
  else
    if target_position<1 or start_version is null then raise exception 'Binomio inv�lido'; end if;
    perform 1 from public.live_start_snapshots h where h.class_id=target_class and h.version_id=start_version for share;
    if not found then raise exception 'El listado cambi�' using errcode='40001'; end if;
    perform 1 from public.live_start_snapshots v cross join lateral jsonb_array_elements(v.entries) item where v.class_id=target_class and v.version_id=start_version and (item->>'position')::integer=target_position;
    if not found then raise exception 'Binomio inv�lido'; end if;
    selected_key:='p:'||start_version::text||':'||target_position::text;
  end if;
  if qualified then insert into public.live_second_round_qualifiers(class_id,entry_key) values(target_class,selected_key) on conflict do nothing;
  else delete from public.live_second_round_qualifiers q where q.class_id=target_class and q.entry_key=selected_key;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_start_catalog_live(actor uuid, target_event uuid, target_class uuid, confirmed_differences text[])
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  category_catalog jsonb;
  current_entries jsonb;
  differences text[];
begin
  select c.catalog->'categories' into category_catalog
  from public.competition_classes c
  join public.events e on e.id = c.event_id
  where c.id = target_class and e.id = target_event and coalesce(e.discipline,'jumping') = 'jumping'
    and equidate_live_internal.can_manage_event(actor, e.id, e.end_date)
  for share of c, e;
  if not found then raise exception 'Prueba no autorizada' using errcode = '42501'; end if;

  select v.entries into current_entries from public.start_lists h
  join public.start_list_versions v on v.class_id = h.class_id and v.id = h.version_id
  where h.class_id = target_class for share of h;
  if category_catalog is not null then
    select array_agg(distinct label order by label) into differences
    from (
      select coalesce(nullif(btrim(entry->>'category'), ''), 'Sin categoría') as label
      from jsonb_array_elements(coalesce(current_entries, '[]')) entry
      where not exists (
        select 1 from jsonb_array_elements(category_catalog) c
        cross join lateral jsonb_array_elements_text((c->'aliases') || jsonb_build_array(c->>'name', c->>'code')) alias
        where public.equidate_category_key(alias) = public.equidate_category_key(entry->>'category')
      )
    ) missing;
    if differences is not null and differences is distinct from confirmed_differences then
      return differences;
    end if;
  end if;

  perform public.equidate_start_live_results(actor, target_event, target_class);
  return '{}';
end $function$;

CREATE OR REPLACE FUNCTION public.equidate_start_live_results(actor uuid, target_event uuid, target_class uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare event_end date;
begin
  if actor is null or target_event is null or target_class is null then raise exception 'Datos inv�lidos'; end if;
  select e.end_date into event_end from public.events e where e.id=target_event and coalesce(e.discipline,'jumping')='jumping' for share;
  if not found or not equidate_live_internal.can_manage_event(actor, target_event, event_end) then raise exception 'Concurso no autorizado' using errcode='42501'; end if;
  perform 1 from public.competition_classes c where c.id=target_class and c.event_id=target_event for share;
  if not found then raise exception 'Prueba inv�lida' using errcode='42501'; end if;
  insert into public.live_result_starts(class_id) values(target_class) on conflict do nothing;
end $function$;

COMMIT;
