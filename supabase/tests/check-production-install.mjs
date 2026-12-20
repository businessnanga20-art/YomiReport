// Vérifie que supabase/production-install.sql s'installe sur une base vierge,
// refuse une seconde installation, et que les tests de sécurité passent ensuite.
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { PGlite } from "@electric-sql/pglite"

const here = dirname(fileURLToPath(import.meta.url))
const db = new PGlite()
await db.exec(readFileSync(join(here, "supabase-stubs.sql"), "utf8"))
const install = readFileSync(join(here, "..", "production-install.sql"), "utf8")
await db.exec(install)
const info = await db.query(`select
  (select count(*) from information_schema.tables where table_schema='public')::int as tables,
  (select count(*) from public.plans)::int as plans,
  (select count(*) from storage.buckets)::int as buckets,
  (select count(*) from public.profiles)::int as profiles,
  (select count(*) from supabase_migrations.schema_migrations)::int as migrations`)
console.log("installation :", JSON.stringify(info.rows[0]))
try { await db.exec(install); console.error("✖ seconde installation non refusée"); process.exit(1) }
catch (e) { await db.exec("rollback").catch(() => {}); console.log("✓ seconde installation refusée :", e.message) }
await db.exec(readFileSync(join(here, "security.test.sql"), "utf8"))
const { rows } = await db.query("select * from pg_temp.run_security_tests()")
const failed = rows.filter((r) => !r.ok)
failed.forEach((r) => console.log("✖", r.test, r.detail))
console.log(`${rows.length - failed.length} / ${rows.length} tests de sécurité réussis`)
process.exit(failed.length ? 1 : 0)
