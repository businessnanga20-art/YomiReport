import { type NextRequest, NextResponse } from "next/server"

import { getAppContext } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { hasFeature } from "@/lib/limits"
import { roleLabel, typeLabel } from "@/lib/quality"
import { appliedChain } from "@/lib/quality-server"
import { createClient } from "@/lib/supabase/server"

const FORMATS = ["xlsx", "csv", "py", "r"] as const
type Format = (typeof FORMATS)[number]
const SEPARATORS: Record<string, string> = { ";": ";", ",": ",", tab: "\t", "\t": "\t" }

function safeBase(name: string) {
  const base = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\w\-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 80)
  return base || "donnees"
}

function attachment(filename: string, original: string) {
  return `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(original)}`
}

/** Export des données propres (xlsx, csv) ou du script de nettoyage (py, R). */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/donnees/[datasetId]/export">) {
  const { datasetId } = await params
  const ctx = await getAppContext()
  if (!ctx?.org || !ctx.role) return NextResponse.json({ error: "Connexion requise." }, { status: 401 })
  if (ctx.role === "viewer") return NextResponse.json({ error: "L'export est réservé aux analystes et administrateurs." }, { status: 403 })
  if (!/^[0-9a-f-]{36}$/i.test(datasetId)) return NextResponse.json({ error: "Jeu de données introuvable." }, { status: 404 })

  const format = request.nextUrl.searchParams.get("format") as Format | null
  if (!format || !FORMATS.includes(format)) return NextResponse.json({ error: "Format d'export inconnu." }, { status: 400 })
  const separator = SEPARATORS[request.nextUrl.searchParams.get("separator") ?? ";"] ?? ";"

  const supabase = await createClient()
  const { data: dataset } = await supabase
    .from("datasets")
    .select("id, name, current_version_id, source_file_name, sheet_name")
    .eq("id", datasetId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!dataset?.current_version_id) return NextResponse.json({ error: "Jeu de données introuvable." }, { status: 404 })
  const base = safeBase(dataset.name)

  try {
    if (format === "py" || format === "r") {
      if (!(await hasFeature(ctx.org.id, "script_export"))) {
        return NextResponse.json(
          {
            error:
              "L'export du script de nettoyage (Python ou R) n'est pas inclus dans votre formule. Passez à une formule supérieure depuis la page Abonnement.",
          },
          { status: 403 }
        )
      }
      const steps = await appliedChain(supabase, ctx.org.id, datasetId, dataset.current_version_id)
      let readOptions: Record<string, unknown> = { sheet: dataset.sheet_name }
      const { data: meta } = await supabase.storage.from("datasets").download(`${ctx.org.id}/${datasetId}/brut/meta.json`)
      if (meta) {
        try {
          const m = JSON.parse(await meta.text()) as {
            source_format?: string
            sheet_name?: string | null
            header_row?: number | null
            encoding?: string | null
            delimiter?: string | null
          }
          readOptions = {
            format: m.source_format ?? undefined,
            sheet: m.sheet_name ?? dataset.sheet_name,
            header_row: m.header_row ?? 0,
            encoding: m.encoding ?? undefined,
            delimiter: m.delimiter ?? undefined,
          }
        } catch {
          /* métadonnées illisibles : options par défaut */
        }
      }
      const language = format === "py" ? "python" : "r"
      const { script } = await engineFetch<{ script: string }>("/script", {
        steps,
        source_filename: dataset.source_file_name ?? `${base}.xlsx`,
        read_options: readOptions,
        language,
      })
      const filename = `${base}_nettoyage.${format === "py" ? "py" : "R"}`
      return new NextResponse(script, {
        headers: {
          "Content-Type": format === "py" ? "text/x-python; charset=utf-8" : "text/plain; charset=utf-8",
          "Content-Disposition": attachment(filename, `${dataset.name}_nettoyage.${format === "py" ? "py" : "R"}`),
          "Cache-Control": "no-store",
        },
      })
    }

    const { data: version } = await supabase
      .from("dataset_versions")
      .select("storage_path")
      .eq("id", dataset.current_version_id)
      .maybeSingle()
    if (!version?.storage_path) return NextResponse.json({ error: "Version introuvable." }, { status: 404 })
    const { data: cols } = await supabase
      .from("columns")
      .select("name, position, detected_type, semantic_role")
      .eq("dataset_version_id", dataset.current_version_id)
      .eq("organization_id", ctx.org.id)
      .order("position")
    const bytes = await engineFetch<ArrayBuffer>(
      "/export",
      {
        organization_id: ctx.org.id,
        storage_path: version.storage_path,
        format,
        separator,
        dictionary: (cols ?? []).map((c) => ({
          column: c.name,
          role: roleLabel(c.semantic_role),
          type: typeLabel(c.detected_type),
          description: "",
        })),
      },
      { timeoutMs: 300_000 }
    )
    const ext = format === "xlsx" ? "xlsx" : "csv"
    return new NextResponse(bytes, {
      headers: {
        "Content-Type":
          format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv; charset=utf-8",
        "Content-Disposition": attachment(`${base}_propre.${ext}`, `${dataset.name}_propre.${ext}`),
        "Cache-Control": "no-store",
      },
    })
  } catch (e) {
    const status = e instanceof EngineError ? e.status : 500
    return NextResponse.json({ error: e instanceof Error ? e.message : "L'export a échoué." }, { status: status >= 400 ? status : 500 })
  }
}
