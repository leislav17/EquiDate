BEGIN;

-- Keep every existing file at its original URL. A qualified reference can
-- reuse that file in another contest, but destinations still belong to one contest.
ALTER TABLE public.obs_event_logo_defaults
  DROP CONSTRAINT obs_event_logo_defaults_start_order_check,
  DROP CONSTRAINT obs_event_logo_defaults_lower_left_check,
  DROP CONSTRAINT obs_event_logo_defaults_lower_right_check,
  ADD CONSTRAINT obs_event_logo_defaults_start_order_check CHECK (char_length(start_order) <= 135),
  ADD CONSTRAINT obs_event_logo_defaults_lower_left_check CHECK (char_length(lower_left) <= 135),
  ADD CONSTRAINT obs_event_logo_defaults_lower_right_check CHECK (char_length(lower_right) <= 135);

CREATE FUNCTION equidate_private.read_obs_logo_catalog(target_event uuid, after_name text)
RETURNS TABLE(object_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT equidate_private.can_manage_obs_event(target_event) THEN
    RAISE EXCEPTION 'No se puede consultar la galería para este concurso' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
    SELECT o.name
    FROM storage.objects o
    WHERE o.bucket_id='obs-logos'
      AND o.name > coalesce(after_name,'')
      AND o.name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}--[a-z0-9-]{1,48}[.]png$'
    ORDER BY o.name
    LIMIT 100;
END;
$$;
REVOKE ALL ON FUNCTION equidate_private.read_obs_logo_catalog(uuid,text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.equidate_obs_logo_catalog(target_event uuid, after_name text DEFAULT NULL)
RETURNS TABLE(object_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT object_name FROM equidate_private.read_obs_logo_catalog(target_event,after_name);
$$;
REVOKE ALL ON FUNCTION public.equidate_obs_logo_catalog(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_obs_logo_catalog(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION equidate_private.can_write_obs_event_logo_defaults(target_event uuid, logos text[])
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE choice text; object_path text;
BEGIN
  IF auth.uid() IS NULL OR NOT equidate_private.can_manage_obs_event(target_event) THEN RETURN false; END IF;
  FOREACH choice IN ARRAY logos LOOP
    IF choice = '' THEN CONTINUE;
    ELSIF choice ~ '^archivo:([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/)?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}--[a-z0-9-]{1,48}[.]png$' THEN
      object_path:=substr(choice,9);
      IF strpos(object_path,'/')=0 THEN object_path:=target_event::text||'/'||object_path; END IF;
      IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='obs-logos' AND o.name=object_path)
        THEN RETURN false; END IF;
    ELSIF choice ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
      -- Existing sponsor selections continue to render, but are not in the catalog.
      IF NOT EXISTS (SELECT 1 FROM public.sponsors s WHERE s.id=choice::uuid AND s.active AND s.image_url LIKE 'https://%')
        THEN RETURN false; END IF;
    ELSE RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
