BEGIN;

-- Independent from the lower-third settings. A logo change cannot change a list.
CREATE TABLE public.obs_start_order_settings (
 class_id uuid PRIMARY KEY REFERENCES public.competition_classes(id) ON DELETE CASCADE,
 logo text NOT NULL,
 CHECK (logo='' OR logo ~ '^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|archivo:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}--[a-z0-9-]{1,48}[.]png)$')
);
ALTER TABLE public.obs_start_order_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.obs_start_order_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.obs_start_order_settings TO anon, authenticated;
CREATE POLICY obs_start_logo_published ON public.obs_start_order_settings FOR SELECT TO anon, authenticated
 USING (EXISTS (
  SELECT 1 FROM public.competition_classes c JOIN public.events e ON e.id=c.event_id
  WHERE c.id=obs_start_order_settings.class_id AND e.status='published' AND coalesce(e.discipline,'jumping')='jumping'
 ));

CREATE FUNCTION public.equidate_obs_start_order_logo(target_class uuid, replacement text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target_event uuid;
BEGIN
 SELECT c.event_id INTO target_event FROM public.competition_classes c WHERE c.id=target_class;
 IF auth.uid() IS NULL OR NOT equidate_private.can_manage_obs_event(target_event) THEN
  RAISE EXCEPTION 'Concurso no autorizado' USING ERRCODE='42501';
 END IF;
 IF replacement IS NULL THEN
  RETURN coalesce((SELECT s.logo FROM public.obs_start_order_settings s WHERE s.class_id=target_class),'');
 END IF;
 IF replacement<>'' AND replacement !~ '^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|archivo:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}--[a-z0-9-]{1,48}[.]png)$' THEN
  RAISE EXCEPTION 'Logo inválido' USING ERRCODE='22023';
 END IF;
 IF replacement LIKE 'archivo:%' AND NOT EXISTS (
   SELECT 1 FROM storage.objects o WHERE o.bucket_id='obs-logos'
   AND o.name=target_event::text||'/'||substr(replacement,9)
 ) THEN RAISE EXCEPTION 'El logo no pertenece al concurso' USING ERRCODE='22023'; END IF;
 INSERT INTO public.obs_start_order_settings(class_id,logo) VALUES(target_class,replacement)
 ON CONFLICT(class_id) DO UPDATE SET logo=excluded.logo;
 RETURN replacement;
END;
$$;
REVOKE ALL ON FUNCTION public.equidate_obs_start_order_logo(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_obs_start_order_logo(uuid,text) TO authenticated;

COMMIT;
