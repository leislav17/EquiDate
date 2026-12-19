BEGIN;

-- Existing authenticated grants include SELECT/INSERT/UPDATE only. Extend just
-- this catalog's row policy to users authorized to edit the padrón.
ALTER POLICY equidate_club_catalog_admin ON public.equidate_club_catalog
 USING ((SELECT public.equidate_can_edit_roster()))
 WITH CHECK ((SELECT public.equidate_can_edit_roster()));

COMMIT;
