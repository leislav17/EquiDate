CREATE OR REPLACE FUNCTION equidate_rider_private.profile_horse_name(src text, ver uuid, pos integer, original_name text)
RETURNS text LANGUAGE sql STABLE SET search_path TO ''
AS $horse$
  WITH linked AS (
    SELECT coalesce(
      CASE WHEN src='start' THEN (SELECT o.profile FROM public.equidate_start_roster_links o WHERE o.version_id=ver AND o.position=pos AND o.kind='horse') END,
      (SELECT i.profile FROM equidate_private.roster_publication_identity i WHERE i.source=src AND i.version_id=ver AND i.position=pos AND i.kind='horse')
    ) AS id
  ), root AS (
    SELECT equidate_private.import_roster_root(id,'horse') AS id FROM linked WHERE id IS NOT NULL
    UNION ALL
    SELECT CASE WHEN count(DISTINCT roots.id)=1 THEN min(roots.id) END
    FROM (
      SELECT equidate_private.import_roster_root(p.number,'horse') AS id
      FROM public.equidate_roster_profiles p
      WHERE NOT EXISTS (SELECT 1 FROM linked WHERE linked.id IS NOT NULL)
        AND nullif(equidate_private.import_roster_key(original_name),'') IS NOT NULL
        AND p.kind='horse' AND equidate_private.import_roster_key(p.name)=equidate_private.import_roster_key(original_name)
    ) roots
  )
  SELECT coalesce(
    (SELECT p.name FROM root JOIN public.equidate_roster_profiles p ON p.number=root.id AND p.kind='horse'
     WHERE nullif(btrim(p.name),'') IS NOT NULL LIMIT 1),
    original_name
  );
$horse$;
REVOKE ALL ON FUNCTION equidate_rider_private.profile_horse_name(text,uuid,integer,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION equidate_rider_private.profile_data(profile_slug text, session_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    SELECT l.source,l.version_id,l.position,c.id,c.sort_order,c.number,c.event_date,c.name class_name,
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
    SELECT s.class_id,s.position,
      coalesce(jsonb_set(s.result,'{horse}',to_jsonb(equidate_rider_private.profile_horse_name('result',s.version_id,s.position,s.result->>'horse'))),s.result) AS result
    FROM equidate_rider_private.official_result_copies s
    JOIN equidate_rider_private.profiles p ON p.id=s.profile_id
    WHERE p.slug=profile_slug AND NOT EXISTS (
      SELECT 1 FROM resolved r WHERE r.source='result' AND r.id=s.class_id
        AND equidate_private.import_roster_key(r.row->>'horse')=equidate_private.import_roster_key(s.result->>'horse')
    )
  ), upcoming AS (
    SELECT event_date,id,sort_order,position,jsonb_strip_nulls(jsonb_build_object(
      'date',to_char(event_date,'YYYY-MM-DD'),'event',event,'arena',coalesce(arena,''),'class_name',class_name,'class_number',number::text,
      'horse',equidate_rider_private.profile_horse_name(source,version_id,position,row->>'horse'),'entry_number',coalesce(nullif(row->>'entry_label',''),position::text),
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
      'horse',equidate_rider_private.profile_horse_name(source,version_id,position,row->>'horse'),'rank',coalesce(nullif(row->>'rank',''),'—'),'path',event_path||'/results/'||id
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
END $function$;
