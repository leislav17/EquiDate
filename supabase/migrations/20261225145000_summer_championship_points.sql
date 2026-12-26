BEGIN;
-- Points published by the organizer are separate from the official competition marks.
CREATE TABLE public.championship_stage_points (
  class_id uuid PRIMARY KEY REFERENCES public.competition_classes(id) ON DELETE CASCADE,
  entries jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(entries)='array' AND jsonb_array_length(entries)<=1000),
  source_name text NOT NULL CHECK (char_length(trim(source_name)) BETWEEN 1 AND 240),
  published boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.championship_point_rules (
  event_id uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  final_multiplier numeric(3,1) NOT NULL DEFAULT 1 CHECK(final_multiplier IN (1,1.5)),
  tie_policy text NOT NULL DEFAULT 'pending' CHECK(tie_policy IN ('pending','shared','average'))
);
ALTER TABLE public.championship_stage_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.championship_point_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.championship_stage_points,public.championship_point_rules FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.championship_stage_points,public.championship_point_rules TO anon,authenticated;
GRANT INSERT,UPDATE ON public.championship_stage_points,public.championship_point_rules TO authenticated;
CREATE POLICY championship_stage_points_public_read ON public.championship_stage_points FOR SELECT TO anon,authenticated
  USING (published AND EXISTS(SELECT 1 FROM public.competition_classes c JOIN public.events e ON e.id=c.event_id WHERE c.id=class_id AND e.status='published'));
CREATE POLICY championship_stage_points_admin_read ON public.championship_stage_points FOR SELECT TO authenticated USING ((SELECT public.equidate_is_admin()));
CREATE POLICY championship_stage_points_admin_insert ON public.championship_stage_points FOR INSERT TO authenticated WITH CHECK ((SELECT public.equidate_is_admin()));
CREATE POLICY championship_stage_points_admin_update ON public.championship_stage_points FOR UPDATE TO authenticated USING ((SELECT public.equidate_is_admin())) WITH CHECK ((SELECT public.equidate_is_admin()));
CREATE POLICY championship_point_rules_public_read ON public.championship_point_rules FOR SELECT TO anon,authenticated
  USING (EXISTS(SELECT 1 FROM public.events e WHERE e.id=event_id AND e.status='published'));
CREATE POLICY championship_point_rules_admin_read ON public.championship_point_rules FOR SELECT TO authenticated USING ((SELECT public.equidate_is_admin()));
CREATE POLICY championship_point_rules_admin_insert ON public.championship_point_rules FOR INSERT TO authenticated WITH CHECK ((SELECT public.equidate_is_admin()));
CREATE POLICY championship_point_rules_admin_update ON public.championship_point_rules FOR UPDATE TO authenticated USING ((SELECT public.equidate_is_admin())) WITH CHECK ((SELECT public.equidate_is_admin()));
CREATE FUNCTION equidate_private.validate_championship_stage_points() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r jsonb; pair text; seen text[] := '{}';
BEGIN
  IF NEW.published AND jsonb_array_length(NEW.entries)=0 THEN RAISE EXCEPTION 'No se pueden publicar puntos sin filas'; END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(NEW.entries) LOOP
    IF jsonb_typeof(r) IS DISTINCT FROM 'object' OR r - ARRAY['rider','horse','club','category','rank','points','status'] <> '{}'::jsonb
      OR jsonb_typeof(r->'rider') IS DISTINCT FROM 'string' OR char_length(trim(r->>'rider')) NOT BETWEEN 1 AND 300
      OR jsonb_typeof(r->'horse') IS DISTINCT FROM 'string' OR char_length(trim(r->>'horse')) NOT BETWEEN 1 AND 300
      OR jsonb_typeof(r->'category') IS DISTINCT FROM 'string' OR char_length(trim(r->>'category')) NOT BETWEEN 1 AND 100
      OR NOT (r ? 'points') OR jsonb_typeof(r->'points') NOT IN ('number','null')
      OR (jsonb_typeof(r->'points')='number' AND ((r->>'points')::numeric < 0 OR (r->>'points')::numeric > 1000))
      OR (r ? 'rank' AND (jsonb_typeof(r->'rank') NOT IN ('number','null') OR (jsonb_typeof(r->'rank')='number' AND (r->>'rank') !~ '^[1-9][0-9]{0,3}$')))
      OR (r ? 'status' AND (r->>'status') NOT IN ('pending','eliminated','retired','no_show'))
      OR (r ? 'club' AND jsonb_typeof(r->'club') NOT IN ('string','null')) THEN
      RAISE EXCEPTION 'Fila de puntos inválida';
    END IF;
    pair:=lower(trim(r->>'rider'))||chr(31)||lower(trim(r->>'horse'))||chr(31)||lower(trim(r->>'category'));
    IF pair=ANY(seen) THEN RAISE EXCEPTION 'Binomio repetido en la categoría'; END IF;
    seen:=array_append(seen,pair);
  END LOOP;
  NEW.updated_at:=clock_timestamp();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION equidate_private.validate_championship_stage_points() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_championship_stage_points BEFORE INSERT OR UPDATE ON public.championship_stage_points
  FOR EACH ROW EXECUTE FUNCTION equidate_private.validate_championship_stage_points();
NOTIFY pgrst,'reload schema';
COMMIT;
