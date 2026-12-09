BEGIN;
-- This reference is independent of the EquiDate identities and results.
CREATE TABLE public.fea_registry_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 captured_at timestamptz NOT NULL,
 active boolean NOT NULL DEFAULT false,
 counts jsonb NOT NULL CHECK (jsonb_typeof(counts)='object')
);
CREATE UNIQUE INDEX fea_registry_one_active ON public.fea_registry_snapshots(active) WHERE active;
CREATE TABLE public.fea_registry_entries (
 snapshot_id uuid NOT NULL REFERENCES public.fea_registry_snapshots(id) ON DELETE CASCADE,
 ordinal integer NOT NULL CHECK (ordinal>0),
 kind text NOT NULL CHECK (kind IN ('rider','horse')),
 name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 300),
 discipline text NOT NULL CHECK (discipline IN ('Salto','Adiestramiento','Pony')),
 club text CHECK (char_length(club) <= 300),
 category text CHECK (char_length(category) <= 100),
 PRIMARY KEY(snapshot_id,ordinal)
);
CREATE INDEX fea_registry_entries_browse ON public.fea_registry_entries(snapshot_id,kind,name,ordinal);
ALTER TABLE public.fea_registry_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fea_registry_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fea_registry_snapshots,public.fea_registry_entries FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.fea_registry_snapshots,public.fea_registry_entries TO authenticated;
CREATE POLICY fea_registry_snapshot_admin ON public.fea_registry_snapshots FOR SELECT TO authenticated
 USING (active AND (SELECT public.equidate_is_admin()));
CREATE POLICY fea_registry_entry_admin ON public.fea_registry_entries FOR SELECT TO authenticated
 USING ((SELECT public.equidate_is_admin()) AND EXISTS (
   SELECT 1 FROM public.fea_registry_snapshots s WHERE s.id=fea_registry_entries.snapshot_id AND s.active));
COMMIT;
