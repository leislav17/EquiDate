BEGIN;
ALTER TABLE public.championship_point_rules
  DROP CONSTRAINT championship_point_rules_final_multiplier_check,
  ALTER COLUMN final_multiplier TYPE numeric(4,2),
  ADD CONSTRAINT championship_point_rules_final_multiplier_check CHECK (final_multiplier IN (1,1.25,1.5));
NOTIFY pgrst, 'reload schema';
COMMIT;
