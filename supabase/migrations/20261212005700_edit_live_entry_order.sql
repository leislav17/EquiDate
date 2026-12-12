begin;

-- The displayed label is not the row's identity. Keep existing result/track keys intact.
create function equidate_live_internal.visible_live_entry_label(snapshot jsonb, target_class uuid, entry_key text)
returns text language sql stable set search_path='' as $$
  select case when left(entry_key,2)='p:' then (
    select coalesce(item->>'entry_label',item->>'position')
    from jsonb_array_elements(coalesce(snapshot,'[]'::jsonb)) item
    where item->>'position'=substring(entry_key from 3) limit 1
  ) else (
    select coalesce(m.entry_label,m.position::text)
    from public.manual_live_entries m
    where m.class_id=target_class and 'm:'||m.id::text=entry_key
  ) end
$$;
revoke all on function equidate_live_internal.visible_live_entry_label(jsonb,uuid,text) from public,anon,authenticated;

create function equidate_live_internal.edit_live_entry_with_order(
  target_event uuid, target_class uuid, start_version uuid, target_position integer, target_manual uuid,
  rider_name text, horse_name text, category_name text, club_name text, entry_number text
) returns void language plpgsql security definer set search_path='' as $$
declare
  snapshot jsonb; saved_order text[]; source_order text[]; sequence text[];
  target_key text; old_label text; label text; other text; i integer; anchor integer;
  value_number numeric; value_bis boolean:=false; value_key numeric; other_key numeric;
begin
  label:=nullif(upper(regexp_replace(coalesce(entry_number,''),'^[[:space:]]+|[[:space:]]+$','','g')),'');
  if label is not null and label !~ '^[A-Z]$' then
    if label !~ '^[0-9]{1,16}([[:space:]]*BIS)?$' then raise exception 'Orden inválido' using errcode='22023'; end if;
    label:=regexp_replace(label,'[[:space:]]+','','g');
    value_bis:=right(label,3)='BIS';
    value_number:=regexp_replace(label,'BIS$','')::numeric;
    if value_number < 1 or value_number > 9007199254740991 then raise exception 'Orden inválido' using errcode='22023'; end if;
    label:=value_number::text || case when value_bis then ' bis' else '' end;
  end if;

  -- Reuse the existing auth, event assignment and snapshot validation.
  perform equidate_live_internal.edit_live_entry_club(target_event,target_class,start_version,target_position,target_manual,rider_name,horse_name,category_name,club_name);
  select s.entries into snapshot from public.live_start_snapshots s where s.class_id=target_class
    and s.version_id is not distinct from start_version for update;
  if not found then raise exception 'El orden cambió' using errcode='40001'; end if;
  target_key:=coalesce('m:'||target_manual::text,'p:'||target_position::text);
  old_label:=equidate_live_internal.visible_live_entry_label(snapshot,target_class,target_key);
  if label is not distinct from old_label then return; end if;
  if label is null and (target_position is not null or old_label is not null) then
    raise exception 'Ingresá un número o una letra para el orden' using errcode='22023';
  end if;

  if start_version is null then
    insert into public.live_manual_only_order(class_id) values(target_class) on conflict do nothing;
    select entries into saved_order from public.live_manual_only_order where class_id=target_class for update;
    source_order:='{}';
  else
    insert into public.live_combined_order(class_id,start_version_id) values(target_class,start_version) on conflict do nothing;
    select entries into saved_order from public.live_combined_order where class_id=target_class and start_version_id=start_version for update;
    select array_agg('p:'||pos::text order by ord) into source_order
      from unnest(coalesce(
        (select live_order from public.live_tracking where class_id=target_class and start_version_id=start_version),
        (select array_agg((item->>'position')::integer order by (item->>'position')::integer) from jsonb_array_elements(snapshot) item)
      )) with ordinality as p(pos,ord);
    source_order:=coalesce(source_order,'{}')||coalesce((
      select array_agg('p:'||(item->>'position') order by (item->>'position')::integer) from jsonb_array_elements(snapshot) item
    ),'{}');
  end if;
  source_order:=coalesce(source_order,'{}')||coalesce((
    select array_agg('m:'||id::text order by created_at,id) from public.manual_live_entries where class_id=target_class
  ),'{}');
  select coalesce(array_agg(key order by first_index),'{}') into sequence
    from (select key,min(idx) first_index from unnest(coalesce(saved_order,'{}')||source_order)
      with ordinality as u(key,idx) where key=any(source_order) and key<>target_key group by key) as merged;
  if exists(select 1 from unnest(sequence) key where equidate_live_internal.visible_live_entry_label(snapshot,target_class,key)=label) then
    raise exception 'Ese número o letra ya está ocupado' using errcode='23505';
  end if;

  if value_bis then
    select idx::integer+1 into anchor from unnest(sequence) with ordinality as u(key,idx)
      where equidate_live_internal.visible_live_entry_label(snapshot,target_class,key)=value_number::text
      order by idx limit 1;
  end if;
  if anchor is null then
    value_key:=case when value_number is null then ascii(label) else 100+value_number+case when value_bis then 0.5 else 0 end end;
    for i in 1..cardinality(sequence) loop
      other:=equidate_live_internal.visible_live_entry_label(snapshot,target_class,sequence[i]);
      other_key:=case when other ~ '^[A-Z]$' then ascii(other)
        when other ~ '^[0-9]+( bis)?$' then 100+replace(other,' bis','')::numeric+case when right(other,4)=' bis' then 0.5 else 0 end
        else null end;
      if other_key is null or other_key>value_key then anchor:=i;exit;end if;
    end loop;
  end if;
  if anchor is null then sequence:=array_append(sequence,target_key);
  else sequence:=sequence[1:anchor-1]||array[target_key]||sequence[anchor:cardinality(sequence)]; end if;

  if target_manual is not null then
    update public.manual_live_entries set entry_label=label where id=target_manual and class_id=target_class;
  else
    update public.live_start_snapshots set entries=(
      select jsonb_agg(case when item->>'position'=target_position::text then item||jsonb_build_object('entry_label',label) else item end order by idx)
      from jsonb_array_elements(snapshot) with ordinality as numbered(item,idx)
    ) where class_id=target_class and version_id=start_version;
  end if;
  if start_version is null then
    update public.live_manual_only_order set entries=sequence,revision=revision+1 where class_id=target_class;
  else
    update public.live_combined_order set entries=sequence,revision=revision+1 where class_id=target_class and start_version_id=start_version;
  end if;
end $$;
revoke all on function equidate_live_internal.edit_live_entry_with_order(uuid,uuid,uuid,integer,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function equidate_live_internal.edit_live_entry_with_order(uuid,uuid,uuid,integer,uuid,text,text,text,text,text) to authenticated;

create function public.equidate_edit_live_entry_with_order(
  target_event uuid, target_class uuid, start_version uuid, target_position integer, target_manual uuid,
  rider_name text, horse_name text, category_name text, club_name text, entry_number text
) returns void language sql security invoker set search_path='' as $$
  select equidate_live_internal.edit_live_entry_with_order(target_event,target_class,start_version,target_position,target_manual,rider_name,horse_name,category_name,club_name,entry_number)
$$;
revoke all on function public.equidate_edit_live_entry_with_order(uuid,uuid,uuid,integer,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.equidate_edit_live_entry_with_order(uuid,uuid,uuid,integer,uuid,text,text,text,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.equidate_add_ordered_live_entry(
  target_event uuid, target_class uuid, start_version uuid, rider_name text, horse_name text, category_name text, entry_number text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
    JOIN public.external_event_assignments a ON a.event_id=e.id AND a.user_id=actor
    JOIN auth.users u ON u.id=actor
  WHERE c.id=target_class AND e.id=target_event AND coalesce(e.discipline,'jumping')='jumping'
    AND u.raw_app_meta_data->>'equidate_external'='true'
    AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
    AND (clock_timestamp() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date <= e.end_date+1
  FOR SHARE OF a,e,c,u;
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
END $$;

commit;
