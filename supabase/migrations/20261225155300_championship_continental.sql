BEGIN;
ALTER TABLE public.championship_results DROP CONSTRAINT championship_results_scoring_mode_check,
 DROP CONSTRAINT championship_initial_participants_required,
 ADD CONSTRAINT championship_results_scoring_mode_check CHECK(scoring_mode IN ('base100','participants','penalties','world_cup','continental')),
 ADD CONSTRAINT championship_initial_participants_required CHECK(scoring_mode IS NULL OR scoring_mode NOT IN ('participants','world_cup','continental') OR initial_participants IS NOT NULL),
 ADD COLUMN continental_marks jsonb NOT NULL DEFAULT '{}'::jsonb
 CHECK(jsonb_typeof(continental_marks)='object' AND octet_length(continental_marks::text)<1000000);
GRANT INSERT(continental_marks),UPDATE(continental_marks) ON public.championship_results TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
