BEGIN;

CREATE FUNCTION equidate_live_internal.bulk_live_label(value text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE clean text; n numeric;
BEGIN
  clean := upper(regexp_replace(coalesce(value,''),'^[[:space:]]+|[[:space:]]+$','','g'));
  IF clean ~ '^[A-Z]$' THEN RETURN clean; END IF;
  IF clean !~ '^[0-9]{1,16}([[:space:]]*BIS)?$' THEN RETURN NULL; END IF;
  n := regexp_replace(clean,'[[:space:]]*BIS$','')::numeric;
  IF n NOT BETWEEN 1 AND 9007199254740991 THEN RETURN NULL; END IF;
  RETURN n::text || CASE WHEN right(clean,3)='BIS' THEN ' bis' ELSE '' END;
END $$;
REVOKE ALL ON FUNCTION equidate_live_internal.bulk_live_label(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.equidate_import_live_entries(
  target_event uuid, target_class uuid, start_version uuid, import_rows jsonb
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); snapshot jsonb; finished timestamptz; item jsonb;
  label text; club_name text; new_id uuid; conflict_labels text; i integer:=0;
BEGIN
  IF jsonb_typeof(import_rows) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'El lote debe ser una lista de binomios' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(import_rows) NOT BETWEEN 1 AND 300 THEN
    RAISE EXCEPTION 'Importá entre 1 y 300 binomios' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.competition_classes c JOIN public.events e ON e.id=c.event_id
    WHERE c.id=target_class AND e.id=target_event AND coalesce(e.discipline,'jumping')='jumping'
      AND equidate_live_internal.can_manage_event(actor,e.id,e.end_date) FOR SHARE OF e,c;
  IF NOT FOUND THEN RAISE EXCEPTION 'Concurso no autorizado' USING ERRCODE='42501'; END IF;
  SELECT s.entries,s.finished_at INTO snapshot,finished FROM public.live_start_snapshots s
    WHERE s.class_id=target_class AND s.version_id IS NOT DISTINCT FROM start_version FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El listado cambió o no empezó el vivo' USING ERRCODE='40001'; END IF;
  IF finished IS NOT NULL THEN RAISE EXCEPTION 'Reabrí el vivo antes de importar binomios' USING ERRCODE='22023'; END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(import_rows) LOOP
    i:=i+1;
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
      OR jsonb_typeof(item->'entry_label') IS DISTINCT FROM 'string'
      OR equidate_live_internal.bulk_live_label(item->>'entry_label') IS NULL
      OR jsonb_typeof(item->'rider') IS DISTINCT FROM 'string' OR length(btrim(item->>'rider')) NOT BETWEEN 1 AND 160
      OR jsonb_typeof(item->'horse') IS DISTINCT FROM 'string' OR length(btrim(item->>'horse')) NOT BETWEEN 1 AND 160
      OR jsonb_typeof(item->'category') IS DISTINCT FROM 'string' OR length(btrim(item->>'category')) NOT BETWEEN 1 AND 160
      OR coalesce(jsonb_typeof(item->'club'),'null') NOT IN ('string','null')
      OR length(btrim(item->>'club'))>300
    THEN RAISE EXCEPTION 'Orden, jinete, caballo, categoría o club inválidos en la fila %',i USING ERRCODE='22023'; END IF;
  END LOOP;

  WITH incoming AS (
    SELECT equidate_live_internal.bulk_live_label(row->>'entry_label') AS value
      FROM jsonb_array_elements(import_rows) AS row
  ), present AS (
    SELECT 'p:'||(row->>'position') AS key FROM jsonb_array_elements(coalesce(snapshot,'[]'::jsonb)) AS row
    UNION ALL SELECT 'm:'||m.id::text FROM public.manual_live_entries m WHERE m.class_id=target_class
  ), collisions AS (
    SELECT value FROM incoming GROUP BY value HAVING count(*)>1
    UNION
    SELECT incoming.value FROM incoming JOIN present
      ON incoming.value=equidate_live_internal.bulk_live_label(
        equidate_live_internal.visible_live_entry_label(snapshot,target_class,present.key))
  )
  SELECT string_agg(value,', ' ORDER BY value COLLATE "C") INTO conflict_labels FROM collisions;
  IF conflict_labels IS NOT NULL THEN
    RAISE EXCEPTION 'Hay números de ingreso repetidos: %',conflict_labels
      USING ERRCODE='23505', DETAIL=conflict_labels;
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(import_rows) LOOP
    label:=equidate_live_internal.bulk_live_label(item->>'entry_label');
    club_name:=nullif(btrim(item->>'club'),'');
    new_id:=public.equidate_add_ordered_live_entry(target_event,target_class,start_version,
      item->>'rider',item->>'horse',item->>'category',label);
    IF club_name IS NOT NULL THEN
      UPDATE public.manual_live_entries SET club=club_name WHERE id=new_id AND class_id=target_class;
    END IF;
  END LOOP;
  RETURN i;
END $$;
REVOKE ALL ON FUNCTION public.equidate_import_live_entries(uuid,uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_import_live_entries(uuid,uuid,uuid,jsonb) TO authenticated;

COMMIT;
