BEGIN;

-- Results and start order are separate scenes; keep their sponsor selections independent.
ALTER TABLE public.obs_event_logo_defaults
  ADD COLUMN full_results text NOT NULL DEFAULT '' CHECK (char_length(full_results) <= 135);

-- All destinations use the current contest permissions and the same catalog validation.
ALTER POLICY obs_event_logo_insert ON public.obs_event_logo_defaults
  WITH CHECK (equidate_private.can_write_obs_event_logo_defaults(event_id,ARRAY[start_order,lower_left,lower_right,full_results]));
ALTER POLICY obs_event_logo_update ON public.obs_event_logo_defaults
  WITH CHECK (equidate_private.can_write_obs_event_logo_defaults(event_id,ARRAY[start_order,lower_left,lower_right,full_results]));

NOTIFY pgrst, 'reload schema';
COMMIT;
