BEGIN;

-- Name lookup is kept inside the same password boundary as per-profile login.
-- No endpoint lists profiles or returns a slug before password verification.
CREATE OR REPLACE FUNCTION public.equidate_private_profile_unlock_by_name(rider_name text, access_password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $$
DECLARE
  name_key text;
  target_slug text;
  candidate_count integer;
  result jsonb;
  denied constant jsonb := '{"authorized":false}'::jsonb;
BEGIN
  IF rider_name IS NULL OR char_length(rider_name) NOT BETWEEN 3 AND 160
     OR access_password IS NULL OR octet_length(access_password) NOT BETWEEN 1 AND 72 THEN
    RETURN denied;
  END IF;
  name_key := btrim(regexp_replace(translate(lower(normalize(rider_name,NFC)),
    'áéíóúüñ','aeiouun'), '[^a-z0-9]+', ' ', 'g'));
  IF name_key !~ '^[a-z]+ [a-z][a-z ]*$' THEN RETURN denied; END IF;

  WITH names AS (
    SELECT p.slug, btrim(regexp_replace(translate(lower(normalize(r.name,NFC)),
      'áéíóúüñ','aeiouun'), '[^a-z0-9]+', ' ', 'g')) AS full_name
    FROM equidate_rider_private.profiles p
    JOIN public.equidate_roster_profiles r ON r.number=p.rider_profile
    WHERE p.enabled AND r.kind='rider' AND r.merged_into IS NULL
  ), matched AS (
    SELECT slug, CASE WHEN full_name=name_key THEN 0 ELSE 1 END AS priority
    FROM names
    WHERE full_name=name_key OR regexp_replace(full_name,'^([^ ]+) .+ ([^ ]+)$','\1 \2')=name_key
  )
  SELECT min(slug),count(*) INTO target_slug,candidate_count
  FROM matched WHERE priority=(SELECT min(priority) FROM matched);
  IF candidate_count<>1 THEN RETURN denied; END IF;
  result:=equidate_rider_private.unlock(target_slug,access_password);
  IF result->>'authorized' IS DISTINCT FROM 'true' OR result->>'token' IS NULL THEN RETURN denied; END IF;
  RETURN result||jsonb_build_object('slug',target_slug);
END $$;

REVOKE ALL ON FUNCTION public.equidate_private_profile_unlock_by_name(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.equidate_private_profile_unlock_by_name(text,text) TO anon,authenticated;
COMMIT;
