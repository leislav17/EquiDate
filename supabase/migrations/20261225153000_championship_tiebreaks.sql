BEGIN;
ALTER TABLE public.championship_results ADD COLUMN tie_break_rule text NOT NULL DEFAULT 'shared'
 CHECK(tie_break_rule IN ('shared','last_result','additional'));
ALTER TABLE public.championship_results ADD COLUMN scoring_mode text
 CHECK(scoring_mode IN ('base100','participants','penalties'));
ALTER TABLE public.championship_results ADD COLUMN initial_participants integer CHECK(initial_participants BETWEEN 1 AND 1000),
 ADD CONSTRAINT championship_initial_participants_required CHECK(scoring_mode IS DISTINCT FROM 'participants' OR initial_participants IS NOT NULL);
GRANT INSERT(tie_break_rule,scoring_mode,initial_participants),UPDATE(tie_break_rule,scoring_mode,initial_participants) ON public.championship_results TO authenticated;

-- Separate live tie-break within a championship; never creates a competition_class.
CREATE TABLE public.championship_tiebreaks (
 championship_id uuid NOT NULL REFERENCES public.championship_results(id) ON DELETE CASCADE,
 tied_place integer NOT NULL CHECK(tied_place BETWEEN 1 AND 9999),
 event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
 title text NOT NULL,
 category text NOT NULL,
 height_label text,
 entries jsonb NOT NULL CHECK(jsonb_typeof(entries)='array' AND jsonb_array_length(entries) BETWEEN 2 AND 1000),
 visible boolean NOT NULL DEFAULT false,
 finished boolean NOT NULL DEFAULT false,
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 PRIMARY KEY(championship_id,tied_place)
);
CREATE INDEX championship_tiebreaks_event_idx ON public.championship_tiebreaks(event_id) WHERE visible;
ALTER TABLE public.championship_tiebreaks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.championship_tiebreaks FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.championship_tiebreaks TO anon,authenticated;
GRANT INSERT(championship_id,tied_place,entries,visible,finished),UPDATE(entries,visible,finished) ON public.championship_tiebreaks TO authenticated;
CREATE POLICY championship_tiebreak_public_read ON public.championship_tiebreaks FOR SELECT TO anon,authenticated USING
 (visible AND EXISTS(SELECT 1 FROM public.events e WHERE e.id=event_id AND e.status='published'));
CREATE POLICY championship_tiebreak_admin_read ON public.championship_tiebreaks FOR SELECT TO authenticated USING ((SELECT public.equidate_is_admin()));
CREATE POLICY championship_tiebreak_admin_insert ON public.championship_tiebreaks FOR INSERT TO authenticated WITH CHECK ((SELECT public.equidate_is_admin()));
CREATE POLICY championship_tiebreak_admin_update ON public.championship_tiebreaks FOR UPDATE TO authenticated USING ((SELECT public.equidate_is_admin())) WITH CHECK ((SELECT public.equidate_is_admin()));

CREATE FUNCTION equidate_private.validate_championship_tiebreak() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.championship_results%ROWTYPE; r jsonb; expected text[]; actual text[]:='{}'; ordering integer[]:='{}'; pair text; n integer;
BEGIN
 SELECT * INTO c FROM public.championship_results WHERE id=NEW.championship_id;
 IF NOT FOUND OR c.tie_break_rule<>'additional' THEN RAISE EXCEPTION 'Seleccioná Desempate adicional en el campeonato.'; END IF;
 NEW.event_id:=c.event_id; NEW.title:=c.title; NEW.category:=c.category; NEW.height_label:=c.height_label;
 IF jsonb_typeof(NEW.entries) IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.entries) NOT BETWEEN 2 AND 1000 THEN RAISE EXCEPTION 'Desempate inválido'; END IF;
 IF NEW.finished AND NOT NEW.visible THEN RAISE EXCEPTION 'El desempate finalizado debe estar visible'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(NEW.entries) LOOP
   IF jsonb_typeof(r) IS DISTINCT FROM 'object' OR r - ARRAY['order','rider','horse','club','faults','seconds','status'] <> '{}'::jsonb
      OR jsonb_typeof(r->'order') IS DISTINCT FROM 'number' OR (r->>'order') !~ '^[1-9][0-9]{0,3}$'
      OR jsonb_typeof(r->'rider') IS DISTINCT FROM 'string' OR char_length(trim(r->>'rider')) NOT BETWEEN 1 AND 160
      OR jsonb_typeof(r->'horse') IS DISTINCT FROM 'string' OR char_length(trim(r->>'horse')) NOT BETWEEN 1 AND 160
      OR (r ? 'club' AND jsonb_typeof(r->'club') NOT IN ('string','null'))
      OR jsonb_typeof(r->'status') IS DISTINCT FROM 'string' OR (r->>'status') NOT IN ('pending','scored','eliminated','retired','no_show')
      OR NOT (r ? 'faults' AND r ? 'seconds') OR jsonb_typeof(r->'faults') NOT IN ('number','null') OR jsonb_typeof(r->'seconds') NOT IN ('number','null')
      OR (r->>'status'='scored' AND (jsonb_typeof(r->'faults')<>'number' OR (r->>'faults')::numeric NOT BETWEEN 0 AND 999 OR jsonb_typeof(r->'seconds')<>'number' OR (r->>'seconds')::numeric NOT BETWEEN 0.01 AND 9999))
      OR (r->>'status'<>'scored' AND (r->>'faults' IS NOT NULL OR r->>'seconds' IS NOT NULL))
      OR (NEW.finished AND r->>'status'='pending') THEN RAISE EXCEPTION 'Marca o binomio de desempate inválido'; END IF;
   pair:=upper(trim(r->>'rider'))||chr(31)||upper(trim(r->>'horse')); n:=(r->>'order')::integer;
   IF pair=ANY(actual) OR n=ANY(ordering) THEN RAISE EXCEPTION 'Binomio u orden repetido'; END IF;
   actual:=array_append(actual,pair); ordering:=array_append(ordering,n);
 END LOOP;
 IF TG_OP='INSERT' THEN
   SELECT array_agg(upper(trim(e->>'rider'))||chr(31)||upper(trim(e->>'horse')) ORDER BY upper(trim(e->>'rider'))||chr(31)||upper(trim(e->>'horse'))) INTO expected
   FROM jsonb_array_elements(c.entries) e WHERE (e->>'position')::int=NEW.tied_place;
 ELSE
   SELECT array_agg(upper(trim(e->>'rider'))||chr(31)||upper(trim(e->>'horse')) ORDER BY upper(trim(e->>'rider'))||chr(31)||upper(trim(e->>'horse'))) INTO expected FROM jsonb_array_elements(OLD.entries) e;
 END IF;
 IF expected IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM unnest(actual) x) THEN RAISE EXCEPTION 'Los binomios deben coincidir con el empate guardado'; END IF;
 IF (SELECT array_agg(x ORDER BY x) FROM unnest(ordering) x) IS DISTINCT FROM (SELECT array_agg(i) FROM generate_series(1,jsonb_array_length(NEW.entries)) i) THEN RAISE EXCEPTION 'Numeración de desempate inválida'; END IF;
 NEW.revision:=gen_random_uuid();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION equidate_private.validate_championship_tiebreak() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_championship_tiebreak BEFORE INSERT OR UPDATE ON public.championship_tiebreaks FOR EACH ROW EXECUTE FUNCTION equidate_private.validate_championship_tiebreak();
NOTIFY pgrst,'reload schema';
COMMIT;
