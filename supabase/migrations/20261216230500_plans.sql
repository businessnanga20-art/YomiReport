-- =============================================================================
-- YomiReport — 006 · Formules (section 11.1)
-- Valeurs modifiables ensuite depuis /admin. Prix « à définir » : null.
-- =============================================================================

insert into public.plans (code, name, limits, price_monthly, price_quarterly, price_yearly, currency, sort_order)
values
  ('gratuit', 'Gratuit', jsonb_build_object(
     'trial_days', 14,
     'users', 1,
     'files_per_month', 5,
     'max_rows_per_file', 10000,
     'max_file_mb', 50,
     'ai_questions_per_month', 20,
     'storage_bytes', 200 * 1024 * 1024::bigint,
     'kobo', false,
     'script_export', false,
     'custom_logo', false),
   0, 0, 0, 'GNF', 1),
  ('pro', 'Pro', jsonb_build_object(
     'users', 3,
     'files_per_month', 50,
     'max_rows_per_file', 200000,
     'max_file_mb', 50,
     'ai_questions_per_month', 300,
     'storage_bytes', 5 * 1024 * 1024 * 1024::bigint,
     'kobo', true,
     'script_export', true,
     'custom_logo', true),
   null, null, null, 'GNF', 2),
  ('equipe', 'Équipe', jsonb_build_object(
     'users', 10,
     'files_per_month', 200,
     'max_rows_per_file', 500000,
     'max_file_mb', 50,
     'ai_questions_per_month', 1500,
     'storage_bytes', 25 * 1024 * 1024 * 1024::bigint,
     'kobo', true,
     'script_export', true,
     'custom_logo', true),
   null, null, null, 'GNF', 3)
on conflict (code) do nothing;
