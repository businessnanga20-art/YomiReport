# YomiReport

Plateforme SaaS d'audit, de nettoyage, d'analyse et de reporting de données.

> « Déposez vos données. Recevez un fichier propre, vos indicateurs et votre rapport, en quelques minutes. »

- Cahier des charges : [`docs/YomiReport-Script-Claude-Code.md`](docs/YomiReport-Script-Claude-Code.md)
- Règles du projet : [`CLAUDE.md`](CLAUDE.md)

## Structure du dépôt

```
apps/web/          Site et application — Next.js 16, TypeScript, Tailwind CSS 4, shadcn/ui
services/engine/   Moteur de données — Python, FastAPI (audit, corrections, analyses, rapports)
supabase/          Migrations SQL et politiques de sécurité (phase 1)
docs/              Cahier des charges
```

## Prérequis

- Node.js 20 ou plus récent, pnpm 10
- Python 3.12 (3.13 fonctionne en local ; l'image Docker utilise 3.12)
- Docker (facultatif, pour construire l'image du moteur)

## Démarrer en local

### 1. Site et application (`apps/web`)

```powershell
cd apps/web
copy .env.example .env.local
pnpm install
pnpm dev
```

Ouvrir http://localhost:3000. Pages disponibles en phase 0 :

| Adresse | Contenu |
|---|---|
| `/` | Page d'accueil marketing |
| `/projets` | Application (barre latérale, en-tête, recherche Ctrl+K) |
| `/composants` | Revue du design system, en clair et en sombre |

### 2. Moteur (`services/engine`)

```powershell
cd services/engine
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
copy .env.example .env
.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

- Santé : http://localhost:8000/health
- Tests : `.venv\Scripts\python -m pytest`

Avec Docker :

```powershell
docker build -t yomireport-engine services/engine
docker run -p 8000:8000 -e ENGINE_SECRET=change-moi yomireport-engine
```

## Sécurité des appels au moteur

Le navigateur n'appelle jamais le moteur. Le serveur Next.js signe chaque requête
(HMAC-SHA256 avec `ENGINE_SECRET`, horodatage valable 5 minutes, signature liée à la
méthode, au chemin et au contenu). Voir `services/engine/app/security.py`.

## Base de données (`supabase`)

Migrations versionnées dans `supabase/migrations` (tables, fonctions de sécurité,
politiques RLS, Storage, formules). Données de démonstration dans `supabase/seed.sql`
(développement uniquement, mot de passe fourni via `yomi.seed_password`).

Tests d'isolation et de droits par rôle, sur un Postgres embarqué (aucun Docker requis) :

```powershell
pnpm --dir supabase install
```

```powershell
pnpm --dir supabase test
```

## Avancement

| Phase | Contenu | État |
|---|---|---|
| 0 | Fondations | ✅ |
| 1 | Base de données et sécurité (Supabase, RLS) | ✅ |
| 2 | Comptes, organisations, projets | ✅ |
| 3 | Import, versions, grille de données | ✅ |
| 4 | Profilage et audit exhaustif | ✅ |
| 5 | Plan de correction, recettes, export du script | ✅ |
| 6 | KoboToolbox | ✅ |
| 7 | Indicateurs, tableaux de bord, comparaisons | ✅ |
| 8 | Rapports | ✅ |
| 9 | Assistant « mission » | ✅ |
| 10 | Espace super-admin | ✅ |
| 11 | Abonnements, limites, paiement | ✅ |
| 12 | Confidentialité, pages publiques, finitions | ✅ |
| 13 | Mise en ligne (voir docs/MISE-EN-LIGNE.md) | Prête, décidée par le propriétaire |
