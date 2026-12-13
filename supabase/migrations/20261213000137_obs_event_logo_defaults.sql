BEGIN;

CREATE TABLE public.obs_event_logo_defaults (
  event_id uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  start_order text NOT NULL DEFAULT '' CHECK (char_length(start_order) <= 100),
  lower_left text NOT NULL DEFAULT '' CHECK (char_length(lower_left) <= 100),
  lower_right text NOT NULL DEFAULT '' CHECK (char_length(lower_right) <= 100)
);
ALTER TABLE public.obs_event_logo_defaults ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.obs_event_logo_defaults FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.obs_event_logo_defaults TO anon, authenticated;
GRANT INSERT, UPDATE ON public.obs_event_logo_defaults TO authenticated;

CREATE FUNCTION equidate_private.can_write_obs_event_logo_defaults(target_event uuid, logos text[])
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE choice text;
BEGIN
  IF auth.uid() IS NULL OR NOT equidate_private.can_manage_obs_event(target_event) THEN RETURN false; END IF;
  FOREACH choice IN ARRAY logos LOOP
    IF choice = '' THEN CONTINUE;
    ELSIF choice ~ '^archivo:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}--[a-z0-9-]{1,48}[.]png$' THEN
      IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='obs-logos' AND name=target_event::text||'/'||substr(choice,9))
        THEN RETURN false; END IF;
    ELSIF choice ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
      IF NOT EXISTS (SELECT 1 FROM public.sponsors s WHERE s.id=choice::uuid AND s.active AND s.image_url LIKE 'https://%')
        THEN RETURN false; END IF;
    ELSE RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION equidate_private.can_write_obs_event_logo_defaults(uuid,text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION equidate_private.can_write_obs_event_logo_defaults(uuid,text[]) TO authenticated;

CREATE POLICY obs_event_logo_public_read ON public.obs_event_logo_defaults FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.events e WHERE e.id=event_id AND e.status='published' AND coalesce(e.discipline,'jumping')='jumping'));
CREATE POLICY obs_event_logo_manage_read ON public.obs_event_logo_defaults FOR SELECT TO authenticated
  USING (equidate_private.can_write_obs_event_logo_defaults(event_id,ARRAY[]::text[]));
CREATE POLICY obs_event_logo_insert ON public.obs_event_logo_defaults FOR INSERT TO authenticated
  WITH CHECK (equidate_private.can_write_obs_event_logo_defaults(event_id,ARRAY[start_order,lower_left,lower_right]));
CREATE POLICY obs_event_logo_update ON public.obs_event_logo_defaults FOR UPDATE TO authenticated
  USING (equidate_private.can_write_obs_event_logo_defaults(event_id,ARRAY[]::text[]))
  WITH CHECK (equidate_private.can_write_obs_event_logo_defaults(event_id,ARRAY[start_order,lower_left,lower_right]));

CREATE FUNCTION equidate_private.touch_obs_event_logo_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_event uuid; new_event uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_event:=OLD.event_id; END IF;
  IF TG_OP <> 'DELETE' THEN new_event:=NEW.event_id; END IF;
  INSERT INTO public.live_view_revisions(class_id)
  SELECT c.id FROM public.competition_classes c WHERE c.event_id IN(old_event,new_event) ORDER BY c.id
  ON CONFLICT(class_id) DO UPDATE SET revision=gen_random_uuid();
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION equidate_private.touch_obs_event_logo_revision() FROM PUBLIC, anon, authenticated;
CREATE CONSTRAINT TRIGGER obs_event_logo_revision AFTER INSERT OR UPDATE OR DELETE ON public.obs_event_logo_defaults
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION equidate_private.touch_obs_event_logo_revision();

NOTIFY pgrst, 'reload schema';
COMMIT;
