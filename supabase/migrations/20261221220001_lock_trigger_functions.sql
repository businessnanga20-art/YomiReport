-- Fonctions de déclencheur : jamais exécutables directement par un utilisateur.
-- (Selon les droits par défaut du projet Supabase, « authenticated » pouvait en hériter.)
revoke execute on function
  public.handle_new_user(),
  public.ensure_org_keeps_admin()
from public, anon, authenticated;
