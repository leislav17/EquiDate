BEGIN;
-- A roster editor is not an administrator or an external contest operator.
-- Check the authoritative auth record for prompt revocation and account bans.
CREATE FUNCTION public.equidate_can_edit_roster() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(public.equidate_is_admin(),false) OR EXISTS (
  SELECT 1 FROM auth.users u WHERE u.id=auth.uid()
    AND u.raw_app_meta_data->>'equidate_roster_editor'='true'
    AND u.raw_app_meta_data->>'equidate_external' IS DISTINCT FROM 'true'
    AND (u.banned_until IS NULL OR u.banned_until<=now())
 )
$$;
REVOKE ALL ON FUNCTION public.equidate_can_edit_roster() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_can_edit_roster() TO authenticated;
ALTER POLICY roster_read ON public.equidate_roster_profiles USING ((SELECT public.equidate_can_edit_roster()));
ALTER POLICY roster_seed ON public.equidate_roster_profiles
 WITH CHECK (merged_into IS NULL AND NOT edited AND (
   (SELECT public.equidate_is_admin()) OR
   ((SELECT public.equidate_can_edit_roster()) AND source_key ~ '^local:[0-9a-f-]{36}$')
 ));
CREATE OR REPLACE FUNCTION public.equidate_roster_edit(profile_number bigint, expected_revision uuid, proposed jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT coalesce(public.equidate_can_edit_roster(),false) THEN RAISE EXCEPTION 'Sin permiso para editar el padrón' USING ERRCODE='42501'; END IF;
  UPDATE public.equidate_roster_profiles SET
    name=CASE WHEN proposed?'name' THEN btrim(proposed->>'name') ELSE name END,
    club=CASE WHEN proposed?'club' THEN nullif(btrim(proposed->>'club'),'') ELSE club END,
    category=CASE WHEN proposed?'category' THEN nullif(btrim(proposed->>'category'),'') ELSE category END,
    edited=true,revision=gen_random_uuid()
  WHERE number=profile_number AND revision=expected_revision AND merged_into IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'La ficha cambió. Volvé a abrirla.' USING ERRCODE='40001'; END IF;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
