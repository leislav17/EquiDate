BEGIN;
CREATE OR REPLACE FUNCTION public.equidate_validate_start_entries()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE item jsonb; positions integer[] := '{}'; pairs text[] := '{}'; pos integer; pair text; label text; labels text[] := '{}';
BEGIN
  FOR item IN SELECT value FROM jsonb_array_elements(NEW.entries) LOOP
    IF jsonb_typeof(item) <> 'object' OR jsonb_typeof(item->'position') IS DISTINCT FROM 'number'
       OR (item->>'position') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'Orden inválido';
    END IF;
    pos := (item->>'position')::integer;
    IF pos < 1 OR pos = ANY(positions) THEN RAISE EXCEPTION 'Orden repetido o inválido'; END IF;
    label := coalesce(item->>'entry_label',pos::text);
    IF (item ? 'entry_label' AND jsonb_typeof(item->'entry_label') IS DISTINCT FROM 'string')
       OR label !~ '^([A-Z]|[1-9][0-9]{0,9}( bis)?)$'
       OR (CASE WHEN label ~ '^[1-9][0-9]{0,9}( bis)?$' THEN regexp_replace(label,' bis$','')::bigint > 2147483647 ELSE false END)
       OR label = ANY(labels) THEN
      RAISE EXCEPTION 'Orden visible inválido o repetido. Usá una letra, un número o un bis.';
    END IF;
    labels:=array_append(labels,label);
    IF jsonb_typeof(item->'rider') IS DISTINCT FROM 'string'
       OR jsonb_typeof(item->'horse') IS DISTINCT FROM 'string'
       OR length(trim(item->>'rider')) NOT BETWEEN 1 AND 300
       OR length(trim(item->>'horse')) > 300
       OR (item ? 'club' AND jsonb_typeof(item->'club') NOT IN ('string', 'null'))
       OR length(coalesce(item->>'club','')) > 300 THEN
      RAISE EXCEPTION 'Jinete, caballo o club inválido';
    END IF;
    IF item ? 'scheduledTime' AND (
      jsonb_typeof(item->'scheduledTime') IS DISTINCT FROM 'string'
      OR (item->>'scheduledTime') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    ) THEN
      RAISE EXCEPTION 'Horario de binomio inválido. Usá HH:mm.';
    END IF;
    pair := lower(regexp_replace(trim(item->>'rider'), '\s+', ' ', 'g')) || chr(31)
      || lower(regexp_replace(trim(item->>'horse'), '\s+', ' ', 'g'));
    IF length(trim(item->>'horse')) > 0 AND pair = ANY(pairs)
       AND NOT EXISTS (
         SELECT 1 FROM public.competition_classes c
         WHERE c.id = NEW.class_id AND c.name ~* '\mpasadas\M'
       ) THEN RAISE EXCEPTION 'Binomio duplicado'; END IF;
    positions := array_append(positions, pos); pairs := array_append(pairs, pair);
  END LOOP;
  -- Internal positions must follow the official printed order in mixed lists.
  -- Existing numeric-only lists retain their IDs. No old version is rewritten.
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.entries) x WHERE x ? 'entry_label') AND EXISTS (
    SELECT 1 FROM (
      SELECT a.pos,lag(a.pos) OVER (
        ORDER BY CASE WHEN a.label ~ '^[A-Z]$' THEN 0 ELSE 1 END,
          CASE WHEN a.label ~ '^[A-Z]$' THEN ascii(a.label)::bigint ELSE regexp_replace(a.label,' bis$','')::bigint END,
          CASE WHEN a.label LIKE '% bis' THEN 1 ELSE 0 END
      ) AS preceding_pos
      FROM (SELECT (x->>'position')::int pos,coalesce(x->>'entry_label',x->>'position') label
            FROM jsonb_array_elements(NEW.entries) x) a
    ) ordered WHERE ordered.pos<=ordered.preceding_pos
  ) THEN RAISE EXCEPTION 'El orden de las etiquetas no coincide con las posiciones internas'; END IF;
  -- Canonical order is independent of PDF extraction order.
  SELECT coalesce(jsonb_agg(value ORDER BY (value->>'position')::integer), '[]'::jsonb)
    INTO NEW.entries FROM jsonb_array_elements(NEW.entries);
  RETURN NEW;
END $function$;
NOTIFY pgrst,'reload schema';
COMMIT;
