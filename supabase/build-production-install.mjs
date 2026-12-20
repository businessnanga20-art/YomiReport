// Assemble toutes les migrations en un seul script pour l'éditeur SQL de Supabase.
// Usage : node supabase/build-production-install.mjs  →  supabase/production-install.sql
// Ne contient JAMAIS seed.sql (comptes de démonstration).
import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, "migrations")
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()

let out = `-- =============================================================================
-- YomiReport — Installation complète de la base de PRODUCTION
-- Généré automatiquement à partir de supabase/migrations (${files.length} migrations).
-- À coller en une fois dans Supabase → SQL Editor → Run, sur un projet VIDE.
-- Tout s'exécute dans une seule transaction : en cas d'erreur, rien n'est appliqué.
-- Ne contient aucun compte de démonstration.
-- =============================================================================

begin;

do $guard$ begin
  if to_regclass('public.organizations') is not null then
    raise exception 'YomiReport semble déjà installé sur cette base : installation annulée.';
  end if;
end $guard$;

`
for (const f of files) {
  out += `\n-- ---------------------------------------------------------------------------\n-- Migration ${f}\n-- ---------------------------------------------------------------------------\n`
  out += readFileSync(join(dir, f), "utf8").trimEnd() + "\n"
}

out += `
-- Historique des migrations (compatible avec « supabase db push » ensuite)
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  statements text[],
  name text
);
insert into supabase_migrations.schema_migrations (version, name) values
${files.map((f) => { const [v, ...n] = f.replace(/\.sql$/, "").split("_"); return `  ('${v}', '${n.join("_")}')` }).join(",\n")}
on conflict (version) do nothing;

commit;

select 'YomiReport installé : ' || count(*) || ' tables' as resultat
  from information_schema.tables where table_schema = 'public';
`
writeFileSync(join(here, "production-install.sql"), out)
console.log(`production-install.sql : ${files.length} migrations, ${(out.length / 1024).toFixed(0)} Ko`)
