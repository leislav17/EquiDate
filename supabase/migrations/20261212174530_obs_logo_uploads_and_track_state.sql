BEGIN;

-- Deliberately separate from Sponsors: these images are served by URL to OBS,
-- while browsing uploads and uploading new logos require access to the event.
INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('obs-logos','obs-logos',true,2097152,ARRAY['image/png'])
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION equidate_private.can_manage_obs_event(target_event uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS (
   SELECT 1 FROM auth.users u JOIN public.events e ON e.id=target_event
   WHERE u.id=auth.uid()
     AND (u.banned_until IS NULL OR u.banned_until<=now())
     AND coalesce(e.discipline,'jumping')='jumping'
     AND (
       u.raw_app_meta_data->'equidate_admin'='true'::jsonb OR u.raw_app_meta_data->>'role'='superadmin'
       OR (u.raw_app_meta_data->>'equidate_external'='true'
           AND (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date<=e.end_date+1
           AND EXISTS(SELECT 1 FROM public.external_event_assignments a WHERE a.event_id=e.id AND a.user_id=u.id))
     )
 );
$$;
REVOKE ALL ON FUNCTION equidate_private.can_manage_obs_event(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION equidate_private.can_manage_obs_logo(object_name text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF object_name IS NULL OR object_name !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}--[a-z0-9-]{1,48}[.]png$' THEN
    RETURN false;
  END IF;
  RETURN equidate_private.can_manage_obs_event(split_part(object_name,'/',1)::uuid);
END;
$$;
REVOKE ALL ON FUNCTION equidate_private.can_manage_obs_logo(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION equidate_private.can_manage_obs_logo(text) TO authenticated;
CREATE POLICY obs_logo_catalog_for_event ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id='obs-logos' AND equidate_private.can_manage_obs_logo(name));
CREATE POLICY obs_logo_upload_for_event ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id='obs-logos' AND equidate_private.can_manage_obs_logo(name));

ALTER TABLE public.live_track_maintenance ADD COLUMN mode text NOT NULL DEFAULT 'maintenance'
  CHECK (mode IN ('maintenance','stopped'));

-- Reuse the start row lock; changing the alert never changes the current pair or marks.
CREATE FUNCTION public.equidate_live_track_state(target_class uuid,new_state text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target_event uuid;
BEGIN
  SELECT c.event_id INTO target_event FROM public.competition_classes c WHERE c.id=target_class;
  IF auth.uid() IS NULL OR NOT equidate_private.can_manage_obs_event(target_event) THEN
    RAISE EXCEPTION 'Concurso no autorizado' USING ERRCODE='42501';
  END IF;
  IF new_state IS NULL THEN
    RETURN coalesce((SELECT m.mode FROM public.live_track_maintenance m WHERE m.class_id=target_class),'active');
  END IF;
  IF new_state NOT IN ('active','maintenance','stopped') THEN
    RAISE EXCEPTION 'Estado de pista inválido' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.live_result_starts s WHERE s.class_id=target_class FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La carga todavía no comenzó' USING ERRCODE='22023'; END IF;
  IF new_state='active' THEN
    DELETE FROM public.live_track_maintenance WHERE class_id=target_class;
  ELSE
    INSERT INTO public.live_track_maintenance(class_id,mode) VALUES(target_class,new_state)
    ON CONFLICT(class_id) DO UPDATE SET mode=excluded.mode;
  END IF;
  RETURN new_state;
END;
$$;
REVOKE ALL ON FUNCTION public.equidate_live_track_state(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_live_track_state(uuid,text) TO authenticated;

COMMIT;
