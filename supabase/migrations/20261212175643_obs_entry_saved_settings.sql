BEGIN;

CREATE TABLE public.obs_entry_settings (
  class_id uuid PRIMARY KEY REFERENCES public.competition_classes(id) ON DELETE CASCADE,
  settings jsonb NOT NULL,
  CONSTRAINT obs_entry_settings_valid CHECK (
    jsonb_typeof(settings)='object'
    AND settings ?& ARRAY['title','categories','broadcaster','club']
    AND jsonb_typeof(settings->'title')='string' AND char_length(settings->>'title')<=80
    AND jsonb_typeof(settings->'categories')='string' AND char_length(settings->>'categories')<=80
    AND jsonb_typeof(settings->'broadcaster')='string'
    AND jsonb_typeof(settings->'club')='string'
  )
);
ALTER TABLE public.obs_entry_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.obs_entry_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.obs_entry_settings TO anon, authenticated;
CREATE POLICY obs_entry_settings_published_read ON public.obs_entry_settings FOR SELECT TO anon,authenticated
 USING (EXISTS (
   SELECT 1 FROM public.competition_classes c JOIN public.events e ON e.id=c.event_id
   WHERE c.id=obs_entry_settings.class_id AND e.status='published' AND coalesce(e.discipline,'jumping')='jumping'
 ));

-- The operator reads/writes only a separate broadcast record, never the class or scores.
CREATE FUNCTION public.equidate_obs_entry_settings(target_class uuid, replacement jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  target_event uuid;
  next_settings jsonb;
  logo_value text;
  logo_pattern constant text := '^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|archivo:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}--[a-z0-9-]{1,48}[.]png)$';
BEGIN
  SELECT c.event_id INTO target_event FROM public.competition_classes c WHERE c.id=target_class;
  IF auth.uid() IS NULL OR NOT equidate_private.can_manage_obs_event(target_event) THEN
    RAISE EXCEPTION 'Concurso no autorizado' USING ERRCODE='42501';
  END IF;
  IF replacement IS NULL THEN
    RETURN (SELECT s.settings FROM public.obs_entry_settings s WHERE s.class_id=target_class);
  END IF;
  IF jsonb_typeof(replacement)<>'object'
    OR octet_length(replacement::text)>2048
    OR jsonb_typeof(replacement->'title') IS DISTINCT FROM 'string'
    OR jsonb_typeof(replacement->'categories') IS DISTINCT FROM 'string'
    OR jsonb_typeof(replacement->'broadcaster') IS DISTINCT FROM 'string'
    OR jsonb_typeof(replacement->'club') IS DISTINCT FROM 'string'
    OR char_length(replacement->>'title')>80 OR char_length(replacement->>'categories')>80 THEN
    RAISE EXCEPTION 'Ajustes del zócalo inválidos' USING ERRCODE='22023';
  END IF;
  FOREACH logo_value IN ARRAY ARRAY[replacement->>'broadcaster',replacement->>'club'] LOOP
    IF logo_value<>'' AND logo_value !~ logo_pattern THEN
      RAISE EXCEPTION 'Logo inválido' USING ERRCODE='22023';
    END IF;
    IF logo_value LIKE 'archivo:%' AND NOT EXISTS (
       SELECT 1 FROM storage.objects o WHERE o.bucket_id='obs-logos'
       AND o.name=target_event::text||'/'||substr(logo_value,9)
    ) THEN RAISE EXCEPTION 'El logo no pertenece al concurso' USING ERRCODE='22023'; END IF;
  END LOOP;
  next_settings:=jsonb_build_object('title',btrim(replacement->>'title'),'categories',btrim(replacement->>'categories'),
                                    'broadcaster',replacement->>'broadcaster','club',replacement->>'club');
  INSERT INTO public.obs_entry_settings(class_id,settings) VALUES(target_class,next_settings)
    ON CONFLICT(class_id) DO UPDATE SET settings=excluded.settings;
  RETURN next_settings;
END;
$$;
REVOKE ALL ON FUNCTION public.equidate_obs_entry_settings(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_obs_entry_settings(uuid,jsonb) TO authenticated;

COMMIT;
