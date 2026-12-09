BEGIN;
-- Administrative identity records, separate from immutable competition versions.
CREATE TABLE public.equidate_registry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('rider','horse')),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 300),
  club text CHECK (char_length(club) <= 300),
  category text CHECK (char_length(category) <= 100),
  equidate_key text CHECK (char_length(equidate_key) BETWEEN 1 AND 350),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revision uuid NOT NULL DEFAULT gen_random_uuid()
);
CREATE UNIQUE INDEX equidate_registry_link ON public.equidate_registry(kind,equidate_key) WHERE equidate_key IS NOT NULL;
CREATE INDEX equidate_registry_names ON public.equidate_registry(kind,name,id);
ALTER TABLE public.equidate_registry ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.equidate_registry FROM PUBLIC, anon, authenticated;
GRANT SELECT,INSERT,UPDATE ON public.equidate_registry TO authenticated;
CREATE POLICY equidate_registry_read ON public.equidate_registry FOR SELECT TO authenticated USING ((SELECT public.equidate_is_admin()));
CREATE POLICY equidate_registry_insert ON public.equidate_registry FOR INSERT TO authenticated WITH CHECK ((SELECT public.equidate_is_admin()));
CREATE POLICY equidate_registry_update ON public.equidate_registry FOR UPDATE TO authenticated USING ((SELECT public.equidate_is_admin())) WITH CHECK ((SELECT public.equidate_is_admin()));
COMMIT;
