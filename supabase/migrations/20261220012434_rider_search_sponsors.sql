BEGIN;

CREATE FUNCTION equidate_sponsor_internal.rider_search_sponsors(requested jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
WITH slots AS MATERIALIZED (
  SELECT value refs,ordinality slot
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(requested)='array' THEN requested ELSE '[]'::jsonb END)
  WITH ORDINALITY LIMIT 40
), strings AS MATERIALIZED (
  SELECT s.slot, ref
  FROM slots s
  CROSS JOIN LATERAL (
    SELECT value ref FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(s.refs)='array' THEN s.refs ELSE '[]'::jsonb END
    ) LIMIT 8
  ) x
  WHERE ref ~ '^(start|result):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[1-9][0-9]{0,7}$'
), refs AS MATERIALIZED (
  SELECT DISTINCT s.slot, split_part(ref,':',1) source,split_part(ref,':',2)::uuid version_id,split_part(ref,':',3)::integer position
  FROM strings s
), visible AS MATERIALIZED (
  SELECT r.*
  FROM refs r
  JOIN equidate_private.import_roster_heads h USING (source,version_id)
  JOIN public.competition_classes c ON c.id=h.class_id
  JOIN public.events e ON e.id=c.event_id
  WHERE h.status='published' AND coalesce(e.discipline,'jumping')<>'training'
), resolved AS MATERIALIZED (
  SELECT v.*, equidate_private.import_roster_root(coalesce(l.profile,i.profile),'rider') root
  FROM visible v
  LEFT JOIN public.equidate_start_roster_links l ON v.source='start' AND (l.version_id,l.position,l.kind)=(v.version_id,v.position,'rider')
  LEFT JOIN equidate_private.roster_publication_identity i ON (i.source,i.version_id,i.position,i.kind)=(v.source,v.version_id,v.position,'rider')
), roots AS (
  SELECT slot,min(root) root
  FROM resolved
  WHERE root IS NOT NULL
  GROUP BY slot HAVING count(DISTINCT root)=1
), active_sponsors AS MATERIALIZED (
  SELECT DISTINCT equidate_private.import_roster_root(l.profile,'rider') root,s.id,s.name,s.image_url,s.sort_order
  FROM public.sponsors s
  JOIN equidate_sponsor_internal.roster_sponsors l ON l.sponsor_id=s.id
  JOIN public.equidate_roster_profiles p ON p.number=l.profile AND p.kind='rider'
  CROSS JOIN (SELECT (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date today) d
  WHERE s.active AND s.scope='global'
    AND (s.starts_at IS NULL OR s.starts_at<=d.today) AND (s.ends_at IS NULL OR s.ends_at>=d.today)
    AND EXISTS (SELECT 1 FROM roots)
), groups AS (
  SELECT roots.slot,jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'image_url',s.image_url)
    ORDER BY s.sort_order,lower(s.name),s.id) logos
  FROM roots JOIN active_sponsors s USING(root)
  GROUP BY roots.slot
)
SELECT coalesce(jsonb_object_agg(slot::text,logos),'{}'::jsonb) FROM groups
$$;

CREATE FUNCTION public.equidate_public_rider_search_sponsors(requested jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT equidate_sponsor_internal.rider_search_sponsors(requested)
$$;

REVOKE ALL ON FUNCTION equidate_sponsor_internal.rider_search_sponsors(jsonb),
  public.equidate_public_rider_search_sponsors(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION equidate_sponsor_internal.rider_search_sponsors(jsonb),
  public.equidate_public_rider_search_sponsors(jsonb) TO anon, authenticated;
COMMIT;
