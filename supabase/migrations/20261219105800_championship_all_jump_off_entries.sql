BEGIN;

-- A 1D championship podium is a manual assignment from the live start list.
-- Old allow_fallback argument is retained for internal signature compatibility.
CREATE OR REPLACE FUNCTION equidate_private.championship_candidates(
  target_class uuid, snapshot_version uuid, snapshot_entries jsonb, stage text, allow_fallback boolean
) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
  WITH pairs AS (
    SELECT 'p:'||(e->>'position') AS key,
      'p:'||snapshot_version::text||':'||(e->>'position') AS qualifier_key,
      e->>'rider' AS rider,e->>'horse' AS horse,
      equidate_private.championship_category_label(e->>'category') AS label,
      CASE WHEN (e->>'position') ~ '^[1-9][0-9]{0,8}$' THEN (e->>'position')::integer END AS position,
      NULL::uuid AS manual_id
    FROM jsonb_array_elements(snapshot_entries) e
    UNION ALL
    SELECT 'm:'||m.id,'m:'||m.id,m.rider,m.horse,
      equidate_private.championship_category_label(m.category),NULL,m.id
    FROM public.manual_live_entries m WHERE m.class_id=target_class
  ), evidence AS (
    SELECT p.*,public.equidate_category_key(p.label) AS category_key,
      EXISTS(SELECT 1 FROM public.live_second_round_qualifiers q WHERE q.class_id=target_class AND q.entry_key=p.qualifier_key) AS confirmed,
      coalesce(btrim(p.rider),'')<>'' AND coalesce(btrim(p.horse),'')<>'' AS named
    FROM pairs p WHERE p.label IS NOT NULL AND (p.position IS NOT NULL OR p.manual_id IS NOT NULL)
  ), candidates AS (
    -- A time or zero faults is not required for a manually assigned 1D podium.
    -- DR keeps the second-round cut.
    SELECT ev.*,ev.named AND
      (stage <> 'DR' OR ev.confirmed) AS eligible
    FROM evidence ev
  ), groups AS (
    SELECT c.category_key,min(c.label) AS label,coalesce(
      jsonb_agg(c.key ORDER BY c.confirmed DESC,c.position NULLS LAST,c.key) FILTER (WHERE c.eligible),'[]'::jsonb
    ) AS entries
    FROM candidates c GROUP BY c.category_key
  )
  SELECT jsonb_build_object(
    'categories',coalesce((SELECT jsonb_agg(jsonb_build_object('key',g.category_key,'label',g.label,'entries',g.entries)
      ORDER BY g.label,g.category_key) FROM groups g),'[]'::jsonb),
    'candidates',coalesce((SELECT jsonb_object_agg(c.key,jsonb_build_object(
      'category',c.category_key,'rider',btrim(c.rider),'horse',btrim(c.horse),
      'confirmed',c.confirmed
    )) FROM candidates c WHERE c.eligible),'{}'::jsonb)
  )
$$;
REVOKE ALL ON FUNCTION equidate_private.championship_candidates(uuid,uuid,jsonb,text,boolean) FROM PUBLIC, anon, authenticated;

COMMIT;
