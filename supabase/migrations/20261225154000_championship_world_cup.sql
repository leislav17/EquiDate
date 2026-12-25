BEGIN;
ALTER TABLE public.championship_results DROP CONSTRAINT championship_results_scoring_mode_check,
 DROP CONSTRAINT championship_initial_participants_required,
 ADD CONSTRAINT championship_results_scoring_mode_check CHECK(scoring_mode IN ('base100','participants','penalties','world_cup')),
 ADD CONSTRAINT championship_initial_participants_required CHECK(scoring_mode IS NULL OR scoring_mode NOT IN ('participants','world_cup') OR initial_participants IS NOT NULL),
 ADD COLUMN world_cup_marks jsonb NOT NULL DEFAULT '{}'::jsonb
 CHECK(jsonb_typeof(world_cup_marks)='object' AND octet_length(world_cup_marks::text)<1000000);
GRANT INSERT(world_cup_marks),UPDATE(world_cup_marks) ON public.championship_results TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
