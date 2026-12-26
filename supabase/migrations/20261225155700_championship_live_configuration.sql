BEGIN;
ALTER TABLE public.championship_results
 ADD COLUMN live_enabled boolean NOT NULL DEFAULT false,
 ADD COLUMN final_multiplier numeric(4,2) NOT NULL DEFAULT 1 CHECK(final_multiplier IN (1,1.25,1.5)),
 ADD COLUMN stage_tie_policy text NOT NULL DEFAULT 'shared' CHECK(stage_tie_policy IN ('shared','average','pending')),
 ADD COLUMN discard_count integer NOT NULL DEFAULT 0 CHECK(discard_count BETWEEN 0 AND 10),
 ADD COLUMN final_mandatory boolean NOT NULL DEFAULT true,
 ADD COLUMN minimum_participants integer NOT NULL DEFAULT 1 CHECK(minimum_participants BETWEEN 1 AND 1000),
 ADD COLUMN combine_categories boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT live_championship_configuration_check CHECK(NOT live_enabled OR (
  scoring_mode IS NOT NULL AND scoring_mode IN ('base100','participants')
  AND cardinality(linked_class_ids) BETWEEN 2 AND 12
  AND discard_count < cardinality(linked_class_ids) - CASE WHEN final_mandatory THEN 1 ELSE 0 END
 ));
GRANT INSERT(live_enabled,final_multiplier,stage_tie_policy,discard_count,final_mandatory,minimum_participants,combine_categories),
 UPDATE(live_enabled,final_multiplier,stage_tie_policy,discard_count,final_mandatory,minimum_participants,combine_categories)
 ON public.championship_results TO authenticated;

-- Public configuration contains only the rules and class identifiers, never draft result rows.
CREATE FUNCTION public.equidate_live_championships(p_event_id uuid)
RETURNS TABLE(id uuid,title text,category text,linked_class_ids uuid[],scoring_mode text,initial_participants integer,final_multiplier numeric,stage_tie_policy text,discard_count integer,final_mandatory boolean,minimum_participants integer,combine_categories boolean,tie_break_rule text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT c.id,c.title,c.category,c.linked_class_ids,c.scoring_mode,c.initial_participants,c.final_multiplier,c.stage_tie_policy,c.discard_count,c.final_mandatory,c.minimum_participants,c.combine_categories,c.tie_break_rule
 FROM public.championship_results c JOIN public.events e ON e.id=c.event_id
 WHERE c.event_id=p_event_id AND e.status='published' AND c.live_enabled
 ORDER BY c.title,c.id
 $$;
REVOKE ALL ON FUNCTION public.equidate_live_championships(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.equidate_live_championships(uuid) TO anon,authenticated;

-- Transfer the existing Copa de Verano setup to the same editor used for all events.
-- Only real class identifiers are used; no trial marks or results are inserted.
WITH series(title,numbers,combined) AS (VALUES
 ('0,40 m',ARRAY['10','19','34','42'],false),('0,60 m',ARRAY['1','20','25','35'],false),
 ('0,70 m',ARRAY['2','11','26','36'],false),('0,80 m',ARRAY['12','21','27','43'],false),
 ('0,90 m · Escuela',ARRAY['13','22','28','44'],false),('0,90 m · Tercera y Amateur',ARRAY['3','23','37','45'],false),
 ('1,00 m',ARRAY['4','14','29','46'],false),('1,10 m',ARRAY['5','15','30','38'],false),
 ('1,20 m',ARRAY['7','16','31','47'],false),('ECN0',ARRAY['12CN','21CN','27CN','43CN'],true),
 ('ECN1',ARRAY['4CN','14CN','29CN','46CN'],true),('ECN2',ARRAY['5CN','15CN','30CN','38CN'],true),
 ('ECN3',ARRAY['7CN','16CN','31CN','47CN'],true),('Amateurs HBC',ARRAY['6','17','33','39'],false),
 ('Silver Tour',ARRAY['8','18','32','40'],false),('Gold Tour',ARRAY['9','24','41','48'],false)
), grouped AS (
 SELECT e.id AS event_id,s.title,s.combined,array_agg(c.id ORDER BY n.ord) AS ids
 FROM public.events e CROSS JOIN series s CROSS JOIN LATERAL unnest(s.numbers) WITH ORDINALITY AS n(number,ord)
 JOIN public.competition_classes c ON c.number=n.number
 WHERE e.slug='copa-de-verano-2027' AND c.event_id=e.id
 GROUP BY e.id,s.title,s.combined HAVING count(*)=4
)
INSERT INTO public.championship_results(event_id,title,category,scoring_mode,tie_break_rule,linked_class_ids,live_enabled,final_multiplier,stage_tie_policy,discard_count,final_mandatory,minimum_participants,combine_categories)
SELECT g.event_id,g.title,CASE WHEN g.combined THEN g.title ELSE 'Todas' END,'base100','last_result',g.ids,true,coalesce(r.final_multiplier,1),coalesce(r.tie_policy,'shared'),1,true,5,g.combined
FROM grouped g LEFT JOIN public.championship_point_rules r ON r.event_id=g.event_id
WHERE NOT EXISTS(SELECT 1 FROM public.championship_results c WHERE c.event_id=g.event_id AND c.title=g.title AND c.linked_class_ids=g.ids);
NOTIFY pgrst, 'reload schema';
COMMIT;
