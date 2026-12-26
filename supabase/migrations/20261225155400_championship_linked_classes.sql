BEGIN;
ALTER TABLE public.championship_results ADD COLUMN linked_class_ids uuid[] NOT NULL DEFAULT '{}'
 CHECK(cardinality(linked_class_ids)<=64 AND array_position(linked_class_ids,NULL) IS NULL);
GRANT INSERT(linked_class_ids), UPDATE(linked_class_ids) ON public.championship_results TO authenticated;
CREATE FUNCTION equidate_private.validate_championship_linked_classes()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF cardinality(NEW.linked_class_ids)<>(SELECT count(DISTINCT id) FROM unnest(NEW.linked_class_ids) AS t(id))
 OR cardinality(NEW.linked_class_ids)<>(SELECT count(*) FROM public.competition_classes c WHERE c.id=ANY(NEW.linked_class_ids) AND c.event_id=NEW.event_id)
 THEN RAISE EXCEPTION 'Las pruebas deben ser únicas y pertenecer al concurso.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION equidate_private.validate_championship_linked_classes() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_championship_linked_classes BEFORE INSERT OR UPDATE OF linked_class_ids,event_id ON public.championship_results
 FOR EACH ROW EXECUTE FUNCTION equidate_private.validate_championship_linked_classes();
NOTIFY pgrst, 'reload schema';
COMMIT;
