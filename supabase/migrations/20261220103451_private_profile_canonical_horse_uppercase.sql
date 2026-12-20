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
    (SELECT upper(p.name) FROM root JOIN public.equidate_roster_profiles p ON p.number=root.id AND p.kind='horse'
     WHERE nullif(btrim(p.name),'') IS NOT NULL LIMIT 1),
    original_name
  );
$horse$;
REVOKE ALL ON FUNCTION equidate_rider_private.profile_horse_name(text,uuid,integer,text) FROM PUBLIC, anon, authenticated;
