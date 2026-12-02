-- Nutrition per serving (the food diary on the home screen). Estimates, like kcal: the app shows them with an asterisk.
ALTER TABLE kitchen.recipe
  ADD COLUMN protein_g numeric(6,1) CHECK (protein_g >= 0),
  ADD COLUMN carbs_g   numeric(6,1) CHECK (carbs_g >= 0),
  ADD COLUMN fat_g     numeric(6,1) CHECK (fat_g >= 0);

-- The diary reads completed sessions of one person by finish time.
CREATE INDEX cooking_session_finished ON kitchen.cooking_session (account_id, finished_at) WHERE status = 'completed';
