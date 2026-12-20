// Applique toutes les migrations sur un Postgres embarqué (PGlite) puis exécute
// les tests de sécurité. Usage : pnpm --dir supabase test
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { PGlite } from "@electric-sql/pglite"

const here = dirname(fileURLToPath(import.meta.url))
const migrationsDir = join(here, "..", "migrations")

const db = new PGlite()
const run = async (label, sql) => {
  try {
    await db.exec(sql)
  } catch (error) {
    console.error(`\n✖ Échec : ${label}\n  ${error.message}`)
    process.exit(1)
  }
}

await run("environnement Supabase simulé", readFileSync(join(here, "supabase-stubs.sql"), "utf8"))

const migrations = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()
for (const file of migrations) {
  await run(file, readFileSync(join(migrationsDir, file), "utf8"))
  console.log(`✓ migration ${file}`)
}

// Le seed doit s'exécuter sans erreur (mot de passe factice, base jetable).
await run("seed.sql", `set yomi.seed_password = 'mot-de-passe-local-jetable';\n` +
  readFileSync(join(here, "..", "seed.sql"), "utf8"))
const seeded = await db.query(`
  select (select count(*) from public.plans)::int as plans,
         (select count(*) from public.profiles)::int as profiles,
         (select count(*) from public.memberships)::int as memberships,
         (select count(*) from public.profiles where is_super_admin)::int as super_admins`)
console.log(`✓ seed : ${JSON.stringify(seeded.rows[0])}`)

await run("chargement des tests", readFileSync(join(here, "security.test.sql"), "utf8"))
const { rows } = await db.query("select * from pg_temp.run_security_tests()")

console.log("")
let failed = 0
for (const row of rows) {
  if (!row.ok) failed++
  const mark = row.ok ? "\x1b[32m✓\x1b[0m" : "\x1b[31m✖\x1b[0m"
  console.log(`${mark} ${row.test}${row.ok ? "" : `\n    → ${row.detail}`}`)
}
console.log(`\n${rows.length - failed} / ${rows.length} tests réussis`)
await db.close()
process.exit(failed === 0 ? 0 : 1)
