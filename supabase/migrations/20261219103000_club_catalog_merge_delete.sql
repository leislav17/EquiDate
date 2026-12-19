BEGIN;
CREATE SCHEMA IF NOT EXISTS equidate_private;

CREATE FUNCTION equidate_private.club_catalog_key(value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT regexp_replace(regexp_replace(upper(normalize(coalesce(value,''),NFD)), '[̀-ͯ]', '', 'g'), '[^[:alnum:]]', '', 'g');
$$;

CREATE TABLE equidate_private.deleted_club_catalog_keys (
 key text PRIMARY KEY CHECK (key <> '')
);
ALTER TABLE equidate_private.deleted_club_catalog_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON equidate_private.deleted_club_catalog_keys FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.equidate_deleted_club_catalog_keys()
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT coalesce(public.equidate_can_edit_roster(),false) THEN
  RAISE EXCEPTION 'Sin permiso para editar clubes del padrón' USING ERRCODE='42501';
 END IF;
 RETURN (SELECT coalesce(array_agg(key ORDER BY key),'{}'::text[]) FROM equidate_private.deleted_club_catalog_keys);
END;
$$;

CREATE FUNCTION public.equidate_manage_club_catalog(operation text, target_id uuid, expected_target jsonb, edited_club jsonb DEFAULT NULL, source_id uuid DEFAULT NULL, expected_source jsonb DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 t public.equidate_club_catalog%ROWTYPE;
 s public.equidate_club_catalog%ROWTYPE;
 final_name text;
 final_code text;
 final_aliases text[];
 collision text;
BEGIN
 IF NOT coalesce(public.equidate_can_edit_roster(),false) THEN
  RAISE EXCEPTION 'Sin permiso para editar clubes del padrón' USING ERRCODE='42501';
 END IF;
 IF operation IS NULL OR operation NOT IN ('merge','delete','hide_inferred') THEN
  RAISE EXCEPTION 'Operación de clubes inválida' USING ERRCODE='22023';
 END IF;

 -- Serialize against ordinary catalog writes as well as other merges.
 LOCK TABLE public.equidate_club_catalog IN SHARE ROW EXCLUSIVE MODE;
 IF operation='hide_inferred' THEN
  IF NOT coalesce(public.equidate_is_admin(),false) THEN
   RAISE EXCEPTION 'Solo administradores pueden ocultar clubes inferidos' USING ERRCODE='42501';
  END IF;
  IF target_id IS NOT NULL OR source_id IS NOT NULL OR expected_source IS NOT NULL OR edited_club IS NOT NULL OR
    jsonb_typeof(expected_target->'name') IS DISTINCT FROM 'string' OR length(expected_target->>'name')>200 THEN
   RAISE EXCEPTION 'Club inferido inválido' USING ERRCODE='22023';
  END IF;
  final_name:=equidate_private.club_catalog_key(expected_target->>'name');
  IF final_name='' THEN RAISE EXCEPTION 'Club inferido inválido' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM public.equidate_club_catalog c CROSS JOIN LATERAL unnest(array[c.name,c.code]||c.aliases) label WHERE equidate_private.club_catalog_key(label)=final_name) THEN
   RAISE EXCEPTION 'El club ya está en el catálogo. Volvé a abrirlo.' USING ERRCODE='40001';
  END IF;
  INSERT INTO equidate_private.deleted_club_catalog_keys(key) VALUES (final_name) ON CONFLICT DO NOTHING;
  RETURN true;
 END IF;

 SELECT * INTO t FROM public.equidate_club_catalog WHERE id=target_id;
 IF NOT FOUND OR expected_target IS DISTINCT FROM jsonb_build_object('name',t.name,'code',t.code,'aliases',t.aliases) THEN
  RAISE EXCEPTION 'El club cambió. Volvé a abrirlo.' USING ERRCODE='40001';
 END IF;
 IF operation='delete' THEN
  IF source_id IS NOT NULL OR expected_source IS NOT NULL OR edited_club IS NOT NULL THEN
   RAISE EXCEPTION 'La eliminación admite un solo club' USING ERRCODE='22023';
  END IF;
  INSERT INTO equidate_private.deleted_club_catalog_keys(key)
  SELECT DISTINCT equidate_private.club_catalog_key(label)
  FROM unnest(array[t.name,t.code]||t.aliases) AS label
  WHERE equidate_private.club_catalog_key(label)<>''
  ON CONFLICT DO NOTHING;
  DELETE FROM public.equidate_club_catalog WHERE id=t.id;
  RETURN true;
 END IF;

 IF source_id IS NULL OR source_id=target_id OR jsonb_typeof(edited_club->'name') IS DISTINCT FROM 'string'
 OR jsonb_typeof(edited_club->'aliases') IS DISTINCT FROM 'array'
 OR NOT (edited_club?'code') OR jsonb_typeof(edited_club->'code') NOT IN ('string','null') THEN
  RAISE EXCEPTION 'Datos de unión inválidos' USING ERRCODE='22023';
 END IF;
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(edited_club->'aliases') a WHERE jsonb_typeof(a)<>'string') THEN
  RAISE EXCEPTION 'Las variantes deben ser texto' USING ERRCODE='22023';
 END IF;
 SELECT * INTO s FROM public.equidate_club_catalog WHERE id=source_id;
 IF NOT FOUND OR expected_source IS DISTINCT FROM jsonb_build_object('name',s.name,'code',s.code,'aliases',s.aliases) THEN
  RAISE EXCEPTION 'El otro club cambió. Volvé a abrirlo.' USING ERRCODE='40001';
 END IF;
 final_name:=btrim(edited_club->>'name');
 final_code:=nullif(btrim(edited_club->>'code'),'');
 IF equidate_private.club_catalog_key(final_name)='' OR length(final_name)>200 OR
 (final_code IS NOT NULL AND (equidate_private.club_catalog_key(final_code)='' OR length(final_code)>24)) THEN
  RAISE EXCEPTION 'Nombre o sigla inválidos' USING ERRCODE='22023';
 END IF;

 SELECT coalesce(array_agg(first.label ORDER BY first.ord),'{}'::text[]) INTO final_aliases
 FROM (SELECT DISTINCT ON (k) label,ord
  FROM (SELECT btrim(raw) AS label, ord, equidate_private.club_catalog_key(raw) AS k
   FROM unnest(ARRAY(SELECT jsonb_array_elements_text(edited_club->'aliases'))||ARRAY[t.name,t.code,s.name,s.code]||s.aliases)
   WITH ORDINALITY AS candidate(raw,ord)) parts
  WHERE k NOT IN ('',equidate_private.club_catalog_key(final_name),equidate_private.club_catalog_key(final_code))
  ORDER BY k,ord) first;
 IF cardinality(final_aliases)>50 OR EXISTS (SELECT 1 FROM unnest(final_aliases) a WHERE length(a)>200) THEN
  RAISE EXCEPTION 'La unión supera el límite de variantes' USING ERRCODE='22023';
 END IF;

 SELECT c.name INTO collision FROM public.equidate_club_catalog c
 WHERE c.id NOT IN (t.id,s.id) AND EXISTS (
  SELECT 1 FROM unnest(array[c.name,c.code]||c.aliases) lhs
  JOIN unnest(array[final_name,final_code]||final_aliases) rhs
   ON equidate_private.club_catalog_key(lhs)=equidate_private.club_catalog_key(rhs)
  WHERE equidate_private.club_catalog_key(lhs)<>''
 ) LIMIT 1;
 IF collision IS NOT NULL THEN
  RAISE EXCEPTION 'Un nombre, sigla o variante ya pertenece a %',collision USING ERRCODE='23505';
 END IF;
 DELETE FROM public.equidate_club_catalog WHERE id=s.id;
 UPDATE public.equidate_club_catalog SET name=final_name,code=final_code,aliases=final_aliases WHERE id=t.id;
 RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.equidate_deleted_club_catalog_keys() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.equidate_manage_club_catalog(text,uuid,jsonb,jsonb,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_deleted_club_catalog_keys() TO authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_manage_club_catalog(text,uuid,jsonb,jsonb,uuid,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
