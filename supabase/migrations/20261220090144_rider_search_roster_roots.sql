BEGIN;
CREATE OR REPLACE FUNCTION public.equidate_roster_display_names(start_versions uuid[], result_versions uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 WITH visible AS MATERIALIZED (
  SELECT source,version_id,status FROM equidate_private.import_roster_heads h
  WHERE ((source='start' AND version_id=ANY(start_versions)) OR (source='result' AND version_id=ANY(result_versions)))
    AND (status='published' OR public.equidate_is_admin())
    AND coalesce(cardinality(start_versions),0)+coalesce(cardinality(result_versions),0)<=500
 ), tracked AS (
  SELECT v.source,v.version_id FROM visible v WHERE EXISTS (
     SELECT 1 FROM equidate_private.roster_publication_identity i WHERE i.source=v.source AND i.version_id=v.version_id)
 ), identities AS (
  SELECT i.source,i.version_id,i.position,i.kind,i.imported_name,v.status,coalesce(l.profile,i.profile) profile
   FROM visible v JOIN equidate_private.roster_publication_identity i USING(source,version_id)
   LEFT JOIN public.equidate_start_roster_links l ON i.source='start' AND l.version_id=i.version_id AND l.position=i.position AND l.kind=i.kind
 ), resolved AS MATERIALIZED (
  SELECT i.*,p.number roster_id,p.name roster_name
  FROM identities i JOIN public.equidate_roster_profiles p ON p.number=equidate_private.import_roster_root(i.profile,i.kind)
  WHERE p.merged_into IS NULL
 ), rider_profiles AS (
  SELECT roster_id id,roster_name name,jsonb_agg(source||':'||version_id::text||':'||position::text ORDER BY source,version_id,position) sources
  FROM resolved WHERE kind='rider' AND status='published' GROUP BY roster_id,roster_name
 ), renamed AS (
  SELECT i.source,i.version_id,i.position,i.kind,i.roster_name name
   FROM resolved i WHERE i.roster_name<>i.imported_name
 )
 SELECT jsonb_build_object('tracked',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM tracked t),'[]'::jsonb),
   'names',coalesce((SELECT jsonb_agg(to_jsonb(n)) FROM renamed n),'[]'::jsonb),
   'rider_profiles',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM rider_profiles p),'[]'::jsonb))
$function$;
COMMIT;
