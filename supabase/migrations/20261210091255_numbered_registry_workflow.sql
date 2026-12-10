BEGIN;
CREATE TABLE public.equidate_roster_profiles (
  number bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('rider','horse')),
  source_key text NOT NULL UNIQUE CHECK (length(source_key) BETWEEN 1 AND 500),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 300),
  club text CHECK (length(club)<=300),
  category text CHECK (length(category)<=100),
  merged_into bigint REFERENCES public.equidate_roster_profiles(number),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  edited boolean NOT NULL DEFAULT false,
  CHECK (merged_into<>number)
);
CREATE INDEX roster_aliases ON public.equidate_roster_profiles(merged_into) WHERE merged_into IS NOT NULL;
CREATE TABLE public.equidate_roster_rejected (
  lo bigint REFERENCES public.equidate_roster_profiles(number),
  hi bigint REFERENCES public.equidate_roster_profiles(number),
  PRIMARY KEY (lo,hi), CHECK(lo<hi)
);
CREATE TABLE public.equidate_roster_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action text NOT NULL CHECK(action IN ('merge','undo')),
  source bigint NOT NULL REFERENCES public.equidate_roster_profiles(number),
  target bigint NOT NULL REFERENCES public.equidate_roster_profiles(number),
  actor uuid DEFAULT auth.uid(),
  previous_fields jsonb,
  target_after_revision uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.equidate_start_roster_links (
  version_id uuid REFERENCES public.start_list_versions(id) ON DELETE CASCADE,
  position integer CHECK(position>0),
  kind text CHECK(kind IN ('rider','horse')),
  profile bigint NOT NULL REFERENCES public.equidate_roster_profiles(number),
  PRIMARY KEY(version_id,position,kind)
);
ALTER TABLE public.equidate_roster_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equidate_roster_rejected ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equidate_roster_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equidate_start_roster_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.equidate_roster_profiles, public.equidate_roster_rejected, public.equidate_roster_history, public.equidate_start_roster_links FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.equidate_roster_profiles, public.equidate_roster_rejected, public.equidate_roster_history, public.equidate_start_roster_links TO authenticated;
GRANT INSERT(kind,source_key,name,club,category) ON public.equidate_roster_profiles TO authenticated;
CREATE POLICY roster_read ON public.equidate_roster_profiles FOR SELECT TO authenticated USING ((SELECT public.equidate_is_admin()));
CREATE POLICY roster_seed ON public.equidate_roster_profiles FOR INSERT TO authenticated WITH CHECK ((SELECT public.equidate_is_admin()) AND merged_into IS NULL AND NOT edited);
CREATE POLICY roster_rejected_read ON public.equidate_roster_rejected FOR SELECT TO authenticated USING ((SELECT public.equidate_is_admin()));
CREATE POLICY roster_history_read ON public.equidate_roster_history FOR SELECT TO authenticated USING ((SELECT public.equidate_is_admin()));
CREATE POLICY roster_link_read ON public.equidate_start_roster_links FOR SELECT TO authenticated USING ((SELECT public.equidate_is_admin()));

CREATE FUNCTION public.equidate_roster_edit(profile_number bigint, expected_revision uuid, proposed jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.equidate_is_admin() THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
  UPDATE public.equidate_roster_profiles SET
    name=CASE WHEN proposed?'name' THEN btrim(proposed->>'name') ELSE name END,
    club=CASE WHEN proposed?'club' THEN nullif(btrim(proposed->>'club'),'') ELSE club END,
    category=CASE WHEN proposed?'category' THEN nullif(btrim(proposed->>'category'),'') ELSE category END,
    edited=true,revision=gen_random_uuid()
  WHERE number=profile_number AND revision=expected_revision AND merged_into IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'La ficha cambió. Volvé a abrirla.' USING ERRCODE='40001'; END IF;
END $$;
CREATE FUNCTION public.equidate_roster_decide(source_number bigint, target_number bigint, source_revision uuid, target_revision uuid, decision text, selected_fields jsonb DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.equidate_roster_profiles; t public.equidate_roster_profiles; prior public.equidate_roster_history; before_fields jsonb; after_revision uuid;
BEGIN
  IF NOT public.equidate_is_admin() THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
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
      before_fields := jsonb_build_object('name',t.name,'club',t.club,'category',t.category,'edited',t.edited);
      PERFORM public.equidate_roster_edit(t.number,t.revision,selected_fields);
      SELECT revision INTO after_revision FROM public.equidate_roster_profiles WHERE number=t.number;
    ELSIF decision='undo' THEN
      SELECT * INTO prior FROM public.equidate_roster_history WHERE source=s.number AND target=t.number AND action='merge' ORDER BY id DESC LIMIT 1;
      IF prior.previous_fields IS NOT NULL THEN
        IF t.revision IS DISTINCT FROM prior.target_after_revision THEN RAISE EXCEPTION 'La ficha conservada se editó después de la unión. Revisá esos cambios antes de deshacer.' USING ERRCODE='40001'; END IF;
        UPDATE public.equidate_roster_profiles SET name=prior.previous_fields->>'name',club=prior.previous_fields->>'club',
          category=prior.previous_fields->>'category',edited=(prior.previous_fields->>'edited')::boolean,revision=gen_random_uuid() WHERE number=t.number;
      END IF;
    END IF;
    UPDATE public.equidate_roster_profiles SET merged_into=CASE WHEN decision='merge' THEN t.number END,revision=gen_random_uuid() WHERE number=s.number;
    INSERT INTO public.equidate_roster_history(action,source,target,previous_fields,target_after_revision) VALUES(decision,s.number,t.number,before_fields,after_revision);
  END IF;
END $$;

-- Optionally change a roster identity and a start-list row in one transaction.
-- No references are added to public JSON or retroactively written on migration.
CREATE FUNCTION public.equidate_save_start_roster(
  target_class uuid, expected_revision uuid, target_position integer,
  rider_name text, horse_name text, club_name text, category_name text, confirm_scored boolean DEFAULT false,
  link_kind text DEFAULT NULL, profile_number bigint DEFAULT NULL, expected_profile_revision uuid DEFAULT NULL,
  profile_changes jsonb DEFAULT NULL, add_profile jsonb DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous_id uuid; next_id uuid; selected_number bigint := profile_number; previous_entry jsonb;
BEGIN
  IF NOT public.equidate_is_admin() THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.competition_classes WHERE id=target_class FOR UPDATE;
  SELECT version_id INTO previous_id FROM public.start_lists WHERE class_id=target_class AND revision=expected_revision FOR UPDATE;
  IF NOT FOUND OR previous_id IS NULL THEN RAISE EXCEPTION 'El orden cambió. Volvé a abrirlo.' USING ERRCODE='40001'; END IF;
  SELECT item INTO STRICT previous_entry FROM public.start_list_versions v, LATERAL jsonb_array_elements(v.entries) item
    WHERE v.id=previous_id AND (item->>'position')::integer=target_position;
  IF link_kind IS NOT NULL THEN
    IF link_kind NOT IN ('rider','horse') OR (add_profile IS NOT NULL AND (selected_number IS NOT NULL OR profile_changes IS NOT NULL))
      OR (add_profile IS NULL AND selected_number IS NULL) THEN RAISE EXCEPTION 'Revisá la ficha seleccionada.'; END IF;
    IF add_profile IS NOT NULL THEN
      INSERT INTO public.equidate_roster_profiles(kind,source_key,name,club,category,edited)
      VALUES(link_kind,'local:'||gen_random_uuid(),btrim(add_profile->>'name'),nullif(btrim(add_profile->>'club'),''),nullif(btrim(add_profile->>'category'),''),true)
      RETURNING number INTO selected_number;
    ELSE
      PERFORM 1 FROM public.equidate_roster_profiles WHERE number=selected_number AND merged_into IS NULL
        AND kind=link_kind AND revision=expected_profile_revision FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'La ficha cambió. Volvé a seleccionarla.' USING ERRCODE='40001'; END IF;
      IF profile_changes IS NOT NULL AND profile_changes<>'{}'::jsonb THEN
        PERFORM public.equidate_roster_edit(selected_number,expected_profile_revision,profile_changes);
      END IF;
    END IF;
  END IF;
  PERFORM public.equidate_edit_published_start_entry(target_class,expected_revision,target_position,rider_name,horse_name,club_name,category_name,confirm_scored);
  SELECT version_id INTO next_id FROM public.start_lists WHERE class_id=target_class;
  IF next_id<>previous_id THEN
    INSERT INTO public.equidate_start_roster_links(version_id,position,kind,profile)
    SELECT next_id,l.position,l.kind,l.profile FROM public.equidate_start_roster_links l WHERE l.version_id=previous_id
      AND NOT (l.position=target_position AND ((l.kind='rider' AND coalesce(previous_entry->>'rider','')<>coalesce(btrim(rider_name),'')) OR (l.kind='horse' AND coalesce(previous_entry->>'horse','')<>coalesce(btrim(horse_name),''))));
  END IF;
  IF link_kind IS NOT NULL THEN
    INSERT INTO public.equidate_start_roster_links(version_id,position,kind,profile)
    VALUES(next_id,target_position,link_kind,selected_number) ON CONFLICT(version_id,position,kind) DO UPDATE SET profile=excluded.profile;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.equidate_roster_edit(bigint,uuid,jsonb), public.equidate_roster_decide(bigint,bigint,uuid,uuid,text,jsonb), public.equidate_save_start_roster(uuid,uuid,integer,text,text,text,text,boolean,text,bigint,uuid,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_roster_edit(bigint,uuid,jsonb), public.equidate_roster_decide(bigint,bigint,uuid,uuid,text,jsonb), public.equidate_save_start_roster(uuid,uuid,integer,text,text,text,text,boolean,text,bigint,uuid,jsonb,jsonb) TO authenticated;
COMMIT;
