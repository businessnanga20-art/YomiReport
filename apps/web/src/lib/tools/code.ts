import { F, type Recipe, type Values } from "./recipes"

export type CodeKind = "sql" | "regex" | "vba" | "apps_script"

const id = (s: string) => `"${s.replace(/"/g, '""')}"`
const lit = (s: string) => (/^-?\d+(?:[.,]\d+)?$/.test(s) ? s.replace(",", ".") : `'${s.replace(/'/g, "''")}'`)
const list = (s: string) => s.split(",").map((x) => id(x.trim())).join(", ")
const agg: [string, string][] = [["SUM", "Total"], ["AVG", "Moyenne"], ["COUNT", "Nombre"], ["MIN", "Minimum"], ["MAX", "Maximum"]]
const T = F.name("t", "Table", "ventes")

const SQL: Recipe[] = [
  { id: "group", group: "Analyser", title: "Total par catégorie", words: "somme moyenne regrouper par group", fields: [T, F.choice("f", "Calcul", agg), F.name("m", "Colonne à calculer", "montant"), F.name("g", "Regrouper par", "ville")], build: (v) => `SELECT ${id(v.g)}, ${v.f}(${id(v.m)}) AS resultat\nFROM ${id(v.t)}\nGROUP BY ${id(v.g)}\nORDER BY resultat DESC;` },
  { id: "month", group: "Analyser", title: "Évolution par mois", words: "mensuel temps tendance date", fields: [T, F.name("m", "Colonne à additionner", "montant"), F.name("d", "Colonne de date", "date_vente")], build: (v) => `SELECT date_trunc('month', ${id(v.d)}) AS mois, SUM(${id(v.m)}) AS total\nFROM ${id(v.t)}\nGROUP BY 1\nORDER BY 1;`, note: "Syntaxe PostgreSQL (Supabase, Redshift, DuckDB)." },
  { id: "top", group: "Analyser", title: "Les N meilleurs", words: "top classement premiers", fields: [T, F.name("g", "Élément classé", "produit"), F.name("m", "Selon le total de", "montant"), F.num("n", "Nombre", "10")], build: (v) => `SELECT ${id(v.g)}, SUM(${id(v.m)}) AS total\nFROM ${id(v.t)}\nGROUP BY ${id(v.g)}\nORDER BY total DESC\nLIMIT ${v.n};` },
  { id: "filter", group: "Extraire", title: "Lignes qui respectent une condition", words: "filtrer where", fields: [T, F.names("s", "Colonnes à afficher", "client, montant"), F.name("d", "Colonne de la condition", "ville"), F.choice("op", "Comparaison", [["=", "égale à"], ["<>", "différente de"], [">", "supérieure à"], ["<", "inférieure à"]]), F.text("x", "Valeur", "Conakry")], build: (v) => `SELECT ${list(v.s)}\nFROM ${id(v.t)}\nWHERE ${id(v.d)} ${v.op} ${lit(v.x)};` },
  { id: "join", group: "Extraire", title: "Réunir deux tables", words: "jointure join croiser", fields: [T, F.name("u", "Deuxième table", "clients"), F.name("a", "Clé dans la première", "client_id"), F.name("b", "Clé dans la deuxième", "id"), F.name("c", "Colonne à ajouter", "nom")], build: (v) => `SELECT a.*, b.${id(v.c)}\nFROM ${id(v.t)} AS a\nLEFT JOIN ${id(v.u)} AS b ON b.${id(v.b)} = a.${id(v.a)};` },
  { id: "dups", group: "Contrôler", title: "Trouver les doublons", words: "double repete", fields: [T, F.names("s", "Colonnes identiques", "telephone")], build: (v) => `SELECT ${list(v.s)}, COUNT(*) AS nombre\nFROM ${id(v.t)}\nGROUP BY ${list(v.s)}\nHAVING COUNT(*) > 1\nORDER BY nombre DESC;` },
  { id: "nulls", group: "Contrôler", title: "Trouver les valeurs manquantes", words: "vide null", fields: [T, F.name("c", "Colonne", "telephone")], build: (v) => `SELECT *\nFROM ${id(v.t)}\nWHERE ${id(v.c)} IS NULL;` },
]

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
const fixed = (rid: string, group: string, title: string, words: string, pattern: string, note?: string): Recipe => ({ id: rid, group, title, words, fields: [], build: () => pattern, note })

const REGEX: Recipe[] = [
  fixed("email", "Coordonnées", "Adresse e-mail", "mail courriel", String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`),
  fixed("phone_gn", "Coordonnées", "Téléphone guinéen", "numero 224 mobile", String.raw`(?:\+?224[ .-]?)?6\d{2}(?:[ .-]?\d{2}){3}`),
  fixed("phone", "Coordonnées", "Téléphone international", "numero", String.raw`\+\d{1,3}(?:[ .-]?\d{2,4}){2,5}`),
  fixed("url", "Coordonnées", "Adresse de site web", "lien url http", String.raw`https?:\/\/[^\s<>"']+`),
  fixed("date_fr", "Dates et nombres", "Date JJ/MM/AAAA", "jour mois annee", String.raw`(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])\/\d{4}`),
  fixed("date_iso", "Dates et nombres", "Date AAAA-MM-JJ", "iso", String.raw`\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])`),
  fixed("amount", "Dates et nombres", "Montant avec espaces", "nombre prix argent decimal", String.raw`-?\d{1,3}(?: \d{3})*(?:,\d+)?`),
  fixed("spaces", "Nettoyage", "Espaces en double", "blanc", String.raw` {2,}`),
  { id: "between", group: "Extraction", title: "Texte entre deux repères", words: "extraire parenthese", fields: [F.text("a", "Après", "("), F.text("b", "Avant", ")")], build: (v) => `(?<=${esc(v.a)}).*?(?=${esc(v.b)})` },
  { id: "starts", group: "Extraction", title: "Code qui commence par un préfixe", words: "reference identifiant", fields: [F.text("a", "Préfixe", "FAC-"), F.num("n", "Nombre de chiffres", "4")], build: (v) => String.raw`\b${esc(v.a)}\d{${Math.max(1, Math.trunc(Number(v.n)) || 1)}}\b` },
]

/** Texte placé dans une macro VBA ou un script : guillemets et retours à la ligne neutralisés. */
const vb = (s: string) => `"${s.replace(/[\r\n]/g, " ").replace(/"/g, '""')}"`
const js = (s: string) => JSON.stringify(s)

const VBA: Recipe[] = [
  { id: "blank_rows", group: "Nettoyer", title: "Supprimer les lignes vides", words: "effacer", fields: [F.col("a", "Colonne à vérifier", "A")], build: (v) => `Sub SupprimerLignesVides()\n    Dim i As Long\n    With ActiveSheet\n        For i = .Cells(.Rows.Count, ${vb(v.a)}).End(xlUp).Row To 2 Step -1\n            If Trim(CStr(.Cells(i, ${vb(v.a)}).Value)) = "" Then .Rows(i).Delete\n        Next i\n    End With\nEnd Sub`, note: "Une macro ne s'annule pas : gardez une copie du fichier." },
  { id: "highlight", group: "Contrôler", title: "Colorer les doublons", words: "surligner repete", fields: [F.col("a", "Colonne", "A")], build: (v) => `Sub ColorerDoublons()\n    Dim cellule As Range, plage As Range\n    With ActiveSheet\n        Set plage = .Range(.Cells(2, ${vb(v.a)}), .Cells(.Rows.Count, ${vb(v.a)}).End(xlUp))\n    End With\n    For Each cellule In plage\n        If cellule.Value <> "" Then\n            If Application.WorksheetFunction.CountIf(plage, cellule.Value) > 1 Then cellule.Interior.Color = RGB(255, 214, 102)\n        End If\n    Next cellule\nEnd Sub` },
  { id: "pdf", group: "Exporter", title: "Enregistrer la feuille en PDF", words: "exporter imprimer", fields: [F.name("n", "Nom du fichier", "rapport")], build: (v) => `Sub ExporterPDF()\n    ActiveSheet.ExportAsFixedFormat Type:=xlTypePDF, _\n        Filename:=ThisWorkbook.Path & Application.PathSeparator & ${vb(`${v.n}.pdf`)}\nEnd Sub` },
  { id: "merge", group: "Assembler", title: "Réunir toutes les feuilles", words: "consolider fusionner onglets", fields: [F.name("n", "Nom de la nouvelle feuille", "Synthese")], build: (v) => `Sub ReunirFeuilles()\n    Dim f As Worksheet, cible As Worksheet, ligne As Long, debut As Long\n    Set cible = ThisWorkbook.Worksheets.Add(Before:=ThisWorkbook.Worksheets(1))\n    cible.Name = ${vb(v.n.slice(0, 31))}\n    ligne = 1\n    For Each f In ThisWorkbook.Worksheets\n        If f.Name <> cible.Name And Application.WorksheetFunction.CountA(f.Cells) > 0 Then\n            debut = IIf(ligne = 1, 0, 1)\n            With f.UsedRange\n                If .Rows.Count > debut Then\n                    .Offset(debut).Resize(.Rows.Count - debut).Copy cible.Cells(ligne, 1)\n                    ligne = ligne + .Rows.Count - debut\n                End If\n            End With\n        End If\n    Next f\nEnd Sub`, note: "Toutes les feuilles doivent avoir les mêmes colonnes." },
]

const APPS: Recipe[] = [
  { id: "mail", group: "Automatiser", title: "Envoyer une alerte par e-mail selon un seuil", words: "mail notification", fields: [F.cell("c", "Cellule surveillée", "B2"), F.num("n", "Seuil", "100"), F.text("s", "Objet du message", "Seuil dépassé")], build: (v) => `function verifierSeuil() {\n  const valeur = SpreadsheetApp.getActiveSheet().getRange(${js(v.c)}).getValue();\n  if (Number(valeur) > ${v.n}) {\n    const adresse = Session.getActiveUser().getEmail();\n    MailApp.sendEmail(adresse, ${js(v.s)}, 'Valeur actuelle : ' + valeur);\n  }\n}`, note: "Ajoutez un déclencheur quotidien dans Apps Script pour l'exécuter tout seul." },
  { id: "stamp", group: "Automatiser", title: "Dater automatiquement une modification", words: "horodatage date", fields: [F.col("a", "Colonne modifiée", "B"), F.col("b", "Colonne de la date", "C")], build: (v) => `function onEdit(e) {\n  const feuille = e.range.getSheet();\n  if (e.range.getColumn() !== feuille.getRange(${js(`${v.a}1`)}).getColumn() || e.range.getRow() === 1) return;\n  feuille.getRange(${js(v.b)} + e.range.getRow()).setValue(new Date());\n}` },
  { id: "trim", group: "Nettoyer", title: "Supprimer les espaces inutiles", words: "nettoyer", fields: [], build: () => `function nettoyerEspaces() {\n  SpreadsheetApp.getActiveSheet().getDataRange().trimWhitespace();\n}` },
  { id: "dedupe", group: "Nettoyer", title: "Supprimer les lignes en double", words: "doublons", fields: [], build: () => `function supprimerDoublons() {\n  SpreadsheetApp.getActiveSheet().getDataRange().removeDuplicates();\n}` },
]

export const CODE_KINDS: Record<CodeKind, { label: string; recipes: Recipe[]; help: string }> = {
  sql: { label: "SQL", recipes: SQL, help: "Copiez la requête dans votre outil de base de données." },
  regex: { label: "Expressions régulières", recipes: REGEX, help: "Testez le motif ci-dessous avant de l'utiliser." },
  vba: { label: "Macros Excel (VBA)", recipes: VBA, help: "Dans Excel : Alt + F11, Insertion, Module, puis collez le code." },
  apps_script: { label: "Google Apps Script", recipes: APPS, help: "Dans Google Sheets : Extensions, Apps Script, puis collez le code." },
}
export type { Values }
