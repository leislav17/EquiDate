BEGIN;

-- An opaque invalidation token, never a copy of scores or a grant to read them.
CREATE TABLE public.live_view_revisions (
  class_id uuid PRIMARY KEY REFERENCES public.competition_classes(id) ON DELETE CASCADE,
  revision uuid NOT NULL DEFAULT gen_random_uuid()
);
ALTER TABLE public.live_view_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.live_view_revisions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.live_view_revisions TO anon, authenticated;
CREATE POLICY read_published_live_view_revision ON public.live_view_revisions
  FOR SELECT TO anon, authenticated USING (
    EXISTS (SELECT 1 FROM public.competition_classes c JOIN public.events e ON e.id = c.event_id
            WHERE c.id = live_view_revisions.class_id AND e.status = 'published')
  );

CREATE FUNCTION equidate_private.touch_live_view_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  previous_class uuid;
  next_class uuid;
BEGIN
  IF TG_TABLE_NAME = 'events' THEN
    INSERT INTO public.live_view_revisions (class_id)
    SELECT id FROM public.competition_classes WHERE event_id = NEW.id ORDER BY id
    ON CONFLICT (class_id) DO UPDATE SET revision = gen_random_uuid();
    RETURN NULL;
  END IF;

  IF TG_TABLE_NAME = 'competition_classes' THEN
    next_class := NEW.id;
  ELSE
    IF TG_OP <> 'INSERT' THEN previous_class := OLD.class_id; END IF;
    IF TG_OP <> 'DELETE' THEN next_class := NEW.class_id; END IF;
  END IF;

  INSERT INTO public.live_view_revisions (class_id)
  SELECT id FROM public.competition_classes
    WHERE id IN (previous_class, next_class) ORDER BY id
  ON CONFLICT (class_id) DO UPDATE SET revision = gen_random_uuid();
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION equidate_private.touch_live_view_revision() FROM PUBLIC, anon, authenticated;

-- Take the per-class invalidation lock at commit, after scoring writes.
CREATE CONSTRAINT TRIGGER touch_live_view_revision AFTER INSERT OR UPDATE OF name, description, catalog, live_format, event_id
  ON public.competition_classes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION equidate_private.touch_live_view_revision();
CREATE CONSTRAINT TRIGGER touch_live_view_revision AFTER UPDATE OF name, status
  ON public.events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION equidate_private.touch_live_view_revision();

DO $$
DECLARE source_table text;
BEGIN
  FOREACH source_table IN ARRAY ARRAY[
    'start_lists', 'start_list_versions', 'result_lists', 'documents', 'live_start_snapshots',
    'live_result_starts', 'provisional_live_results', 'live_tracking', 'manual_live_entries',
    'manual_live_tracking', 'live_second_round_qualifiers', 'live_time_limits', 'live_result_outcomes',
    'live_track_maintenance', 'live_combined_order', 'live_manual_only_order',
    'live_qualification_limits', 'live_double_round_order', 'obs_entry_settings', 'obs_start_order_settings'
  ]
  LOOP
    EXECUTE format('CREATE CONSTRAINT TRIGGER touch_live_view_revision AFTER INSERT OR UPDATE OR DELETE ON public.%I
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION equidate_private.touch_live_view_revision()', source_table);
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
