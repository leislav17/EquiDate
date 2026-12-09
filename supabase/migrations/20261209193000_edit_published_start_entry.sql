BEGIN;

-- A correction appends a published version but keeps the live version/position
-- stable. The snapshot is the operator's copy, not the published order.
CREATE FUNCTION public.equidate_edit_published_start_entry(
  target_class uuid, expected_revision uuid, target_position integer,
  rider_name text, horse_name text, club_name text, category_name text,
  confirm_scored boolean DEFAULT false
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  head public.start_lists;
  published public.start_list_versions;
  live public.live_start_snapshots;
  old_entry jsonb;
  live_entry jsonb;
  edited jsonb;
  patch jsonb := '{}'::jsonb;
  live_patch jsonb := '{}'::jsonb;
  field text;
  new_version uuid := gen_random_uuid();
BEGIN
  IF public.equidate_is_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501';
  END IF;
  IF target_position IS NULL OR target_position < 1
    OR coalesce(length(btrim(rider_name)),0) NOT BETWEEN 1 AND 300
    OR length(coalesce(btrim(horse_name),'')) > 300
    OR length(coalesce(btrim(club_name),'')) > 300
    OR length(coalesce(btrim(category_name),'')) > 100 THEN
    RAISE EXCEPTION 'Revisá los datos del binomio.' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.competition_classes WHERE id=target_class FOR UPDATE;
  SELECT * INTO head FROM public.start_lists WHERE class_id=target_class FOR UPDATE;
  IF NOT FOUND OR head.version_id IS NULL OR head.revision IS DISTINCT FROM expected_revision THEN
    RAISE EXCEPTION 'El orden cambió. Volvé a abrirlo antes de guardar.' USING ERRCODE='40001';
  END IF;
  SELECT * INTO STRICT published FROM public.start_list_versions WHERE id=head.version_id AND class_id=target_class;
  SELECT item INTO old_entry FROM jsonb_array_elements(published.entries) item WHERE (item->>'position')::integer=target_position;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el binomio en el orden.' USING ERRCODE='22023'; END IF;
  edited := jsonb_build_object('rider',btrim(rider_name),'horse',coalesce(btrim(horse_name),''),
    'club',nullif(btrim(club_name),''),'category',coalesce(btrim(category_name),''));
  FOR field IN SELECT jsonb_object_keys(edited) LOOP
    IF coalesce(old_entry->>field,'') IS DISTINCT FROM coalesce(edited->>field,'') THEN
      patch := patch || jsonb_build_object(field,edited->field);
    END IF;
  END LOOP;
  IF patch='{}'::jsonb THEN RETURN; END IF;

  SELECT * INTO live FROM public.live_start_snapshots WHERE class_id=target_class FOR UPDATE;
  IF FOUND THEN
    SELECT item INTO live_entry FROM jsonb_array_elements(live.entries) item WHERE (item->>'position')::integer=target_position;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El binomio no coincide con la lista del vivo. No se guardaron cambios.' USING ERRCODE='P4202';
    END IF;
    -- Never silently overwrite a distinct edit already made from the live panel
    -- or transfer a mark to a different pair at the same position.
    IF EXISTS (SELECT 1 FROM unnest(ARRAY['rider','horse']) k(field_name)
      WHERE coalesce(live_entry->>k.field_name,'') IS DISTINCT FROM coalesce(old_entry->>k.field_name,'')
        AND coalesce(live_entry->>k.field_name,'') IS DISTINCT FROM coalesce(edited->>k.field_name,'')) THEN
      RAISE EXCEPTION 'El binomio no coincide con la lista del vivo. No se guardaron cambios.' USING ERRCODE='P4202';
    END IF;
    FOR field IN SELECT jsonb_object_keys(patch) LOOP
      IF coalesce(live_entry->>field,'') IS DISTINCT FROM coalesce(old_entry->>field,'')
          AND coalesce(live_entry->>field,'') IS DISTINCT FROM coalesce(edited->>field,'') THEN
        RAISE EXCEPTION 'Ese dato tiene una edición distinta en el vivo. No se guardaron cambios.' USING ERRCODE='P4202';
      END IF;
      IF coalesce(live_entry->>field,'') IS DISTINCT FROM coalesce(edited->>field,'') THEN
        live_patch := live_patch || jsonb_build_object(field,patch->field);
      END IF;
    END LOOP;
    IF live_patch ?| ARRAY['rider','horse','category'] AND confirm_scored IS DISTINCT FROM true AND
      (EXISTS (SELECT 1 FROM public.provisional_live_results r WHERE r.class_id=target_class
        AND r.start_version_id=live.version_id AND r.position=target_position)
       OR EXISTS (SELECT 1 FROM public.live_result_outcomes o WHERE o.class_id=target_class AND o.entry_key='p:'||target_position::text)) THEN
      RAISE EXCEPTION 'El binomio ya tiene resultado en vivo.' USING ERRCODE='P4201';
    END IF;
  END IF;

  INSERT INTO public.start_list_versions(id,class_id,entries,source_name)
  SELECT new_version,target_class,
    jsonb_agg(CASE WHEN (item->>'position')::integer=target_position THEN item || patch ELSE item END ORDER BY n),
    published.source_name
  FROM jsonb_array_elements(published.entries) WITH ORDINALITY rows(item,n);

  -- Associations belong to source rows, not names. Inherit only the rows whose
  -- rider was not changed; preserve the old version and all official result rows.
  INSERT INTO public.rider_associations(source,identity,reason,canonical_name,name_variants)
  SELECT 'start:'||new_version::text||':'||(item->>'position'), a.identity,a.reason,a.canonical_name,a.name_variants
  FROM jsonb_array_elements(published.entries) item
  JOIN public.rider_associations a ON a.source='start:'||published.id::text||':'||(item->>'position')
  WHERE NOT ((item->>'position')::integer=target_position AND patch ? 'rider');

  UPDATE public.start_lists SET version_id=new_version,revision=gen_random_uuid(),updated_at=now() WHERE class_id=target_class;
  IF live_patch <> '{}'::jsonb THEN
    UPDATE public.live_start_snapshots s SET entries=(
      SELECT jsonb_agg(CASE WHEN (item->>'position')::integer=target_position THEN item || live_patch ELSE item END ORDER BY n)
      FROM jsonb_array_elements(s.entries) WITH ORDINALITY rows(item,n)
    ) WHERE s.class_id=target_class;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.equidate_edit_published_start_entry(uuid,uuid,integer,text,text,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_edit_published_start_entry(uuid,uuid,integer,text,text,text,text,boolean) TO authenticated;

COMMIT;
