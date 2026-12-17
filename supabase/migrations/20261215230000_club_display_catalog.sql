BEGIN;
CREATE TABLE public.equidate_club_catalog (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
 code text CHECK (code IS NULL OR length(btrim(code)) BETWEEN 1 AND 24),
 aliases text[] NOT NULL DEFAULT '{}' CHECK(cardinality(aliases)<=50)
);
CREATE UNIQUE INDEX equidate_club_catalog_name ON public.equidate_club_catalog
 (regexp_replace(translate(upper(normalize(name,NFC)),'ÁÉÍÓÚÜ','AEIOUU'),'[^[:alnum:]]','','g'));
CREATE UNIQUE INDEX equidate_club_catalog_code ON public.equidate_club_catalog
 (regexp_replace(translate(upper(normalize(code,NFC)),'ÁÉÍÓÚÜ','AEIOUU'),'[^[:alnum:]]','','g')) WHERE code IS NOT NULL;
ALTER TABLE public.equidate_club_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.equidate_club_catalog FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.equidate_club_catalog TO authenticated;
CREATE POLICY equidate_club_catalog_admin ON public.equidate_club_catalog FOR ALL TO authenticated
 USING ((SELECT public.equidate_is_admin())) WITH CHECK ((SELECT public.equidate_is_admin()));

INSERT INTO public.equidate_club_catalog(name,code,aliases) VALUES
 ('Club Hípico Argentino','CHA',ARRAY['C. H. Argentino','CH Argentino']),
 ('Club Hípico Americano','CHAM',ARRAY['C. H. Americano','CH Americano']),
 ('Club Alemán de Equitación','CAE',ARRAY['C. Alemán de Equitación']),
 ('Club Hípico San Jorge Village','SJV',ARRAY['San Jorge Village','CHSJV']),
 ('Club Hípico Militar San Jorge','CHMSJ',ARRAY['Hípico Militar San Jorge']),
 ('Club Ecuestre del Pilar','CEP','{}'),
 ('Establecimiento Ecuestre La Cautiva S.A.','EELC',ARRAY['Establecimiento Ecuestre La Cautiva','La Cautiva']),
 ('El Salvador Establecimiento Ecuestre','ESEE','{}'),
 ('Rancho San Carlos','RSC','{}'),
 ('Quinta Ecuestre La Escondida','QELE','{}'),
 ('Equus Fidei',NULL,ARRAY['Equus F']),
 ('Escudería Hípica La Providencia',NULL,ARRAY['EH La Providencia']);
-- Include known full names from the active FEA club roster, without guessing their acronyms.
INSERT INTO public.equidate_club_catalog(name)
SELECT DISTINCT btrim(e.club) FROM public.fea_registry_entries e
JOIN public.fea_registry_snapshots s ON s.id=e.snapshot_id AND s.active
WHERE length(btrim(e.club)) BETWEEN 1 AND 200 AND btrim(e.club) !~* '^(s/?d|sin (club|datos)|no informado|[-.]+)$'
ORDER BY 1 ON CONFLICT DO NOTHING;

-- Only publish labels and aliases; no underlying rider, profile, or admin data.
CREATE FUNCTION public.equidate_display_catalog() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object(
 'clubs',coalesce((SELECT jsonb_agg(jsonb_build_object('name',name,'code',code,'aliases',aliases) ORDER BY name)
   FROM public.equidate_club_catalog),'[]'::jsonb),
 'categories',coalesce((SELECT jsonb_agg(jsonb_build_object('name',name,'code',code,'aliases',aliases) ORDER BY active DESC, kind, code)
   FROM public.competition_catalog WHERE kind IN ('rider','horse')),'[]'::jsonb))
$$;
REVOKE ALL ON FUNCTION public.equidate_display_catalog() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_display_catalog() TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
