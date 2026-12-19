BEGIN;

-- A final championship classification is not a competition class, score or OBS plate.
CREATE TABLE public.championship_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  category text NOT NULL CHECK (char_length(btrim(category)) BETWEEN 1 AND 100),
  height_label text CHECK (height_label IS NULL OR char_length(btrim(height_label)) BETWEEN 1 AND 40),
  published boolean NOT NULL DEFAULT false,
  entries jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX championship_results_event_id_idx ON public.championship_results(event_id, updated_at DESC);

ALTER TABLE public.championship_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.championship_results FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.championship_results TO anon, authenticated;
GRANT INSERT (event_id, title, category, height_label, published, entries)
  ON public.championship_results TO authenticated;
GRANT UPDATE (title, category, height_label, published, entries)
  ON public.championship_results TO authenticated;

CREATE POLICY championship_results_public_read ON public.championship_results
  FOR SELECT TO anon, authenticated
  USING (published AND EXISTS (
    SELECT 1 FROM public.events e WHERE e.id = championship_results.event_id AND e.status = 'published'
  ));
CREATE POLICY championship_results_admin_read ON public.championship_results
  FOR SELECT TO authenticated USING ((SELECT public.equidate_is_admin()));
CREATE POLICY championship_results_admin_insert ON public.championship_results
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.equidate_is_admin()));
CREATE POLICY championship_results_admin_update ON public.championship_results
  FOR UPDATE TO authenticated USING ((SELECT public.equidate_is_admin()))
  WITH CHECK ((SELECT public.equidate_is_admin()));

CREATE FUNCTION equidate_private.validate_championship_results()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE r jsonb;
BEGIN
  IF jsonb_typeof(NEW.entries) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Ingresá una lista de resultados.' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(NEW.entries) > 1000 OR (NEW.published AND jsonb_array_length(NEW.entries) = 0) THEN
    RAISE EXCEPTION 'Para publicar, el campeonato debe tener entre 1 y 1000 filas.' USING ERRCODE = '23514';
  END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(NEW.entries)
  LOOP
    IF jsonb_typeof(r) IS DISTINCT FROM 'object' OR r - ARRAY['position','rider','horse','club'] <> '{}'::jsonb
      OR jsonb_typeof(r->'position') IS DISTINCT FROM 'number' OR (r->>'position') !~ '^[1-9][0-9]{0,3}$'
      OR jsonb_typeof(r->'rider') IS DISTINCT FROM 'string' OR char_length(btrim(r->>'rider')) NOT BETWEEN 1 AND 160
      OR jsonb_typeof(r->'horse') IS DISTINCT FROM 'string' OR char_length(btrim(r->>'horse')) NOT BETWEEN 1 AND 160
      OR (r ? 'club' AND (jsonb_typeof(r->'club') NOT IN ('null','string') OR char_length(btrim(r->>'club')) > 160))
    THEN
      RAISE EXCEPTION 'Cada resultado requiere puesto, jinete y caballo válidos.' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION equidate_private.validate_championship_results() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_championship_results BEFORE INSERT OR UPDATE ON public.championship_results
  FOR EACH ROW EXECUTE FUNCTION equidate_private.validate_championship_results();

NOTIFY pgrst, 'reload schema';
COMMIT;
