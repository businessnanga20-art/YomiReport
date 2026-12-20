import { timingSafeEqual } from "node:crypto"
import { type NextRequest, NextResponse } from "next/server"

import { listExpiredRawFiles } from "@/lib/org-data"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Tâche planifiée (une fois par jour) : suppression automatique des fichiers
 * bruts envoyés dont l'âge dépasse la durée de conservation de leur organisation
 * (Réglages > Conservation des données, 90 jours par défaut).
 *
 * Seuls les fichiers d'origine ({org}/{jeu}/brut/…) sont effacés. Les versions
 * Parquet (dont la version courante utilisée par le projet), les options de
 * lecture (meta.json), les audits, indicateurs et rapports sont conservés.
 * Chaque suppression est inscrite au journal d'activité de l'organisation.
 *
 * Sécurité : même secret partagé CRON_SECRET que les rappels d'abonnement.
 */
function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16) return false
  const header = request.headers.get("authorization")
  const given = header?.startsWith("Bearer ") ? header.slice(7) : request.headers.get("x-cron-secret")
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

export const maxDuration = 300

const BATCH = 500
const MAX_BATCHES = 20
const TIME_BUDGET_MS = 240_000

async function run(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ ok: false, message: "Accès refusé." }, { status: 401 })
  }

  const admin = createAdminClient()
  const started = Date.now()
  let deleted = 0
  let failed = 0
  let bytes = 0
  const organizations = new Set<string>()

  for (let batch = 0; batch < MAX_BATCHES && Date.now() - started < TIME_BUDGET_MS; batch++) {
    let files
    try {
      files = await listExpiredRawFiles(BATCH)
    } catch (e) {
      return NextResponse.json(
        { ok: false, message: e instanceof Error ? e.message : "Lecture impossible.", deleted },
        { status: 500 }
      )
    }
    if (files.length === 0) break

    // Regroupement par organisation : un appel de suppression et une entrée de journal par lot.
    const byOrg = new Map<string, typeof files>()
    for (const f of files) {
      if (!f.object_name.startsWith(`${f.organization_id}/`)) continue
      byOrg.set(f.organization_id, [...(byOrg.get(f.organization_id) ?? []), f])
    }

    let progress = 0
    for (const [orgId, orgFiles] of byOrg) {
      for (let i = 0; i < orgFiles.length; i += 100) {
        const chunk = orgFiles.slice(i, i + 100)
        const { error } = await admin.storage.from("datasets").remove(chunk.map((f) => f.object_name))
        if (error) {
          failed += chunk.length
          continue
        }
        const done = chunk
        progress += done.length
        deleted += done.length
        organizations.add(orgId)
        const size = done.reduce((sum, f) => sum + Number(f.size_bytes ?? 0), 0)
        bytes += size

        await admin.from("activity_log").insert({
          organization_id: orgId,
          user_id: null,
          action: "retention.raw_files_deleted",
          entity: "datasets",
          details: {
            fichiers: done.length,
            octets: size,
            jeux_de_donnees: [...new Set(done.map((f) => f.dataset_id).filter(Boolean))],
            motif: "Durée de conservation des fichiers bruts dépassée",
          },
        })
      }
    }
    // Rien n'a pu être supprimé dans ce lot : inutile de relire la même liste.
    if (progress === 0 || files.length < BATCH) break
  }

  return NextResponse.json({ ok: true, deleted, failed, bytes, organizations: organizations.size })
}

export const GET = run
export const POST = run
