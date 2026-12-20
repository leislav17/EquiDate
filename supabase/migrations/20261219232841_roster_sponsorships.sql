BEGIN;

-- Private assignment edges. The browser can only invoke the scoped facade functions.
CREATE SCHEMA equidate_sponsor_internal;
REVOKE ALL ON SCHEMA equidate_sponsor_internal FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA equidate_sponsor_internal TO anon, authenticated;

CREATE TABLE equidate_sponsor_internal.roster_sponsors (
  profile bigint NOT NULL REFERENCES public.equidate_roster_profiles(number) ON DELETE CASCADE,
  sponsor_id uuid NOT NULL REFERENCES public.sponsors(id) ON DELETE CASCADE,
  PRIMARY KEY (profile,sponsor_id)
);
CREATE INDEX roster_sponsors_sponsor_id_idx ON equidate_sponsor_internal.roster_sponsors (sponsor_id);
ALTER TABLE equidate_sponsor_internal.roster_sponsors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON equidate_sponsor_internal.roster_sponsors FROM PUBLIC, anon, authenticated;

CREATE FUNCTION equidate_sponsor_internal.roster_selection(target_profile bigint, selection uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE profiles bigint[]; saved uuid[]; today date := (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.equidate_is_admin(),false) THEN
    RAISE EXCEPTION 'Solo administradores pueden configurar sponsors del padrón' USING ERRCODE='42501';
  END IF;
  IF selection IS NULL THEN
    PERFORM 1 FROM public.equidate_roster_profiles p WHERE p.number=target_profile AND p.merged_into IS NULL;
  ELSE
    -- Serialize replacement operations and reject changes to a merged/stale ficha.
    PERFORM 1 FROM public.equidate_roster_profiles p WHERE p.number=target_profile AND p.merged_into IS NULL FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'La ficha no está activa. Volvé a abrir el padrón.' USING ERRCODE='22023'; END IF;

  -- Links on an absorbed profile follow the canonical ficha without changing merge/undo data.
  WITH RECURSIVE family(n) AS (
    SELECT target_profile
    UNION
    SELECT p.number FROM public.equidate_roster_profiles p JOIN family f ON p.merged_into=f.n
  )
  SELECT array_agg(n) INTO profiles FROM family;
  IF selection IS NOT NULL THEN
    IF cardinality(selection)>100 OR EXISTS (
      SELECT 1 FROM unnest(selection) a(id)
      WHERE a.id IS NULL OR NOT EXISTS (SELECT 1 FROM public.sponsors s WHERE s.id=a.id)
    ) THEN RAISE EXCEPTION 'La selección incluye sponsors no válidos' USING ERRCODE='22023'; END IF;
    -- Keep inherited edges that remain selected. Undoing a merge retains those assignments.
    DELETE FROM equidate_sponsor_internal.roster_sponsors l
      WHERE l.profile=ANY(profiles) AND NOT l.sponsor_id=ANY(selection);
    INSERT INTO equidate_sponsor_internal.roster_sponsors(profile,sponsor_id)
      SELECT DISTINCT target_profile,a.id FROM unnest(selection) a(id)
      WHERE NOT EXISTS (SELECT 1 FROM equidate_sponsor_internal.roster_sponsors l
                        WHERE l.profile=ANY(profiles) AND l.sponsor_id=a.id)
      ON CONFLICT DO NOTHING;
  END IF;
  SELECT coalesce(array_agg(DISTINCT sponsor_id ORDER BY sponsor_id),'{}'::uuid[])
    INTO saved FROM equidate_sponsor_internal.roster_sponsors WHERE profile=ANY(profiles);
  RETURN jsonb_build_object('selected_ids',saved,'choices',coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,
      'active',s.active AND (s.starts_at IS NULL OR s.starts_at<=today) AND (s.ends_at IS NULL OR s.ends_at>=today))
      ORDER BY lower(s.name),s.id) FROM public.sponsors s
  ),'[]'::jsonb));
END $$;

CREATE FUNCTION equidate_sponsor_internal.binomial_sponsors(target_class uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
WITH visible AS MATERIALIZED (
  -- Enforce public visibility even for signed-in admins. Never project draft data.
  SELECT c.id class_id,e.id event_id,e.hide_global_sponsors,
    (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date AS today
  FROM public.competition_classes c JOIN public.events e ON e.id=c.event_id
  WHERE c.id=target_class AND e.status='published'
), heads AS MATERIALIZED (
  SELECT v.class_id,s.version_id start_version,r.version_id result_version,
    snap.version_id live_version,snap.entries live_entries
  FROM visible v
  LEFT JOIN public.start_lists s ON s.class_id=v.class_id
  LEFT JOIN public.result_lists r ON r.class_id=v.class_id
  LEFT JOIN public.live_result_starts live ON live.class_id=v.class_id AND live.public_visible
    AND r.class_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.class_id=v.class_id AND d.type='RESULT')
  LEFT JOIN public.live_start_snapshots snap ON snap.class_id=live.class_id
), active_links AS MATERIALIZED (
  SELECT DISTINCT equidate_private.import_roster_root(l.profile,p.kind) profile,
    s.id,s.name,s.image_url,s.sort_order
  FROM visible v
  JOIN public.sponsors s ON s.active AND ((s.scope='global' AND NOT v.hide_global_sponsors)
      OR (s.scope='event' AND s.event_id=v.event_id))
    AND (s.starts_at IS NULL OR s.starts_at<=v.today) AND (s.ends_at IS NULL OR s.ends_at>=v.today)
  JOIN equidate_sponsor_internal.roster_sponsors l ON l.sponsor_id=s.id
  JOIN public.equidate_roster_profiles p ON p.number=l.profile
), current_refs AS (
  SELECT 'start'::text surface,'start'::text source,h.start_version version_id FROM heads h
  UNION ALL
  SELECT 'results','result',h.result_version FROM heads h
), current_ids AS (
  SELECT r.surface,i.position::text entry_key,i.kind,i.profile
  FROM current_refs r JOIN equidate_private.roster_publication_identity i USING (source,version_id)
  WHERE EXISTS (SELECT 1 FROM active_links)
    AND i.profile IS NOT NULL
    AND NOT (r.source='start' AND EXISTS (
      SELECT 1 FROM public.equidate_start_roster_links x
        WHERE x.version_id=i.version_id AND x.position=i.position AND x.kind=i.kind))
  UNION ALL
  SELECT 'start',l.position::text,l.kind,l.profile
  FROM heads h JOIN public.equidate_start_roster_links l ON l.version_id=h.start_version
  WHERE EXISTS (SELECT 1 FROM active_links)
), snap_rows AS MATERIALIZED (
  SELECT h.live_version,h.class_id,'p:'||(row->>'position') entry_key,(row->>'position')::int pos,row
  FROM heads h CROSS JOIN LATERAL jsonb_array_elements(h.live_entries) AS rows(row)
  WHERE EXISTS (SELECT 1 FROM active_links)
), original_entries AS MATERIALIZED (
  SELECT version.id, (row->>'position')::int pos,row
  FROM heads h JOIN public.start_list_versions version ON version.id=h.live_version
  CROSS JOIN LATERAL jsonb_array_elements(version.entries) AS rows(row)
  WHERE EXISTS (SELECT 1 FROM active_links)
), live_ids_hint AS MATERIALIZED (
  SELECT sr.entry_key,k.kind, equidate_private.import_roster_key(sr.row->>k.kind) name_key,
    coalesce(ex.profile, CASE WHEN equidate_private.import_roster_key(original.row->>k.kind)
        =equidate_private.import_roster_key(sr.row->>k.kind)
      THEN coalesce(override.profile,i.profile) END) profile,
    rejected.name_key IS NOT NULL dismissed
  FROM snap_rows sr CROSS JOIN (VALUES ('rider'),('horse')) k(kind)
  LEFT JOIN equidate_live_internal.live_roster_links ex ON ex.class_id=sr.class_id AND ex.entry_key=sr.entry_key
    AND ex.kind=k.kind AND ex.name_key=equidate_private.import_roster_key(sr.row->>k.kind)
  LEFT JOIN equidate_live_internal.live_roster_dismissals rejected ON rejected.class_id=sr.class_id
    AND rejected.entry_key=sr.entry_key AND rejected.kind=k.kind
    AND rejected.name_key=equidate_private.import_roster_key(sr.row->>k.kind)
  LEFT JOIN original_entries original ON original.id=sr.live_version AND original.pos=sr.pos
  LEFT JOIN equidate_private.roster_publication_identity i ON i.source='start' AND i.version_id=sr.live_version
    AND i.position=sr.pos AND i.kind=k.kind
  LEFT JOIN public.equidate_start_roster_links override ON override.version_id=sr.live_version
    AND override.position=sr.pos AND override.kind=k.kind
  UNION ALL
  SELECT 'm:'||m.id,k.kind,equidate_private.import_roster_key(to_jsonb(m)->>k.kind),ex.profile,
    rejected.name_key IS NOT NULL
  FROM heads h JOIN public.manual_live_entries m ON m.class_id=h.class_id AND h.live_entries IS NOT NULL
  CROSS JOIN (VALUES ('rider'),('horse')) k(kind)
  LEFT JOIN equidate_live_internal.live_roster_links ex ON ex.class_id=m.class_id AND ex.entry_key='m:'||m.id
    AND ex.kind=k.kind AND ex.name_key=equidate_private.import_roster_key(to_jsonb(m)->>k.kind)
  LEFT JOIN equidate_live_internal.live_roster_dismissals rejected ON rejected.class_id=m.class_id
    AND rejected.entry_key='m:'||m.id AND rejected.kind=k.kind
    AND rejected.name_key=equidate_private.import_roster_key(to_jsonb(m)->>k.kind)
  WHERE EXISTS (SELECT 1 FROM active_links)
), live_names AS MATERIALIZED (
  -- A manually entered name may not have an explicit link. Apply the same unique exact/
  -- approved-alias rule as publication, never name similarity or an ambiguous identity.
  SELECT DISTINCT kind,name_key FROM live_ids_hint WHERE profile IS NULL AND name_key IS NOT NULL AND NOT dismissed
), live_exact AS MATERIALIZED (
  SELECT n.kind,n.name_key,CASE WHEN cardinality(ids)=1 THEN ids[1] END profile
  FROM live_names n CROSS JOIN LATERAL
    (SELECT equidate_private.import_roster_candidates(n.kind,n.name_key) ids) matched
), all_ids AS (
  SELECT * FROM current_ids
  UNION ALL
  SELECT 'live',l.entry_key,l.kind,coalesce(l.profile,exact.profile)
  FROM live_ids_hint l LEFT JOIN live_exact exact ON l.profile IS NULL AND NOT l.dismissed AND exact.kind=l.kind AND exact.name_key=l.name_key
), eligible AS (
  SELECT DISTINCT x.surface,x.entry_key,a.id,a.name,a.image_url,a.sort_order
  FROM all_ids x JOIN active_links a ON a.profile=equidate_private.import_roster_root(x.profile,x.kind)
), grouped AS (
  SELECT surface,entry_key,jsonb_agg(jsonb_build_object('id',id,'name',name,'image_url',image_url)
    ORDER BY sort_order,lower(name),id) logos
  FROM eligible GROUP BY surface,entry_key
)
SELECT jsonb_build_object(
  'versions',jsonb_build_object(
    'start',(SELECT start_version FROM heads),'live',(SELECT live_version FROM heads),'results',(SELECT result_version FROM heads)),
  'start',coalesce((SELECT jsonb_object_agg(entry_key,logos) FROM grouped WHERE surface='start'),'{}'::jsonb),
  'live',coalesce((SELECT jsonb_object_agg(entry_key,logos) FROM grouped WHERE surface='live'),'{}'::jsonb),
  'results',coalesce((SELECT jsonb_object_agg(entry_key,logos) FROM grouped WHERE surface='results'),'{}'::jsonb)
)
$$;

CREATE FUNCTION public.equidate_roster_sponsors(target_profile bigint, selection uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT equidate_sponsor_internal.roster_selection(target_profile,selection)
$$;
CREATE FUNCTION public.equidate_public_binomial_sponsors(target_class uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT equidate_sponsor_internal.binomial_sponsors(target_class)
$$;

REVOKE ALL ON FUNCTION equidate_sponsor_internal.roster_selection(bigint,uuid[]),
  equidate_sponsor_internal.binomial_sponsors(uuid),public.equidate_roster_sponsors(bigint,uuid[]),
  public.equidate_public_binomial_sponsors(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION equidate_sponsor_internal.roster_selection(bigint,uuid[]),
  public.equidate_roster_sponsors(bigint,uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION equidate_sponsor_internal.binomial_sponsors(uuid),
  public.equidate_public_binomial_sponsors(uuid) TO anon, authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
