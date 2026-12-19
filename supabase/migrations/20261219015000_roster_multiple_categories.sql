BEGIN;
-- The participant's category in a particular class stays independent of
-- the categories held by their rider profile. Keep the current category
-- as the primary value for old clients, and add only rider-level data.
ALTER TABLE public.equidate_roster_profiles
  ADD COLUMN extra_categories text[] NOT NULL DEFAULT '{}'::text[],
  ADD CONSTRAINT equidate_roster_extra_categories_valid CHECK (
    cardinality(extra_categories)<=8
    AND array_position(extra_categories,NULL) IS NULL
    AND length(array_to_string(extra_categories,'|'))<=807
    AND (kind='rider' OR cardinality(extra_categories)=0)
  );
GRANT INSERT(extra_categories) ON public.equidate_roster_profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.equidate_roster_edit(profile_number bigint, expected_revision uuid, proposed jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT coalesce(public.equidate_can_edit_roster(),false) THEN RAISE EXCEPTION 'Sin permiso para editar el padrón' USING ERRCODE='42501'; END IF;
  IF proposed?'extra_categories' AND pg_catalog.jsonb_typeof(proposed->'extra_categories') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Revisá las categorías adicionales.' USING ERRCODE='22023';
  END IF;
  IF proposed?'extra_categories' AND EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_array_elements(proposed->'extra_categories') AS cells(item)
    WHERE pg_catalog.jsonb_typeof(item) <> 'string' OR length(btrim(item#>>'{}')) NOT BETWEEN 1 AND 100
  ) THEN
    RAISE EXCEPTION 'Revisá las categorías adicionales.' USING ERRCODE='22023';
  END IF;
  UPDATE public.equidate_roster_profiles SET
    name=CASE WHEN proposed?'name' THEN btrim(proposed->>'name') ELSE name END,
    club=CASE WHEN proposed?'club' THEN nullif(btrim(proposed->>'club'),'') ELSE club END,
    category=CASE WHEN proposed?'category' THEN nullif(btrim(proposed->>'category'),'') ELSE category END,
    extra_categories=CASE WHEN proposed?'extra_categories' THEN ARRAY(
      SELECT value FROM pg_catalog.jsonb_array_elements_text(proposed->'extra_categories') AS cats(value)
    ) ELSE extra_categories END,
    edited=true,revision=gen_random_uuid()
  WHERE number=profile_number AND revision=expected_revision AND merged_into IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'La ficha cambió. Volvé a abrirla.' USING ERRCODE='40001'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.equidate_roster_decide(source_number bigint, target_number bigint, source_revision uuid, target_revision uuid, decision text, selected_fields jsonb DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.equidate_roster_profiles; t public.equidate_roster_profiles; prior public.equidate_roster_history; before_fields jsonb; after_revision uuid;
BEGIN
  IF NOT coalesce(public.equidate_is_admin(),false) THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
  IF source_number=target_number OR decision NOT IN ('merge','reject','undo') THEN RAISE EXCEPTION 'Revisá las fichas seleccionadas.'; END IF;
  PERFORM 1 FROM public.equidate_roster_profiles WHERE number IN (source_number,target_number) ORDER BY number FOR UPDATE;
  SELECT * INTO STRICT s FROM public.equidate_roster_profiles WHERE number=source_number;
  SELECT * INTO STRICT t FROM public.equidate_roster_profiles WHERE number=target_number;
  IF s.kind<>t.kind OR s.revision IS DISTINCT FROM source_revision OR t.revision IS DISTINCT FROM target_revision OR t.merged_into IS NOT NULL
     OR (decision='undo' AND s.merged_into IS DISTINCT FROM t.number)
     OR (decision<>'undo' AND s.merged_into IS NOT NULL) THEN
    RAISE EXCEPTION 'Las fichas cambiaron. Actualizá el padrón.' USING ERRCODE='40001';
  END IF;
  IF decision='reject' THEN
    INSERT INTO public.equidate_roster_rejected(lo,hi) VALUES(least(s.number,t.number),greatest(s.number,t.number)) ON CONFLICT DO NOTHING;
  ELSE
    IF decision='merge' AND selected_fields IS NOT NULL AND selected_fields<>'{}'::jsonb THEN
      before_fields := jsonb_build_object('name',t.name,'club',t.club,'category',t.category,'extra_categories',t.extra_categories,'edited',t.edited);
      PERFORM public.equidate_roster_edit(t.number,t.revision,selected_fields);
      SELECT revision INTO after_revision FROM public.equidate_roster_profiles WHERE number=t.number;
    ELSIF decision='undo' THEN
      SELECT * INTO prior FROM public.equidate_roster_history WHERE source=s.number AND target=t.number AND action='merge' ORDER BY id DESC LIMIT 1;
      IF prior.previous_fields IS NOT NULL THEN
        IF t.revision IS DISTINCT FROM prior.target_after_revision THEN RAISE EXCEPTION 'La ficha conservada se editó después de la unión. Revisá esos cambios antes de deshacer.' USING ERRCODE='40001'; END IF;
        UPDATE public.equidate_roster_profiles SET name=prior.previous_fields->>'name',club=prior.previous_fields->>'club',
          category=prior.previous_fields->>'category',
          extra_categories=CASE WHEN prior.previous_fields?'extra_categories' THEN ARRAY(
            SELECT value FROM pg_catalog.jsonb_array_elements_text(prior.previous_fields->'extra_categories') AS cats(value)
          ) ELSE t.extra_categories END,
          edited=(prior.previous_fields->>'edited')::boolean,revision=gen_random_uuid() WHERE number=t.number;
      END IF;
    END IF;
    UPDATE public.equidate_roster_profiles SET merged_into=CASE WHEN decision='merge' THEN t.number END,revision=gen_random_uuid() WHERE number=s.number;
    INSERT INTO public.equidate_roster_history(action,source,target,previous_fields,target_after_revision) VALUES(decision,s.number,t.number,before_fields,after_revision);
  END IF;
END $$;

NOTIFY pgrst,'reload schema';
COMMIT;
