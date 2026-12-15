BEGIN;
-- Keep imported versions immutable. Only the public display name is projected.
CREATE FUNCTION equidate_private.import_roster_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path='' AS $$
 SELECT nullif(btrim(regexp_replace(translate(upper(normalize(coalesce(value,''),NFC)),
   'ÁÉÍÓÚÜ','AEIOUU'),'[^[:alnum:]]+',' ','g')),'')
$$;
CREATE INDEX import_roster_profile_key ON public.equidate_roster_profiles
 (kind, equidate_private.import_roster_key(name));

CREATE TABLE equidate_private.roster_import_aliases (
  kind text NOT NULL CHECK (kind IN ('rider','horse')),
  name_key text NOT NULL,
  profile bigint NOT NULL REFERENCES public.equidate_roster_profiles(number),
  confirmed_by uuid DEFAULT auth.uid(),
  PRIMARY KEY(kind,name_key,profile)
);
CREATE TABLE equidate_private.roster_publication_identity (
  source text NOT NULL CHECK(source IN ('start','result')),
  version_id uuid NOT NULL,
  start_version uuid GENERATED ALWAYS AS (CASE WHEN source='start' THEN version_id END) STORED
    REFERENCES public.start_list_versions(id) ON DELETE CASCADE,
  result_version uuid GENERATED ALWAYS AS (CASE WHEN source='result' THEN version_id END) STORED
    REFERENCES public.result_list_versions(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK(position>0),
  kind text NOT NULL CHECK(kind IN ('rider','horse')),
  imported_name text NOT NULL,
  imported_club text,
  imported_category text,
  name_key text GENERATED ALWAYS AS (equidate_private.import_roster_key(imported_name)) STORED,
  profile bigint REFERENCES public.equidate_roster_profiles(number),
  PRIMARY KEY(source,version_id,position,kind)
);
CREATE INDEX roster_publication_pending_key ON equidate_private.roster_publication_identity(kind,name_key)
 WHERE profile IS NULL;
CREATE INDEX roster_publication_start_fk ON equidate_private.roster_publication_identity(start_version);
CREATE INDEX roster_publication_result_fk ON equidate_private.roster_publication_identity(result_version);
ALTER TABLE equidate_private.roster_import_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE equidate_private.roster_publication_identity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON equidate_private.roster_import_aliases, equidate_private.roster_publication_identity FROM PUBLIC, anon, authenticated;

-- Keep identities stable through later roster merges; bad data cannot create a loop.
CREATE FUNCTION equidate_private.import_roster_root(p bigint, k text) RETURNS bigint
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH RECURSIVE lineage AS (
  SELECT number,merged_into,ARRAY[number] seen FROM public.equidate_roster_profiles WHERE number=p AND kind=k
  UNION ALL
  SELECT r.number,r.merged_into,l.seen||r.number FROM lineage l
  JOIN public.equidate_roster_profiles r ON r.number=l.merged_into AND r.kind=k
  WHERE NOT r.number=ANY(l.seen)
 )
 SELECT number FROM lineage WHERE merged_into IS NULL
$$;
CREATE FUNCTION equidate_private.import_roster_candidates(k text, key text) RETURNS bigint[]
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(array_agg(DISTINCT root ORDER BY root) FILTER(WHERE root IS NOT NULL),'{}'::bigint[])
 FROM (
   SELECT equidate_private.import_roster_root(number,k) root
   FROM public.equidate_roster_profiles WHERE kind=k AND equidate_private.import_roster_key(name)=key
   UNION ALL
   SELECT equidate_private.import_roster_root(profile,k)
   FROM equidate_private.roster_import_aliases WHERE kind=k AND name_key=key
 ) candidates
$$;
CREATE FUNCTION equidate_private.index_roster_publication(s text,v uuid) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE batch jsonb;
BEGIN
 IF v IS NULL OR EXISTS (SELECT 1 FROM equidate_private.roster_publication_identity WHERE source=s AND version_id=v) THEN RETURN; END IF;
 IF s='start' THEN SELECT entries INTO batch FROM public.start_list_versions WHERE id=v;
 ELSIF s='result' THEN SELECT entries INTO batch FROM public.result_list_versions WHERE id=v;
 ELSE RAISE EXCEPTION 'Tipo de listado inválido'; END IF;
 INSERT INTO equidate_private.roster_publication_identity(source,version_id,position,kind,imported_name,imported_club,imported_category,profile)
 SELECT s,v,(item->>'position')::int,k,coalesce(item->>k,''),item->>'club',item->>'category',
        CASE WHEN cardinality(ids)=1 THEN ids[1] END
 FROM jsonb_array_elements(batch) item
 CROSS JOIN (VALUES ('rider'),('horse')) AS kinds(k)
 CROSS JOIN LATERAL (SELECT equidate_private.import_roster_candidates(k,equidate_private.import_roster_key(item->>k)) ids) match
 ON CONFLICT (source,version_id,position,kind) DO NOTHING;
END $$;
CREATE FUNCTION equidate_private.capture_roster_publication() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.version_id IS NULL THEN RETURN NULL; END IF;
 IF TG_OP='UPDATE' AND NEW.version_id IS NOT DISTINCT FROM OLD.version_id THEN RETURN NULL; END IF;
 PERFORM equidate_private.index_roster_publication(CASE WHEN TG_TABLE_NAME='start_lists' THEN 'start' ELSE 'result' END,NEW.version_id);
 RETURN NULL;
END $$;
CREATE TRIGGER capture_roster_publication AFTER INSERT OR UPDATE OF version_id ON public.start_lists
 FOR EACH ROW EXECUTE FUNCTION equidate_private.capture_roster_publication();
CREATE TRIGGER capture_roster_publication AFTER INSERT OR UPDATE OF version_id ON public.result_lists
 FOR EACH ROW EXECUTE FUNCTION equidate_private.capture_roster_publication();

-- Only current versions qualify. Respect the visibility rules of both public list APIs.
CREATE VIEW equidate_private.import_roster_heads AS
 SELECT 'start'::text AS source,h.version_id,c.id class_id,c.number,c.name class_name,c.event_date,e.name event_name,e.status
 FROM public.start_lists h JOIN public.competition_classes c ON c.id=h.class_id JOIN public.events e ON e.id=c.event_id
 WHERE h.version_id IS NOT NULL
 UNION ALL
 SELECT 'result',h.version_id,c.id,c.number,c.name,c.event_date,e.name,e.status
 FROM public.result_lists h JOIN public.competition_classes c ON c.id=h.class_id JOIN public.events e ON e.id=c.event_id
 WHERE h.version_id IS NOT NULL;

CREATE FUNCTION public.equidate_roster_display_names(start_versions uuid[], result_versions uuid[]) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH visible AS MATERIALIZED (
  SELECT source,version_id FROM equidate_private.import_roster_heads h
  WHERE ((source='start' AND version_id=ANY(start_versions)) OR (source='result' AND version_id=ANY(result_versions)))
    AND (status='published' OR public.equidate_is_admin())
    AND coalesce(cardinality(start_versions),0)+coalesce(cardinality(result_versions),0)<=500
 ), tracked AS (
  SELECT v.source,v.version_id FROM visible v WHERE EXISTS (
     SELECT 1 FROM equidate_private.roster_publication_identity i WHERE i.source=v.source AND i.version_id=v.version_id)
 ), identities AS (
  SELECT i.source,i.version_id,i.position,i.kind,i.imported_name,coalesce(l.profile,i.profile) profile
   FROM visible v JOIN equidate_private.roster_publication_identity i USING(source,version_id)
   LEFT JOIN public.equidate_start_roster_links l ON i.source='start' AND l.version_id=i.version_id AND l.position=i.position AND l.kind=i.kind
 ), renamed AS (
  SELECT i.source,i.version_id,i.position,i.kind,p.name
   FROM identities i JOIN public.equidate_roster_profiles p ON p.number=equidate_private.import_roster_root(i.profile,i.kind)
   WHERE p.name<>i.imported_name
 )
 SELECT jsonb_build_object('tracked',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM tracked t),'[]'::jsonb),
   'names',coalesce((SELECT jsonb_agg(to_jsonb(n)) FROM renamed n),'[]'::jsonb))
$$;

REVOKE ALL ON equidate_private.import_roster_heads FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.equidate_roster_start_identity(list_version uuid)
RETURNS TABLE("position" int,kind text,profile bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT coalesce(public.equidate_is_admin(),false) THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
 RETURN QUERY
 SELECT i.position,i.kind,i.profile FROM equidate_private.roster_publication_identity i
 WHERE i.source='start' AND i.version_id=list_version AND i.profile IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM public.equidate_start_roster_links l WHERE l.version_id=list_version AND l.position=i.position AND l.kind=i.kind)
 UNION ALL
 SELECT l.position,l.kind,l.profile FROM public.equidate_start_roster_links l WHERE l.version_id=list_version;
END $$;

CREATE FUNCTION public.equidate_roster_pending(page_offset int DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT coalesce(public.equidate_is_admin(),false) THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
 RETURN (
 WITH pending AS MATERIALIZED (
  SELECT i.source,i.version_id,i.position,i.kind,i.imported_name,i.imported_club,i.imported_category,h.number,h.class_name,h.event_date,h.event_name
   FROM equidate_private.roster_publication_identity i JOIN equidate_private.import_roster_heads h USING(source,version_id)
   WHERE i.profile IS NULL AND NOT EXISTS (
    SELECT 1 FROM public.equidate_start_roster_links l WHERE i.source='start' AND l.version_id=i.version_id AND l.position=i.position AND l.kind=i.kind
   )
 ), items AS (
  SELECT * FROM pending ORDER BY event_date DESC,event_name,number,source,version_id,position,kind LIMIT 40 OFFSET greatest(page_offset,0)
 )
 SELECT jsonb_build_object('total',(SELECT count(*) FROM pending),'items',coalesce((SELECT jsonb_agg(to_jsonb(items)) FROM items),'[]'::jsonb))
 );
END $$;

CREATE FUNCTION public.equidate_resolve_roster_pending(list_source text,list_version uuid,list_position int,entity_kind text,
 selected_profile bigint DEFAULT NULL,new_name text DEFAULT NULL,remember_variant boolean DEFAULT false) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE entry equidate_private.roster_publication_identity; target bigint; matched bigint[]; n int:=1;
BEGIN
 IF NOT coalesce(public.equidate_is_admin(),false) THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
 IF (selected_profile IS NULL)=(new_name IS NULL) THEN RAISE EXCEPTION 'Elegí una ficha o indicá el nombre nuevo'; END IF;
 -- Serialize decisions for the same imported label before acquiring row locks.
 PERFORM pg_advisory_xact_lock(hashtext(entity_kind),hashtext(coalesce(i.name_key,'')))
 FROM equidate_private.roster_publication_identity i
 WHERE i.source=list_source AND i.version_id=list_version AND i.position=list_position AND i.kind=entity_kind;
 SELECT i.* INTO entry FROM equidate_private.roster_publication_identity i JOIN equidate_private.import_roster_heads h USING(source,version_id)
 WHERE i.source=list_source AND i.version_id=list_version AND i.position=list_position AND i.kind=entity_kind AND i.profile IS NULL
 FOR UPDATE OF i;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.equidate_start_roster_links l WHERE list_source='start' AND l.version_id=list_version AND l.position=list_position AND l.kind=entity_kind)
 THEN RAISE EXCEPTION 'La fila ya fue resuelta o reemplazada'; END IF;
 IF new_name IS NOT NULL THEN
  new_name:=btrim(new_name);
  IF equidate_private.import_roster_key(new_name) IS NULL OR length(new_name)>300 THEN RAISE EXCEPTION 'Escribí un nombre válido'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('roster-create:'||entity_kind),hashtext(equidate_private.import_roster_key(new_name)));
  IF cardinality(equidate_private.import_roster_candidates(entity_kind,equidate_private.import_roster_key(new_name)))>0
   THEN RAISE EXCEPTION 'Ya hay una ficha con ese nombre. Seleccionala desde el padrón.'; END IF;
  INSERT INTO public.equidate_roster_profiles(kind,source_key,name,club,category,edited)
   VALUES(entity_kind,'local:'||gen_random_uuid(),upper(new_name),
     CASE WHEN entity_kind='rider' THEN nullif(btrim(entry.imported_club),'') END,
     CASE WHEN entity_kind='rider' THEN nullif(btrim(entry.imported_category),'') END,true) RETURNING number INTO target;
 ELSE
  SELECT number INTO target FROM public.equidate_roster_profiles WHERE number=selected_profile AND kind=entity_kind AND merged_into IS NULL FOR SHARE;
  IF target IS NULL THEN RAISE EXCEPTION 'Esa ficha cambió; volvé a buscarla'; END IF;
 END IF;
 UPDATE equidate_private.roster_publication_identity SET profile=target
  WHERE source=list_source AND version_id=list_version AND position=list_position AND kind=entity_kind;
 IF remember_variant AND entry.name_key IS NOT NULL THEN
  INSERT INTO equidate_private.roster_import_aliases(kind,name_key,profile) VALUES(entity_kind,entry.name_key,target) ON CONFLICT DO NOTHING;
  matched:=equidate_private.import_roster_candidates(entity_kind,entry.name_key);
  IF cardinality(matched)=1 AND matched[1]=target THEN
   UPDATE equidate_private.roster_publication_identity i SET profile=target
    FROM equidate_private.import_roster_heads h WHERE h.source=i.source AND h.version_id=i.version_id
     AND i.kind=entity_kind AND i.name_key=entry.name_key AND i.profile IS NULL AND NOT EXISTS (
      SELECT 1 FROM public.equidate_start_roster_links l WHERE i.source='start' AND l.version_id=i.version_id AND l.position=i.position AND l.kind=i.kind);
   GET DIAGNOSTICS n=ROW_COUNT;
   n:=n+1;
  END IF;
 END IF;
 RETURN n;
END $$;

REVOKE ALL ON FUNCTION equidate_private.capture_roster_publication(),equidate_private.index_roster_publication(text,uuid),
 equidate_private.import_roster_candidates(text,text),equidate_private.import_roster_key(text),equidate_private.import_roster_root(bigint,text)
 FROM PUBLIC, anon, authenticated;
-- The existing admin roster INSERT path maintains the expression index.
GRANT EXECUTE ON FUNCTION equidate_private.import_roster_key(text) TO authenticated;
REVOKE ALL ON FUNCTION public.equidate_roster_display_names(uuid[],uuid[]), public.equidate_roster_pending(int),public.equidate_roster_start_identity(uuid),
 public.equidate_resolve_roster_pending(text,uuid,int,text,bigint,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_roster_display_names(uuid[],uuid[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_roster_pending(int),public.equidate_roster_start_identity(uuid),public.equidate_resolve_roster_pending(text,uuid,int,text,bigint,text,boolean) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
