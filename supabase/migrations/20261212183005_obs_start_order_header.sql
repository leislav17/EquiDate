BEGIN;

ALTER TABLE public.obs_start_order_settings
 ADD COLUMN class_title text NOT NULL DEFAULT '' CHECK (char_length(class_title)<=80),
 ADD COLUMN event_title text NOT NULL DEFAULT '' CHECK (char_length(event_title)<=80);

-- The existing logo RPC verifies the operator and the event's logo scope.
-- Keeping it intact lets older admin tabs continue to change just the logo.
CREATE FUNCTION public.equidate_obs_start_order_header(target_class uuid, replacement jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 saved_logo text;
 saved_class_title text;
 saved_event_title text;
BEGIN
 IF replacement IS NULL THEN
  saved_logo := public.equidate_obs_start_order_logo(target_class);
  SELECT s.class_title,s.event_title INTO saved_class_title,saved_event_title
   FROM public.obs_start_order_settings s WHERE s.class_id=target_class;
 ELSE
  saved_logo := public.equidate_obs_start_order_logo(target_class,coalesce(replacement->>'logo',''));
  saved_class_title := left(btrim(regexp_replace(coalesce(replacement->>'classTitle',''),'[[:space:]]+',' ','g')),80);
  saved_event_title := left(btrim(regexp_replace(coalesce(replacement->>'eventTitle',''),'[[:space:]]+',' ','g')),80);
  UPDATE public.obs_start_order_settings s SET class_title=saved_class_title,event_title=saved_event_title
   WHERE s.class_id=target_class;
 END IF;
 RETURN jsonb_build_object('logo',saved_logo,'classTitle',coalesce(saved_class_title,''),'eventTitle',coalesce(saved_event_title,''));
END;
$$;

REVOKE ALL ON FUNCTION public.equidate_obs_start_order_header(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_obs_start_order_header(uuid,jsonb) TO authenticated;
COMMIT;
