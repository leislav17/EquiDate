BEGIN;

CREATE TABLE equidate_private.championship_final_obs (
  class_id uuid PRIMARY KEY REFERENCES public.competition_classes(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  draft jsonb NOT NULL DEFAULT '{}'::jsonb,
  draft_started_at timestamptz,
  draft_start_version uuid,
  published_category text,
  published jsonb
);
ALTER TABLE equidate_private.championship_final_obs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON equidate_private.championship_final_obs FROM PUBLIC, anon, authenticated;


-- Follow the recognized competition aliases; a missing label never silently joins a known category.
CREATE FUNCTION equidate_private.championship_category_label(value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  WITH k AS (SELECT public.equidate_category_key(
    regexp_replace(coalesce(value,''),'^([123])[[:space:].°ºª]+','\1a')) AS token)
  SELECT CASE
    WHEN token IN ('1ra','1era','1a','primera') THEN 'PRIMERA'
    WHEN token IN ('2da','2nda','2a','segunda') THEN 'SEGUNDA'
    WHEN token IN ('3ra','3era','3a','ter','tercera') THEN 'TERCERA'
    WHEN token ~ '^(tercera|ter|3|3a|3ra|3era)(mayor|mayores|may|my)$' THEN 'TERCERA MAYOR'
    WHEN token ~ '^(tercera|ter|3|3a|3ra|3era)(menor|menores|men|mn|min)$' THEN 'TERCERA MENOR'
    WHEN token IN ('esc','escuela') THEN 'ESCUELA'
    WHEN token='ema' OR token ~ '^(escuela|esc|e)(mayor|mayores|may|my)$' THEN 'ESCUELA MAYOR'
    WHEN token='eme' OR token ~ '^(escuela|esc|e)(menor|menores|men|mn|min)$' THEN 'ESCUELA MENOR'
    WHEN token IN ('inic','ini','iniciado','iniciados') THEN 'INICIADOS'
    WHEN token='ima' OR token ~ '^(iniciados|iniciado|inic|ini)(mayor|mayores|may|my)$' THEN 'INICIADOS MAYOR'
    WHEN token='ime' OR token ~ '^(iniciados|iniciado|inic|ini)(menor|menores|men|mn|min)$' THEN 'INICIADOS MENOR'
    WHEN token IN ('ama','amat','amt','amateur') THEN 'AMATEUR'
    WHEN token IN ('pony','poni','ponis','ponies') THEN 'PONY'
    WHEN token IN ('cn','caballonuevo','caballosnuevo','caballosnuevos') THEN 'CABALLOS NUEVOS'
    WHEN token IN ('u25','sub25') THEN 'U25'
    WHEN token='prejunior' THEN 'PREJUNIOR'
    WHEN token='' THEN NULL
    ELSE upper(regexp_replace(btrim(value),'[[:space:]]+',' ','g'))
  END FROM k
$$;
REVOKE ALL ON FUNCTION equidate_private.championship_category_label(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION equidate_private.championship_candidates(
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
      coalesce(btrim(p.rider),'')<>'' AND coalesce(btrim(p.horse),'')<>'' AS named,
      CASE WHEN p.manual_id IS NULL THEN EXISTS(
        SELECT 1 FROM public.provisional_live_results r WHERE r.class_id=target_class
        AND r.start_version_id=snapshot_version AND r.position=p.position AND r.obstacle_faults IS NOT NULL AND r.time_seconds IS NOT NULL
      ) AND NOT EXISTS(
        SELECT 1 FROM public.live_tracking t WHERE t.class_id=target_class
        AND t.start_version_id=snapshot_version AND p.position=ANY(t.no_shows)
      ) ELSE EXISTS(
        SELECT 1 FROM public.manual_live_entries m WHERE m.class_id=target_class
        AND m.id=p.manual_id AND m.obstacle_faults IS NOT NULL AND m.time_seconds IS NOT NULL
      ) AND NOT EXISTS(
        SELECT 1 FROM public.manual_live_tracking t WHERE t.class_id=target_class AND p.manual_id=ANY(t.no_shows)
      ) END AND NOT EXISTS(
        SELECT 1 FROM public.live_result_outcomes o WHERE o.class_id=target_class AND o.entry_key=p.key AND o.part=1
      ) AS completed_initial
    FROM pairs p WHERE p.label IS NOT NULL AND (p.position IS NOT NULL OR p.manual_id IS NOT NULL)
  ), counts AS (
    SELECT ev.category_key,count(DISTINCT jsonb_build_array(
      regexp_replace(lower(btrim(ev.rider)),'[[:space:]]+',' ','g'),
      regexp_replace(lower(btrim(ev.horse)),'[[:space:]]+',' ','g')
    )) FILTER (WHERE ev.confirmed AND ev.named) AS qualified_count
    FROM evidence ev GROUP BY ev.category_key
  ), candidates AS (
    SELECT ev.*,ct.qualified_count,ev.named AND
      (stage NOT IN ('DR','1D') OR ev.confirmed OR (stage='1D' AND allow_fallback AND ct.qualified_count<3 AND ev.completed_initial)) AS eligible
    FROM evidence ev JOIN counts ct USING(category_key)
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
      'confirmed',c.confirmed,'qualified_count',c.qualified_count
    )) FROM candidates c WHERE c.eligible),'{}'::jsonb)
  )
$$;
REVOKE ALL ON FUNCTION equidate_private.championship_candidates(uuid,uuid,jsonb,text,boolean) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.equidate_championship_final(
  target_class uuid,
  action text DEFAULT 'read',
  set_enabled boolean DEFAULT NULL,
  selection jsonb DEFAULT NULL,
  category_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  cls public.competition_classes%ROWTYPE;
  saved equidate_private.championship_final_obs%ROWTYPE;
  session_started_at timestamptz;
  snapshot_version uuid;
  snapshot_entries jsonb;
  snapshot_finished_at timestamptz;
  stage text;
  candidate_data jsonb := '{"categories":[],"candidates":{}}'::jsonb;
  selected_category jsonb;
  selected_entry jsonb;
  placement_number integer;
  qualified_count integer;
  effective_draft jsonb;
  requested jsonb;
  picked jsonb := '{}'::jsonb;
  placement text;
  picked_key text;
  picked_rider text;
  picked_horse text;
  pair_identity jsonb;
  used_keys text[] := ARRAY[]::text[];
  used_pairs jsonb[] := ARRAY[]::jsonb[];
  old_published jsonb;
BEGIN
  IF action IS NULL OR action NOT IN ('read','configure','save','publish','hide') THEN
    RAISE EXCEPTION 'Acción de campeonato no válida' USING ERRCODE='22023';
  END IF;
  SELECT c.* INTO cls FROM public.competition_classes c WHERE c.id=target_class;
  IF auth.uid() IS NULL OR cls.id IS NULL OR NOT equidate_private.can_manage_obs_event(cls.event_id) THEN
    RAISE EXCEPTION 'No tenés acceso a esta prueba' USING ERRCODE='42501';
  END IF;

  IF action='configure' THEN
    IF NOT EXISTS (
      SELECT 1 FROM auth.users u WHERE u.id=auth.uid()
      AND (u.raw_app_meta_data->'equidate_admin'='true'::jsonb OR u.raw_app_meta_data->>'role'='superadmin')
    ) THEN
      RAISE EXCEPTION 'Solo administración puede configurar la final' USING ERRCODE='42501';
    END IF;
    IF set_enabled IS NULL THEN
      RAISE EXCEPTION 'Indicá si la prueba es final de campeonato' USING ERRCODE='22023';
    END IF;
    INSERT INTO equidate_private.championship_final_obs(class_id) VALUES(target_class) ON CONFLICT DO NOTHING;
  END IF;

  IF action='read' THEN
    SELECT r.* INTO saved FROM equidate_private.championship_final_obs r WHERE r.class_id=target_class;
  ELSE
    SELECT r.* INTO saved FROM equidate_private.championship_final_obs r WHERE r.class_id=target_class FOR UPDATE;
  END IF;
  old_published := saved.published;

  IF action IN ('save','publish') THEN
    -- Do not resolve a draft against a snapshot that can be edited or reset mid-publish.
    SELECT s.started_at,h.version_id,h.entries,h.finished_at INTO session_started_at,snapshot_version,snapshot_entries,snapshot_finished_at
    FROM public.live_result_starts s JOIN public.live_start_snapshots h ON h.class_id=s.class_id
    WHERE s.class_id=target_class FOR SHARE OF s,h;
  ELSE
    SELECT s.started_at,h.version_id,h.entries,h.finished_at INTO session_started_at,snapshot_version,snapshot_entries,snapshot_finished_at
    FROM public.live_result_starts s JOIN public.live_start_snapshots h ON h.class_id=s.class_id
    WHERE s.class_id=target_class;
  END IF;

  IF saved.draft_started_at IS DISTINCT FROM session_started_at OR saved.draft_start_version IS DISTINCT FROM snapshot_version THEN
    saved.draft := '{}'::jsonb;
  END IF;

  stage := CASE WHEN cls.catalog IS NOT NULL THEN coalesce(cls.catalog->'definition'->>'behavior','TD')
    WHEN cls.live_format='double_round' OR (coalesce(cls.name,'') || ' ' || coalesce(cls.description,'')) ~*
      '(^|[^[:alnum:]_])(dr|doble[[:space:]]+recorrido)($|[^[:alnum:]_])' THEN 'DR'
    WHEN (coalesce(cls.name,'') || ' ' || coalesce(cls.description,'')) ~*
      '(^|[^[:alnum:]_])(1[[:space:]]*(d|desempate)|un[[:space:]]+desempate)($|[^[:alnum:]_])' THEN '1D'
    ELSE 'TD' END;
  IF session_started_at IS NOT NULL THEN
    candidate_data := equidate_private.championship_candidates(
      target_class,snapshot_version,snapshot_entries,stage,snapshot_finished_at IS NOT NULL);
  END IF;
  -- Return only selections that still refer to an eligible candidate in that category.
  SELECT coalesce(jsonb_object_agg(d.key,coalesce((
    SELECT jsonb_object_agg(slot.key,slot.value)
    FROM jsonb_each(d.value) slot
    WHERE candidate_data->'candidates'->>(slot.value #>> '{}') IS NOT NULL
      AND candidate_data->'candidates'->(slot.value #>> '{}')->>'category'=d.key
    ),'{}'::jsonb)),'{}'::jsonb)
    INTO effective_draft FROM jsonb_each(coalesce(saved.draft,'{}'::jsonb)) d
    WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(candidate_data->'categories') g WHERE g->>'key'=d.key);

  IF action='configure' THEN
    UPDATE equidate_private.championship_final_obs r SET
      enabled=set_enabled, published=CASE WHEN set_enabled THEN r.published ELSE NULL END,
      published_category=CASE WHEN set_enabled THEN r.published_category ELSE NULL END
    WHERE r.class_id=target_class RETURNING enabled,published,published_category INTO saved.enabled,saved.published,saved.published_category;
  ELSIF action <> 'read' THEN
    IF saved.enabled IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Esta prueba no es una final de campeonato' USING ERRCODE='22023';
    END IF;
    IF action='hide' THEN
      IF category_key IS NOT NULL AND saved.published_category IS DISTINCT FROM category_key THEN
        RAISE EXCEPTION 'Esta categoría ya no es la que se muestra en OBS' USING ERRCODE='22023';
      END IF;
      UPDATE equidate_private.championship_final_obs r SET published=NULL,published_category=NULL WHERE r.class_id=target_class;
      saved.published := NULL;
      saved.published_category := NULL;
    ELSE
      SELECT g INTO selected_category FROM jsonb_array_elements(candidate_data->'categories') g WHERE g->>'key'=category_key;
      IF selected_category IS NULL THEN
        RAISE EXCEPTION 'Elegí una categoría del orden de esta prueba' USING ERRCODE='22023';
      END IF;
      requested := CASE WHEN action='publish' THEN coalesce(selection,effective_draft->category_key,'{}'::jsonb) ELSE selection END;
      IF requested IS NULL OR jsonb_typeof(requested)<>'object' THEN
        RAISE EXCEPTION 'Selección de podio no válida' USING ERRCODE='22023';
      END IF;
      IF requested - ARRAY['champion','runner_up','third'] <> '{}'::jsonb THEN
        RAISE EXCEPTION 'Puesto de podio no válido' USING ERRCODE='22023';
      END IF;
      IF action='publish' AND NOT requested ?& ARRAY['champion','runner_up','third'] THEN
        RAISE EXCEPTION 'Elegí los tres binomios antes de publicar' USING ERRCODE='22023';
      END IF;
      IF requested <> '{}'::jsonb AND session_started_at IS NULL THEN
        RAISE EXCEPTION 'La carga en vivo no comenzó' USING ERRCODE='22023';
      END IF;

      picked := jsonb_build_object('category',selected_category->>'label');
      placement_number := 0;
      FOREACH placement IN ARRAY ARRAY['champion','runner_up','third'] LOOP
        placement_number := placement_number+1;
        IF NOT requested ? placement THEN CONTINUE; END IF;
        IF jsonb_typeof(requested->placement)<>'string' THEN
          RAISE EXCEPTION 'El binomio seleccionado no es válido' USING ERRCODE='22023';
        END IF;
        picked_key := requested->>placement;
        selected_entry := candidate_data->'candidates'->picked_key;
        IF selected_entry IS NULL OR selected_entry->>'category' IS DISTINCT FROM category_key THEN
          RAISE EXCEPTION 'El binomio no está habilitado para el podio de esta categoría' USING ERRCODE='22023';
        END IF;
        IF stage='1D' AND snapshot_finished_at IS NOT NULL THEN
          qualified_count := (selected_entry->>'qualified_count')::integer;
          IF qualified_count<3 AND (placement_number<=qualified_count) IS DISTINCT FROM (selected_entry->>'confirmed')::boolean THEN
            RAISE EXCEPTION 'Los clasificados al desempate ocupan los primeros puestos' USING ERRCODE='22023';
          END IF;
        END IF;
        picked_rider := selected_entry->>'rider';
        picked_horse := selected_entry->>'horse';
        pair_identity := jsonb_build_array(
          regexp_replace(lower(btrim(picked_rider)),'[[:space:]]+',' ','g'),
          regexp_replace(lower(btrim(picked_horse)),'[[:space:]]+',' ','g')
        );
        IF picked_key=ANY(used_keys) OR pair_identity=ANY(used_pairs) THEN
          RAISE EXCEPTION 'Un binomio no puede ocupar más de un puesto del podio' USING ERRCODE='22023';
        END IF;
        used_keys := array_append(used_keys,picked_key);
        used_pairs := array_append(used_pairs,pair_identity);
        picked := picked || jsonb_build_object(placement,jsonb_build_object('rider',btrim(picked_rider),'horse',btrim(picked_horse)));
      END LOOP;
      effective_draft := effective_draft || jsonb_build_object(category_key,requested);
      UPDATE equidate_private.championship_final_obs r SET
        draft=effective_draft,draft_started_at=session_started_at,draft_start_version=snapshot_version,
        published=CASE WHEN action='publish' THEN picked ELSE r.published END,
        published_category=CASE WHEN action='publish' THEN category_key ELSE r.published_category END
      WHERE r.class_id=target_class RETURNING published,published_category INTO saved.published,saved.published_category;
    END IF;
  END IF;

  IF old_published IS DISTINCT FROM saved.published THEN
    INSERT INTO public.live_view_revisions(class_id,revision) VALUES(target_class,gen_random_uuid())
    ON CONFLICT (class_id) DO UPDATE SET revision=excluded.revision;
  END IF;

  RETURN jsonb_build_object(
    'enabled',coalesce(saved.enabled,false),
    'selections',effective_draft,
    'visible',coalesce(saved.enabled,false) AND saved.published IS NOT NULL,
    'published_category',saved.published->>'category',
    'published_category_key',saved.published_category,
    'categories',candidate_data->'categories'
  );
END;
$$;

CREATE FUNCTION public.equidate_championship_obs(target_class uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.published FROM equidate_private.championship_final_obs r
  JOIN public.competition_classes c ON c.id=r.class_id
  JOIN public.events e ON e.id=c.event_id
  WHERE r.class_id=target_class AND r.enabled AND r.published IS NOT NULL
    AND e.status='published' AND coalesce(e.discipline,'jumping')='jumping'
$$;

REVOKE ALL ON FUNCTION public.equidate_championship_final(uuid,text,boolean,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_championship_final(uuid,text,boolean,jsonb,text) TO authenticated;
REVOKE ALL ON FUNCTION public.equidate_championship_obs(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_championship_obs(uuid) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
