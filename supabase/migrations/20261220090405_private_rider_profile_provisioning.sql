BEGIN;

-- Absorbed rider links must not inherit access to the surviving rider.
CREATE OR REPLACE FUNCTION equidate_rider_private.authorized_profile(slug text, session_token text)
RETURNS bigint LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT p.rider_profile
  FROM equidate_rider_private.profiles p
  JOIN equidate_rider_private.sessions s ON s.profile_id=p.id
  JOIN public.equidate_roster_profiles r ON r.number=p.rider_profile
    AND r.kind='rider' AND r.merged_into IS NULL
  WHERE p.slug=$1 AND p.enabled AND s.expires_at>statement_timestamp()
  AND length($2)=64 AND $2 ~ '^[0-9a-f]{64}$'
  AND s.token_hash=extensions.digest($2,'sha256')
$$;

CREATE OR REPLACE FUNCTION equidate_rider_private.unlock(profile_slug text, access_password text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p equidate_rider_private.profiles; t timestamptz; clear_token text;
BEGIN
  IF profile_slug IS NULL OR length(profile_slug)>100 OR access_password IS NULL
     OR octet_length(access_password) NOT BETWEEN 1 AND 72 THEN
    RETURN '{"authorized":false}'::jsonb;
  END IF;
  SELECT pr.* INTO p
  FROM equidate_rider_private.profiles pr
  JOIN public.equidate_roster_profiles r ON r.number=pr.rider_profile
    AND r.kind='rider' AND r.merged_into IS NULL
  WHERE pr.slug=profile_slug FOR UPDATE OF pr;
  IF NOT FOUND OR NOT p.enabled THEN RETURN '{"authorized":false}'::jsonb; END IF;
  t:=clock_timestamp();
  IF p.attempt_until<=t THEN p.attempt_until:=t+interval '5 minutes'; p.attempts:=0; END IF;
  IF p.attempts>=8 THEN RETURN '{"authorized":false}'::jsonb; END IF;
  UPDATE equidate_rider_private.profiles SET attempts=p.attempts+1, attempt_until=p.attempt_until WHERE id=p.id;
  IF extensions.crypt(access_password,p.password_hash) IS DISTINCT FROM p.password_hash THEN RETURN '{"authorized":false}'::jsonb; END IF;
  DELETE FROM equidate_rider_private.sessions WHERE profile_id=p.id AND expires_at<=t;
  DELETE FROM equidate_rider_private.sessions s
    WHERE s.token_hash IN (SELECT token_hash FROM equidate_rider_private.sessions
      WHERE profile_id=p.id ORDER BY issued_at DESC OFFSET 31);
  clear_token:=encode(extensions.gen_random_bytes(32),'hex');
  INSERT INTO equidate_rider_private.sessions(token_hash,profile_id,expires_at)
    VALUES(extensions.digest(clear_token,'sha256'),p.id,t+interval '8 hours');
  RETURN jsonb_build_object('authorized',true,'token',clear_token);
END $$;

CREATE FUNCTION equidate_rider_private.manage_rider(rider_number bigint, action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rider_name text; profile_slug text; profile_enabled boolean; result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.equidate_is_admin(),false) THEN
    RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501';
  END IF;
  IF action IS NULL OR action NOT IN ('status','create','rotate','disable') THEN
    RAISE EXCEPTION 'Operación inválida' USING ERRCODE='22023';
  END IF;

  SELECT r.name INTO rider_name FROM public.equidate_roster_profiles r
  WHERE r.number=rider_number AND r.kind='rider' AND r.merged_into IS NULL
  FOR SHARE;
  IF NOT FOUND THEN
    IF action='status' THEN RETURN '{"exists":false,"enabled":false}'::jsonb; END IF;
    RAISE EXCEPTION 'La ficha activa del jinete no existe' USING ERRCODE='22023';
  END IF;

  IF action='create' THEN
    INSERT INTO equidate_rider_private.profiles(slug,rider_profile)
    VALUES (coalesce(nullif(rtrim(left(trim(BOTH '-' FROM
      regexp_replace(translate(lower(normalize(coalesce(rider_name,''),NFC)),
        'áéíóúüñ','aeiouun'),'[^a-z0-9]+','-','g')),75),'-'),''),'jinete')
      || '-' || rider_number::text, rider_number)
    ON CONFLICT (rider_profile) DO NOTHING;
  END IF;

  SELECT p.slug,p.enabled INTO profile_slug,profile_enabled
  FROM equidate_rider_private.profiles p WHERE p.rider_profile=rider_number;
  IF NOT FOUND THEN
    IF action='status' THEN RETURN '{"exists":false,"enabled":false}'::jsonb; END IF;
    RAISE EXCEPTION 'Perfil no configurado' USING ERRCODE='22023';
  END IF;

  IF action IN ('rotate','disable') THEN
    result:=equidate_rider_private.admin(profile_slug,action)-'configured';
  ELSE
    result:=jsonb_build_object('enabled',profile_enabled);
  END IF;
  RETURN result||jsonb_build_object('exists',true,'slug',profile_slug);
END $$;

CREATE FUNCTION public.equidate_private_profile_manage_rider(rider_number bigint, action text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT equidate_rider_private.manage_rider(rider_number,action)
$$;
REVOKE ALL ON FUNCTION equidate_rider_private.manage_rider(bigint,text),
 public.equidate_private_profile_manage_rider(bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION equidate_rider_private.manage_rider(bigint,text),
 public.equidate_private_profile_manage_rider(bigint,text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
