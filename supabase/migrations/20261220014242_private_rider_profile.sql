BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace
    WHERE e.extname='pgcrypto' AND n.nspname='extensions'
  ) THEN RAISE EXCEPTION 'pgcrypto must be in the Supabase extensions schema'; END IF;
END $$;

CREATE SCHEMA equidate_rider_private;
REVOKE ALL ON SCHEMA equidate_rider_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA equidate_rider_private TO anon, authenticated;
CREATE TABLE equidate_rider_private.profiles (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug)<=100),
  rider_profile bigint NOT NULL UNIQUE REFERENCES public.equidate_roster_profiles(number) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  password_hash text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 8),
  attempt_until timestamptz NOT NULL DEFAULT '-infinity',
  CHECK (enabled = (password_hash IS NOT NULL))
);
CREATE TABLE equidate_rider_private.sessions (
  token_hash bytea PRIMARY KEY,
  profile_id bigint NOT NULL REFERENCES equidate_rider_private.profiles(id) ON DELETE CASCADE,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX private_rider_sessions_profile_idx ON equidate_rider_private.sessions(profile_id,issued_at DESC);
ALTER TABLE equidate_rider_private.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE equidate_rider_private.sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA equidate_rider_private FROM PUBLIC,anon,authenticated;

INSERT INTO equidate_rider_private.profiles(slug,rider_profile)
SELECT 'matias-albarracin',number
FROM public.equidate_roster_profiles
WHERE number=843 AND kind='rider' AND merged_into IS NULL
AND equidate_private.import_roster_key(name)='MATIAS ALBARRACIN';

CREATE FUNCTION equidate_rider_private.authorized_profile(slug text, session_token text)
RETURNS bigint LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT equidate_private.import_roster_root(p.rider_profile,'rider')
  FROM equidate_rider_private.profiles p
  JOIN equidate_rider_private.sessions s ON s.profile_id=p.id
  WHERE p.slug=$1 AND p.enabled AND s.expires_at>statement_timestamp()
  AND length($2)=64 AND $2 ~ '^[0-9a-f]{64}$'
  AND s.token_hash=extensions.digest($2,'sha256')
$$;

CREATE FUNCTION equidate_rider_private.unlock(profile_slug text, access_password text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p equidate_rider_private.profiles; t timestamptz; clear_token text;
BEGIN
  IF profile_slug IS NULL OR length(profile_slug)>100 OR access_password IS NULL
     OR octet_length(access_password) NOT BETWEEN 1 AND 72 THEN
    RETURN '{"authorized":false}'::jsonb;
  END IF;
  SELECT * INTO p FROM equidate_rider_private.profiles WHERE slug=profile_slug FOR UPDATE;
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

CREATE FUNCTION equidate_rider_private.lock(profile_slug text, session_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF length(session_token)=64 AND session_token ~ '^[0-9a-f]{64}$' THEN
    DELETE FROM equidate_rider_private.sessions s USING equidate_rider_private.profiles p
      WHERE p.id=s.profile_id AND p.slug=profile_slug AND s.token_hash=extensions.digest(session_token,'sha256');
  END IF;
  RETURN jsonb_build_object('authorized',false);
END $$;

CREATE FUNCTION equidate_rider_private.admin(profile_slug text, action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p equidate_rider_private.profiles; fresh_password text;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.equidate_is_admin(),false) THEN
    RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501';
  END IF;
  IF action IS NULL OR action NOT IN ('status','rotate','disable') THEN
    RAISE EXCEPTION 'Operación inválida' USING ERRCODE='22023';
  END IF;
  IF action='status' THEN
    SELECT * INTO p FROM equidate_rider_private.profiles WHERE slug=profile_slug;
    RETURN jsonb_build_object('enabled',coalesce(p.enabled,false),'configured',p.id IS NOT NULL);
  END IF;
  SELECT * INTO p FROM equidate_rider_private.profiles WHERE slug=profile_slug FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Perfil no configurado' USING ERRCODE='22023'; END IF;
  DELETE FROM equidate_rider_private.sessions WHERE profile_id=p.id;
  IF action='disable' THEN
    UPDATE equidate_rider_private.profiles SET enabled=false,password_hash=NULL,attempts=0,attempt_until='-infinity' WHERE id=p.id;
    RETURN '{"enabled":false,"configured":true}'::jsonb;
  END IF;
  fresh_password:=encode(extensions.gen_random_bytes(16),'hex');
  UPDATE equidate_rider_private.profiles
     SET enabled=true,password_hash=extensions.crypt(fresh_password,extensions.gen_salt('bf',10)),attempts=0,attempt_until='-infinity'
   WHERE id=p.id;
  RETURN jsonb_build_object('enabled',true,'configured',true,'password',fresh_password);
END $$;

CREATE FUNCTION public.equidate_private_profile_unlock(profile_slug text, access_password text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT equidate_rider_private.unlock(profile_slug,access_password)
$$;
CREATE FUNCTION public.equidate_private_profile_lock(profile_slug text, session_token text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT equidate_rider_private.lock(profile_slug,session_token)
$$;
CREATE FUNCTION public.equidate_private_profile_admin(profile_slug text, action text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT equidate_rider_private.admin(profile_slug,action)
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA equidate_rider_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.equidate_private_profile_unlock(text,text),
 public.equidate_private_profile_lock(text,text),public.equidate_private_profile_admin(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION equidate_rider_private.unlock(text,text),equidate_rider_private.lock(text,text),
 public.equidate_private_profile_unlock(text,text),public.equidate_private_profile_lock(text,text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION equidate_rider_private.admin(text,text),public.equidate_private_profile_admin(text,text) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- Protected rider dashboard data

CREATE FUNCTION equidate_rider_private.profile_data(profile_slug text, session_token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE rider_root bigint; payload jsonb;
BEGIN
  rider_root := equidate_rider_private.authorized_profile(profile_slug,session_token);
  IF rider_root IS NULL THEN RETURN NULL; END IF;

  WITH RECURSIVE family AS (
    SELECT p.number FROM public.equidate_roster_profiles p
    WHERE p.number=rider_root AND p.kind='rider' AND p.merged_into IS NULL
    UNION
    SELECT p.number FROM family f JOIN public.equidate_roster_profiles p ON p.merged_into=f.number AND p.kind='rider'
  ), links AS (
    SELECT i.source,i.version_id,i.position
    FROM family f JOIN equidate_private.roster_publication_identity i ON i.profile=f.number AND i.kind='rider'
    WHERE i.source='result' OR (i.source='start' AND NOT EXISTS (
      SELECT 1 FROM public.equidate_start_roster_links o WHERE o.version_id=i.version_id AND o.position=i.position AND o.kind='rider'
    ))
    UNION
    SELECT 'start',o.version_id,o.position FROM family f JOIN public.equidate_start_roster_links o ON o.profile=f.number AND o.kind='rider'
  ), sources AS MATERIALIZED (
    SELECT l.source,l.position,c.id,c.sort_order,c.number,c.event_date,c.name class_name,
           c.start_time,c.is_approximate,c.is_continuous,a.name arena,e.name event,e.slug,e.id event_id,
           CASE l.source WHEN 'start' THEN sv.entries ELSE rv.entries END entries
    FROM links l JOIN equidate_private.import_roster_heads h ON (h.source,h.version_id)=(l.source,l.version_id)
    JOIN public.competition_classes c ON c.id=h.class_id
    JOIN public.events e ON e.id=c.event_id
    LEFT JOIN public.competition_arenas a ON a.id=c.arena_id AND a.event_id=e.id
    LEFT JOIN public.start_list_versions sv ON l.source='start' AND sv.id=l.version_id
    LEFT JOIN public.result_list_versions rv ON l.source='result' AND rv.id=l.version_id
    WHERE e.status='published' AND coalesce(e.discipline,'jumping') <> 'training'
      AND (l.source='result' OR (
        c.event_date >= (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
        AND NOT EXISTS (SELECT 1 FROM public.result_lists result WHERE result.class_id=c.id AND result.version_id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.class_id=c.id AND d.type='RESULT')
        AND NOT EXISTS (SELECT 1 FROM public.live_start_snapshots live WHERE live.class_id=c.id AND live.finished_at IS NOT NULL)
      ))
  ), resolved AS (
    SELECT s.*,x.row,
      CASE WHEN s.slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN '/'||s.slug ELSE '/'||s.event_id::text END event_path
    FROM sources s
    CROSS JOIN LATERAL (
      SELECT e.row FROM jsonb_array_elements(s.entries) e(row)
      WHERE e.row->>'position'=s.position::text LIMIT 1
    ) x
  ), upcoming AS (
    SELECT event_date,id,sort_order,position,jsonb_strip_nulls(jsonb_build_object(
      'date',to_char(event_date,'YYYY-MM-DD'),'event',event,'arena',coalesce(arena,''),'class_name',class_name,'class_number',number::text,
      'horse',row->>'horse','entry_number',coalesce(nullif(row->>'entry_label',''),position::text),
      'scheduled_time',CASE WHEN row->>'scheduledTime' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN row->>'scheduledTime'
                            WHEN start_time IS NOT NULL AND NOT coalesce(is_continuous,false) THEN left(start_time::text,5) END,
      'schedule_status',CASE WHEN row->>'scheduledTime' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN NULL WHEN start_time IS NOT NULL AND NOT coalesce(is_continuous,false)
                            THEN CASE WHEN is_approximate THEN 'estimated' ELSE 'official' END END,
      'path',event_path||'/start-list/'||id
    )) obj FROM resolved WHERE source='start'
    ORDER BY event_date,sort_order,id,position LIMIT 200
  ), results AS (
    SELECT event_date,id,sort_order,position,jsonb_build_object(
      'date',to_char(event_date,'YYYY-MM-DD'),'event',event,'arena',coalesce(arena,''),'class_name',class_name,'class_number',number::text,
      'horse',row->>'horse','rank',coalesce(nullif(row->>'rank',''),'—'),'path',event_path||'/results/'||id
    ) obj FROM resolved WHERE source='result'
    ORDER BY event_date DESC,sort_order DESC,id,position LIMIT 500
  )
  SELECT jsonb_build_object('name',p.name,
    'upcoming',coalesce((SELECT jsonb_agg(obj ORDER BY event_date,sort_order,id,position) FROM upcoming),'[]'::jsonb),
    'results',coalesce((SELECT jsonb_agg(obj ORDER BY event_date DESC,sort_order DESC,id,position) FROM results),'[]'::jsonb))
    INTO payload FROM public.equidate_roster_profiles p WHERE p.number=rider_root AND p.kind='rider' AND p.merged_into IS NULL;

  RETURN payload;
END $$;

CREATE FUNCTION public.equidate_private_profile_data(profile_slug text, session_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT equidate_rider_private.profile_data(profile_slug,session_token)
$$;

REVOKE ALL ON FUNCTION equidate_rider_private.profile_data(text,text),public.equidate_private_profile_data(text,text)
  FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA equidate_rider_private TO anon,authenticated;
GRANT EXECUTE ON FUNCTION equidate_rider_private.profile_data(text,text),public.equidate_private_profile_data(text,text) TO anon,authenticated;

COMMIT;
