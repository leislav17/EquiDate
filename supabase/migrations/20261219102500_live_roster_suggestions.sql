BEGIN;

CREATE TABLE equidate_live_internal.live_roster_links (
  class_id uuid REFERENCES public.live_start_snapshots(class_id) ON DELETE CASCADE,
  entry_key text, kind text CHECK(kind IN ('rider','horse')),
  name_key text NOT NULL,
  profile bigint NOT NULL REFERENCES public.equidate_roster_profiles(number) ON DELETE CASCADE,
  PRIMARY KEY(class_id,entry_key,kind)
);
CREATE TABLE equidate_live_internal.live_roster_dismissals (
  class_id uuid REFERENCES public.live_start_snapshots(class_id) ON DELETE CASCADE,
  entry_key text, kind text CHECK(kind IN ('rider','horse')), name_key text,
  PRIMARY KEY(class_id,entry_key,kind,name_key)
);
ALTER TABLE equidate_live_internal.live_roster_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE equidate_live_internal.live_roster_dismissals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON equidate_live_internal.live_roster_links,equidate_live_internal.live_roster_dismissals FROM PUBLIC,anon,authenticated;

CREATE INDEX live_roster_tokens_idx ON public.equidate_roster_profiles
 USING gin (string_to_array(equidate_private.import_roster_key(name),' '))
 WHERE merged_into IS NULL;

CREATE INDEX live_roster_prefix_idx ON public.equidate_roster_profiles
 (kind, left(equidate_private.import_roster_key(name),4)) WHERE merged_into IS NULL;

CREATE FUNCTION equidate_live_internal.live_roster_choices(k text, key text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  WITH words AS (SELECT string_to_array(key,' ') AS w),
  choices AS (
    SELECT p.number,p.name,p.club,p.category,
      (SELECT count(DISTINCT word) FROM unnest(words.w) word
       WHERE length(word)>=4 AND word=ANY(string_to_array(equidate_private.import_roster_key(p.name),' '))) AS shared,
      abs(length(equidate_private.import_roster_key(p.name))-length(key)) AS delta,
      cardinality(words.w)=1 AND position(' ' IN equidate_private.import_roster_key(p.name))=0
        AND length(key)>=6 AND left(equidate_private.import_roster_key(p.name),4)=left(key,4) AS single_prefix
    FROM public.equidate_roster_profiles p CROSS JOIN words
    WHERE p.kind=k AND p.merged_into IS NULL AND length(p.name)<=160
      AND (string_to_array(equidate_private.import_roster_key(p.name),' ') && words.w OR
        (cardinality(words.w)=1 AND length(key)>=6 AND left(equidate_private.import_roster_key(p.name),4)=left(key,4)))
      AND NOT EXISTS (SELECT 1 FROM public.equidate_roster_profiles exact
        WHERE exact.kind=k AND exact.merged_into IS NULL AND equidate_private.import_roster_key(exact.name)=key)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',number::text,'name',name,'club',club,'category',category)
      ORDER BY shared DESC,delta,number),'[]'::jsonb)
  FROM (SELECT * FROM choices WHERE shared>=2 OR (shared=1 AND delta<=5) OR (single_prefix AND delta<=2) ORDER BY shared DESC,delta,number LIMIT 3) ranked
$$;

-- Delete a live association only when the underlying name/identity changes, not on score or order updates.
CREATE FUNCTION equidate_live_internal.invalidate_live_roster_link()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='manual_live_entries' THEN
    IF TG_OP='DELETE' THEN
      DELETE FROM equidate_live_internal.live_roster_links l WHERE l.class_id=OLD.class_id AND l.entry_key='m:'||OLD.id::text;
    ELSE
      DELETE FROM equidate_live_internal.live_roster_links l WHERE l.class_id=NEW.class_id AND l.entry_key='m:'||NEW.id::text
        AND l.name_key IS DISTINCT FROM equidate_private.import_roster_key(to_jsonb(NEW)->>l.kind);
    END IF;
  ELSE
    DELETE FROM equidate_live_internal.live_roster_links l WHERE l.class_id=NEW.class_id AND
      (OLD.version_id IS DISTINCT FROM NEW.version_id OR (left(l.entry_key,2)='p:' AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(NEW.entries) row
        WHERE 'p:'||(row->>'position')=l.entry_key AND equidate_private.import_roster_key(row->>l.kind)=l.name_key)));
    IF OLD.version_id IS DISTINCT FROM NEW.version_id THEN
      DELETE FROM equidate_live_internal.live_roster_dismissals d WHERE d.class_id=NEW.class_id;
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER invalidate_live_roster_manual AFTER UPDATE OF rider,horse OR DELETE ON public.manual_live_entries
  FOR EACH ROW EXECUTE FUNCTION equidate_live_internal.invalidate_live_roster_link();
CREATE TRIGGER invalidate_live_roster_snapshot AFTER UPDATE OF entries,version_id ON public.live_start_snapshots
  FOR EACH ROW EXECUTE FUNCTION equidate_live_internal.invalidate_live_roster_link();

CREATE FUNCTION public.equidate_live_roster_suggestions(
  target_event uuid, target_class uuid, start_version uuid, action text DEFAULT 'list',
  target_key text DEFAULT NULL, target_kind text DEFAULT NULL, target_profile bigint DEFAULT NULL, expected_name text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); snapshot jsonb; item jsonb; key text; canonical text; result jsonb;
  finished timestamptz; manual_id uuid; choices jsonb;
BEGIN
  IF action IS NULL OR action NOT IN ('list','accept','reject') THEN RAISE EXCEPTION 'Operación inválida' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM public.competition_classes c JOIN public.events e ON e.id=c.event_id
    WHERE c.id=target_class AND e.id=target_event AND coalesce(e.discipline,'jumping')='jumping'
      AND actor IS NOT NULL AND equidate_live_internal.can_manage_event(actor,e.id,e.end_date) FOR SHARE OF c,e;
  IF NOT FOUND THEN RAISE EXCEPTION 'Concurso no autorizado' USING ERRCODE='42501'; END IF;
  IF action='list' THEN
    SELECT s.entries,s.finished_at INTO snapshot,finished FROM public.live_start_snapshots s
      WHERE s.class_id=target_class AND s.version_id IS NOT DISTINCT FROM start_version;
  ELSE
    SELECT s.entries,s.finished_at INTO snapshot,finished FROM public.live_start_snapshots s
      WHERE s.class_id=target_class AND s.version_id IS NOT DISTINCT FROM start_version FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'La lista del vivo cambió' USING ERRCODE='40001'; END IF;
  IF action<>'list' THEN
    IF finished IS NOT NULL THEN RAISE EXCEPTION 'Reabrí el vivo antes de corregir vinculaciones' USING ERRCODE='22023'; END IF;
    IF target_key IS NULL OR target_kind IS NULL OR target_kind NOT IN ('rider','horse') THEN
      RAISE EXCEPTION 'Binomio inválido' USING ERRCODE='22023';
    END IF;
    IF left(target_key,2)='p:' THEN
      SELECT row INTO item FROM jsonb_array_elements(snapshot) row WHERE 'p:'||(row->>'position')=target_key;
    ELSIF left(target_key,2)='m:' THEN
      SELECT to_jsonb(m),m.id INTO item,manual_id FROM public.manual_live_entries m
        WHERE m.class_id=target_class AND 'm:'||m.id::text=target_key FOR UPDATE;
    END IF;
    key:=equidate_private.import_roster_key(item->>target_kind);
    IF key IS NULL OR (item->>target_kind) IS DISTINCT FROM expected_name THEN
      RAISE EXCEPTION 'El nombre cambió; actualizá el listado' USING ERRCODE='40001';
    END IF;
    IF action='reject' THEN
      INSERT INTO equidate_live_internal.live_roster_dismissals(class_id,entry_key,kind,name_key)
        VALUES(target_class,target_key,target_kind,key) ON CONFLICT DO NOTHING;
    ELSE
      choices:=equidate_live_internal.live_roster_choices(target_kind,key);
      SELECT candidate->>'name' INTO canonical FROM jsonb_array_elements(choices) candidate
        WHERE candidate->>'id'=target_profile::text;
      IF NOT FOUND THEN RAISE EXCEPTION 'La sugerencia dejó de estar disponible' USING ERRCODE='40001'; END IF;
      IF manual_id IS NOT NULL THEN
        IF target_kind='rider' THEN UPDATE public.manual_live_entries SET rider=canonical WHERE id=manual_id;
        ELSE UPDATE public.manual_live_entries SET horse=canonical WHERE id=manual_id; END IF;
      ELSE
        SELECT jsonb_agg(CASE WHEN 'p:'||(row->>'position')=target_key
          THEN row||jsonb_build_object(target_kind,canonical) ELSE row END ORDER BY ordinal)
          INTO snapshot FROM jsonb_array_elements(snapshot) WITH ORDINALITY AS s(row,ordinal);
        UPDATE public.live_start_snapshots SET entries=snapshot WHERE class_id=target_class;
      END IF;
      INSERT INTO equidate_live_internal.live_roster_links(class_id,entry_key,kind,name_key,profile)
        VALUES(target_class,target_key,target_kind,equidate_private.import_roster_key(canonical),target_profile)
        ON CONFLICT(class_id,entry_key,kind) DO UPDATE SET name_key=excluded.name_key,profile=excluded.profile;
    END IF;
  END IF;

  WITH rows AS (
    SELECT 'p:'||(row->>'position') AS entry_key,row AS pair FROM jsonb_array_elements(snapshot) row
    UNION ALL SELECT 'm:'||m.id::text,to_jsonb(m) FROM public.manual_live_entries m WHERE m.class_id=target_class
  ), names AS MATERIALIZED (
    SELECT entry_key,k,pair->>k AS name,equidate_private.import_roster_key(pair->>k) AS name_key
    FROM rows CROSS JOIN (VALUES ('rider'),('horse')) AS kinds(k)
  ), scoped AS MATERIALIZED (
    SELECT n.*,l.profile,
      d.class_id IS NOT NULL OR l.profile IS NOT NULL OR finished IS NOT NULL AS skip
    FROM names n
    LEFT JOIN equidate_live_internal.live_roster_links l ON l.class_id=target_class AND
      (l.entry_key,l.kind,l.name_key)=(n.entry_key,n.k,n.name_key)
    LEFT JOIN equidate_live_internal.live_roster_dismissals d ON d.class_id=target_class AND
      (d.entry_key,d.kind,d.name_key)=(n.entry_key,n.k,n.name_key)
    WHERE n.name_key IS NOT NULL
  ), lookup AS MATERIALIZED (
    SELECT k,name_key,equidate_live_internal.live_roster_choices(k,name_key) AS suggestions
    FROM (SELECT DISTINCT k,name_key FROM scoped WHERE NOT skip) AS keys
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('entry_key',s.entry_key,'kind',s.k,'name',s.name,
    'linked',s.profile IS NOT NULL,'suggestions',coalesce(lookup.suggestions,'[]'::jsonb))), '[]'::jsonb)
    INTO result FROM scoped s LEFT JOIN lookup ON (lookup.k,lookup.name_key)=(s.k,s.name_key) AND NOT s.skip
    WHERE s.profile IS NOT NULL OR jsonb_array_length(lookup.suggestions)>0;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION equidate_live_internal.live_roster_choices(text,text),equidate_live_internal.invalidate_live_roster_link() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.equidate_live_roster_suggestions(uuid,uuid,uuid,text,text,text,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_live_roster_suggestions(uuid,uuid,uuid,text,text,text,bigint,text) TO authenticated;

COMMIT;
