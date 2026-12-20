BEGIN;
CREATE FUNCTION equidate_rider_private.result_marks(marks jsonb, cols jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  WITH slots(prefix, fallback, ordinal) AS (
    VALUES ('','',0),('round1_','Recorrido 1',1),('round2_','Recorrido 2',2),('phase1_','Fase 1',3),('phase2_','Fase 2',4)
  ), raw AS (
    SELECT ordinal, coalesce((
      SELECT CASE WHEN c->>'group' IN ('Recorrido','Recorrido inicial','Recorrido 1','Recorrido 2','1º recorrido','2º recorrido','Desempate','Fase 1','Fase 2')
                  THEN c->>'group' END
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(cols)='array' THEN cols ELSE '[]'::jsonb END) AS c
      WHERE c->>'key' IN (prefix||'faults',prefix||'time') AND nullif(c->>'group','') IS NOT NULL LIMIT 1
    ),fallback) AS label,
    marks->>(prefix||'faults') AS f, marks->>(prefix||'time') AS t
    FROM slots
  ), clean AS (
    SELECT ordinal,label,
      CASE WHEN f ~ '^[0-9]{1,7}([.,][0-9]{1,5})?$' THEN f END AS faults,
      CASE WHEN t ~ '^[0-9]{1,7}([.,][0-9]{1,5})?$' THEN t END AS time
    FROM raw
  )
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'marks', coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('label',label,'faults',faults,'time',time)) ORDER BY ordinal)
                      FROM clean WHERE faults IS NOT NULL OR time IS NOT NULL),'[]'::jsonb),
    'total_faults', CASE WHEN marks->>'total_faults' ~ '^[0-9]{1,7}([.,][0-9]{1,5})?$' THEN marks->>'total_faults' END
  ));
$$;
REVOKE ALL ON FUNCTION equidate_rider_private.result_marks(jsonb,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION equidate_rider_private.profile_data(profile_slug text, session_token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE rider_root bigint; payload jsonb;
BEGIN
  rider_root := equidate_rider_private.authorized_profile(profile_slug,session_token);
  IF rider_root IS NULL THEN RETURN NULL; END IF;

  WITH RECURSIVE family AS (
    SELECT p.number FROM public.equidate_roster_profiles p
    WHERE p.number=rider_root AND p.kind='rider' AND p.merged_into IS NULL
    UNION
    SELECT p.number FROM family f JOIN public.equidate_roster_profiles p ON p.merged_into=f.number AND p.kind='rider'
  ), links AS (
    SELECT i.source,i.version_id,i.position
    FROM family f JOIN equidate_private.roster_publication_identity i ON i.profile=f.number AND i.kind='rider'
    WHERE i.source='result' OR (i.source='start' AND NOT EXISTS (
      SELECT 1 FROM public.equidate_start_roster_links o WHERE o.version_id=i.version_id AND o.position=i.position AND o.kind='rider'
    ))
    UNION
    SELECT 'start',o.version_id,o.position FROM family f JOIN public.equidate_start_roster_links o ON o.profile=f.number AND o.kind='rider'
  ), sources AS MATERIALIZED (
    SELECT l.source,l.position,c.id,c.sort_order,c.number,c.event_date,c.name class_name,
           c.start_time,c.is_approximate,c.is_continuous,a.name arena,e.name event,e.slug,e.id event_id,
           CASE l.source WHEN 'start' THEN sv.entries ELSE rv.entries END entries, rv.columns
    FROM links l JOIN equidate_private.import_roster_heads h ON (h.source,h.version_id)=(l.source,l.version_id)
    JOIN public.competition_classes c ON c.id=h.class_id
    JOIN public.events e ON e.id=c.event_id
    LEFT JOIN public.competition_arenas a ON a.id=c.arena_id AND a.event_id=e.id
    LEFT JOIN public.start_list_versions sv ON l.source='start' AND sv.id=l.version_id
    LEFT JOIN public.result_list_versions rv ON l.source='result' AND rv.id=l.version_id
    WHERE e.status='published' AND coalesce(e.discipline,'jumping') <> 'training'
      AND (l.source='result' OR (
        c.event_date >= (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
        AND NOT EXISTS (SELECT 1 FROM public.result_lists result WHERE result.class_id=c.id AND result.version_id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.class_id=c.id AND d.type='RESULT')
        AND NOT EXISTS (SELECT 1 FROM public.live_start_snapshots live WHERE live.class_id=c.id AND live.finished_at IS NOT NULL)
      ))
  ), resolved AS (
    SELECT s.*,x.row,
      CASE WHEN s.slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN '/'||s.slug ELSE '/'||s.event_id::text END event_path
    FROM sources s
    CROSS JOIN LATERAL (
      SELECT e.row FROM jsonb_array_elements(s.entries) e(row)
      WHERE e.row->>'position'=s.position::text LIMIT 1
    ) x
  ), copies AS (
    SELECT s.class_id,s.position,s.result
    FROM equidate_rider_private.official_result_copies s
    JOIN equidate_rider_private.profiles p ON p.id=s.profile_id
    WHERE p.slug=profile_slug AND NOT EXISTS (
      SELECT 1 FROM resolved r WHERE r.source='result' AND r.id=s.class_id
        AND equidate_private.import_roster_key(r.row->>'horse')=equidate_private.import_roster_key(s.result->>'horse')
    )
  ), upcoming AS (
    SELECT event_date,id,sort_order,position,jsonb_strip_nulls(jsonb_build_object(
      'date',to_char(event_date,'YYYY-MM-DD'),'event',event,'arena',coalesce(arena,''),'class_name',class_name,'class_number',number::text,
      'horse',row->>'horse','entry_number',coalesce(nullif(row->>'entry_label',''),position::text),
      'scheduled_time',CASE WHEN row->>'scheduledTime' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN row->>'scheduledTime'
                            WHEN start_time IS NOT NULL AND NOT coalesce(is_continuous,false) THEN left(start_time::text,5) END,
      'schedule_status',CASE WHEN row->>'scheduledTime' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN NULL WHEN start_time IS NOT NULL AND NOT coalesce(is_continuous,false)
                            THEN CASE WHEN is_approximate THEN 'estimated' ELSE 'official' END END,
      'path',event_path||'/start-list/'||id
    )) obj FROM resolved WHERE source='start' AND NOT EXISTS (SELECT 1 FROM copies WHERE class_id=resolved.id)
    ORDER BY event_date,sort_order,id,position LIMIT 200
  ), results AS (
    SELECT event_date,id,sort_order,position,jsonb_build_object(
      'date',to_char(event_date,'YYYY-MM-DD'),'event',event,'arena',coalesce(arena,''),'class_name',class_name,'class_number',number::text,
      'horse',row->>'horse','rank',coalesce(nullif(row->>'rank',''),'—'),'path',event_path||'/results/'||id
    ) || equidate_rider_private.result_marks(row->'values',columns) obj FROM resolved WHERE source='result'
    UNION ALL
    SELECT (result->>'date')::date,class_id,0,position,result FROM copies
    ORDER BY event_date DESC,sort_order DESC,id,position LIMIT 500
  )
  SELECT jsonb_build_object('name',p.name,
    'upcoming',coalesce((SELECT jsonb_agg(obj ORDER BY event_date,sort_order,id,position) FROM upcoming),'[]'::jsonb),
    'results',coalesce((SELECT jsonb_agg(obj ORDER BY event_date DESC,sort_order DESC,id,position) FROM results),'[]'::jsonb))
    INTO payload FROM public.equidate_roster_profiles p WHERE p.number=rider_root AND p.kind='rider' AND p.merged_into IS NULL;

  RETURN payload;
END $$;


COMMIT;
