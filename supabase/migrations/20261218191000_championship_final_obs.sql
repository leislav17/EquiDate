BEGIN;

CREATE TABLE equidate_private.championship_final_obs (
  class_id uuid PRIMARY KEY REFERENCES public.competition_classes(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  draft jsonb NOT NULL DEFAULT '{}'::jsonb,
  draft_started_at timestamptz,
  draft_start_version uuid,
  published jsonb
);
ALTER TABLE equidate_private.championship_final_obs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON equidate_private.championship_final_obs FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.equidate_championship_final(
  target_class uuid,
  action text DEFAULT 'read',
  set_enabled boolean DEFAULT NULL,
  selection jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  cls public.competition_classes%ROWTYPE;
  saved equidate_private.championship_final_obs%ROWTYPE;
  session_started_at timestamptz;
  snapshot_version uuid;
  snapshot_entries jsonb;
  needs_qualifier boolean;
  requested jsonb;
  picked jsonb := '{}'::jsonb;
  placement text;
  picked_key text;
  qualifier_key text;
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
    SELECT s.started_at,h.version_id,h.entries INTO session_started_at,snapshot_version,snapshot_entries
    FROM public.live_result_starts s JOIN public.live_start_snapshots h ON h.class_id=s.class_id
    WHERE s.class_id=target_class FOR SHARE OF s,h;
  ELSE
    SELECT s.started_at,h.version_id,h.entries INTO session_started_at,snapshot_version,snapshot_entries
    FROM public.live_result_starts s JOIN public.live_start_snapshots h ON h.class_id=s.class_id
    WHERE s.class_id=target_class;
  END IF;

  IF saved.draft_started_at IS DISTINCT FROM session_started_at OR saved.draft_start_version IS DISTINCT FROM snapshot_version THEN
    saved.draft := '{}'::jsonb;
  END IF;

  IF action='configure' THEN
    UPDATE equidate_private.championship_final_obs r SET
      enabled=set_enabled, published=CASE WHEN set_enabled THEN r.published ELSE NULL END
    WHERE r.class_id=target_class RETURNING enabled,published INTO saved.enabled,saved.published;
  ELSIF action <> 'read' THEN
    IF saved.enabled IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Esta prueba no es una final de campeonato' USING ERRCODE='22023';
    END IF;
    IF action='hide' THEN
      UPDATE equidate_private.championship_final_obs r SET published=NULL WHERE r.class_id=target_class;
      saved.published := NULL;
    ELSE
      requested := CASE WHEN action='publish' THEN coalesce(selection,saved.draft,'{}'::jsonb) ELSE selection END;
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

      needs_qualifier := CASE WHEN cls.catalog IS NOT NULL
        THEN coalesce(cls.catalog->'definition'->>'behavior' IN ('1D','DR'),false)
        ELSE coalesce(cls.live_format='double_round',false) OR
          (cls.live_format IS NULL AND (coalesce(cls.name,'') || ' ' || coalesce(cls.description,'')) ~*
            '(^|[^[:alnum:]_])(dr|doble[[:space:]]+recorrido|1[[:space:]]*(d|desempate)|un[[:space:]]+desempate)($|[^[:alnum:]_])')
      END;

      FOREACH placement IN ARRAY ARRAY['champion','runner_up','third'] LOOP
        IF NOT requested ? placement THEN CONTINUE; END IF;
        IF jsonb_typeof(requested->placement)<>'string' THEN
          RAISE EXCEPTION 'El binomio seleccionado no es válido' USING ERRCODE='22023';
        END IF;
        picked_key := requested->>placement;
        IF picked_key ~ '^p:[1-9][0-9]{0,9}$' THEN
          SELECT item->>'rider',item->>'horse' INTO picked_rider,picked_horse
          FROM jsonb_array_elements(snapshot_entries) item
          WHERE 'p:' || (item->>'position')=picked_key;
        ELSIF picked_key ~ '^m:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
          SELECT m.rider,m.horse INTO picked_rider,picked_horse FROM public.manual_live_entries m
          WHERE m.class_id=target_class AND m.id=substr(picked_key,3)::uuid;
        ELSE
          RAISE EXCEPTION 'El binomio seleccionado no es válido' USING ERRCODE='22023';
        END IF;
        IF coalesce(btrim(picked_rider),'')='' OR coalesce(btrim(picked_horse),'')='' THEN
          RAISE EXCEPTION 'El binomio no pertenece al orden de esta prueba' USING ERRCODE='22023';
        END IF;
        -- Numbered qualifiers are scoped to the start-list version; operator UI keys are intentionally shorter.
        qualifier_key := CASE WHEN picked_key LIKE 'p:%'
          THEN 'p:' || snapshot_version::text || ':' || substr(picked_key,3) ELSE picked_key END;
        IF needs_qualifier AND NOT EXISTS (
          SELECT 1 FROM public.live_second_round_qualifiers q WHERE q.class_id=target_class AND q.entry_key=qualifier_key
        ) THEN
          RAISE EXCEPTION 'El binomio no está confirmado para el segundo recorrido o desempate' USING ERRCODE='22023';
        END IF;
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
      UPDATE equidate_private.championship_final_obs r SET
        draft=requested,draft_started_at=session_started_at,draft_start_version=snapshot_version,
        published=CASE WHEN action='publish' THEN picked ELSE r.published END
      WHERE r.class_id=target_class RETURNING draft,published INTO saved.draft,saved.published;
    END IF;
  END IF;

  IF old_published IS DISTINCT FROM saved.published THEN
    INSERT INTO public.live_view_revisions(class_id,revision) VALUES(target_class,gen_random_uuid())
    ON CONFLICT (class_id) DO UPDATE SET revision=excluded.revision;
  END IF;

  RETURN jsonb_build_object(
    'enabled',coalesce(saved.enabled,false),
    'selection',coalesce(saved.draft,'{}'::jsonb),
    'visible',coalesce(saved.enabled,false) AND saved.published IS NOT NULL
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

REVOKE ALL ON FUNCTION public.equidate_championship_final(uuid,text,boolean,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_championship_final(uuid,text,boolean,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.equidate_championship_obs(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_championship_obs(uuid) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
