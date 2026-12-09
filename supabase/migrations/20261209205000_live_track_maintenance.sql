BEGIN;

-- One temporary display override per active live class. It never mutates
-- the current binomio, order, visibility or result rows.
CREATE TABLE public.live_track_maintenance (
  class_id uuid PRIMARY KEY REFERENCES public.live_result_starts(class_id) ON DELETE CASCADE
);
ALTER TABLE public.live_track_maintenance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_track_maintenance FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.live_track_maintenance TO anon, authenticated;
CREATE POLICY live_track_maintenance_public_read ON public.live_track_maintenance
  FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.live_result_starts s
    JOIN public.competition_classes c ON c.id=s.class_id
    JOIN public.events e ON e.id=c.event_id
    WHERE s.class_id=live_track_maintenance.class_id
      AND s.public_visible AND e.status='published'
  ));

CREATE FUNCTION public.equidate_live_track_maintenance(target_class uuid, new_state boolean DEFAULT null)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid := auth.uid();
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Cuenta no autorizada' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.competition_classes c
      JOIN public.events e ON e.id=c.event_id
      JOIN public.external_event_assignments a ON a.event_id=e.id AND a.user_id=actor
      JOIN auth.users u ON u.id=actor
    WHERE c.id=target_class AND coalesce(e.discipline,'jumping')='jumping'
      AND u.raw_app_meta_data->>'equidate_external'='true'
      AND (u.banned_until IS NULL OR u.banned_until <= clock_timestamp())
      AND (clock_timestamp() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date <= e.end_date + 1
  ) THEN RAISE EXCEPTION 'Concurso no autorizado' USING ERRCODE='42501'; END IF;

  IF new_state IS NULL THEN
    RETURN EXISTS (SELECT 1 FROM public.live_track_maintenance WHERE class_id=target_class);
  END IF;
  -- Serialize start/stop calls for this specific live, not the whole contest.
  PERFORM 1 FROM public.live_result_starts WHERE class_id=target_class FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La carga todavía no comenzó' USING ERRCODE='22023'; END IF;
  IF new_state THEN
    INSERT INTO public.live_track_maintenance(class_id) VALUES(target_class) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.live_track_maintenance WHERE class_id=target_class;
  END IF;
  RETURN new_state;
END $$;
REVOKE ALL ON FUNCTION public.equidate_live_track_maintenance(uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_live_track_maintenance(uuid,boolean) TO authenticated;

COMMIT;
