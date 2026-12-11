BEGIN;

-- Do not let one operator clear another binomio that entered in the meantime.
CREATE FUNCTION public.equidate_clear_live_current(
  target_event uuid, target_class uuid, start_version uuid, target_position integer, target_manual uuid
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
      JOIN public.external_event_assignments a ON a.event_id=e.id AND a.user_id=actor
      JOIN auth.users u ON u.id=actor
      JOIN public.live_start_snapshots s ON s.class_id=c.id AND s.version_id=start_version
    WHERE c.id=target_class AND e.id=target_event AND coalesce(e.discipline,'jumping')='jumping'
      AND u.raw_app_meta_data->>'equidate_external'='true'
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      AND (clock_timestamp() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date <= e.end_date+1
    FOR SHARE OF a,e,c,s,u;
    IF NOT FOUND THEN RAISE EXCEPTION 'Concurso no autorizado' USING ERRCODE='42501'; END IF;
    UPDATE public.live_tracking SET current_position=NULL
    WHERE class_id=target_class AND start_version_id=start_version AND current_position=target_position;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.equidate_clear_live_current(uuid,uuid,uuid,integer,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_clear_live_current(uuid,uuid,uuid,integer,uuid) TO authenticated;

-- Keep the displayed order and the sequence used by automatic track advance identical.
CREATE FUNCTION public.equidate_add_ordered_live_entry(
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
      anchor := array_position(sequence,'p:'||target_number::text);
      IF anchor IS NOT NULL THEN
        anchor := anchor+1;
        WHILE anchor <= cardinality(sequence) LOOP
          IF left(sequence[anchor],2)<>'m:' THEN EXIT; END IF;
          SELECT coalesce(entry_label,position::text) INTO other FROM public.manual_live_entries
            WHERE id=substring(sequence[anchor] from 3)::uuid;
          IF other IS DISTINCT FROM label THEN EXIT; END IF;
          anchor:=anchor+1;
        END LOOP;
      END IF;
    END IF;
    IF anchor IS NULL THEN
      FOR i IN 1..cardinality(sequence) LOOP
        k:=sequence[i];
        IF left(k,2)='p:' THEN other:=substring(k from 3);
        ELSE SELECT coalesce(entry_label,position::text) INTO other FROM public.manual_live_entries WHERE id=substring(k from 3)::uuid; END IF;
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
REVOKE ALL ON FUNCTION public.equidate_add_ordered_live_entry(uuid,uuid,uuid,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_add_ordered_live_entry(uuid,uuid,uuid,text,text,text,text) TO authenticated;

COMMIT;

