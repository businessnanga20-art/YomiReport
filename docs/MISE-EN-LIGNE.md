# Mise en ligne de YomiReport

YomiReport se compose de trois éléments à mettre en ligne :

| Élément | Où | Rôle |
|---|---|---|
| Site et application (`apps/web`) | **Vercel** | Pages, comptes, interface |
| Moteur de traitement (`services/engine`) | **Hébergeur européen** (Render Francfort ou Scaleway Paris) | Import, audit, corrections, calculs, rapports, assistant |
| Base de données et fichiers | **Supabase** (Europe) | Données, comptes, stockage des fichiers |

> Le navigateur n'appelle jamais le moteur directement : seul le serveur Vercel lui parle,
> avec des requêtes signées par `ENGINE_SECRET`.

---

## 1. Supabase de production

1. Créer un **nouveau projet** Supabase, région Europe (Francfort `eu-central-1` ou Paris `eu-west-3`),
   séparé du projet de développement.
2. Appliquer toutes les migrations du dossier `supabase/migrations`, dans l'ordre
   (Supabase CLI : `supabase link --project-ref <ref>` puis `supabase db push`).
3. **Ne pas** exécuter `supabase/seed.sql` en production (comptes de démonstration).
4. Créer le compte super-administrateur : s'inscrire normalement sur le site, puis dans
   l'éditeur SQL de Supabase :
   `update public.profiles set is_super_admin = true where id = (select id from auth.users where email = 'votre@adresse');`
5. Dans **Authentication → URL Configuration** : « Site URL » = l'adresse Vercel
   (ex. `https://yomireport.vercel.app`) et ajouter `https://<votre-domaine>/auth/confirmer`
   dans « Redirect URLs ».
6. Activer les sauvegardes quotidiennes (incluses dans les offres payantes).
7. **E-mails** : le service intégré de Supabase est réservé aux tests. Configurer un service d'envoi
   (Brevo, Resend…) dans **Authentication → Emails → SMTP Settings**, sinon les clients ne reçoivent
   pas leur e-mail de confirmation.
8. Clé serveur : utiliser la clé **`service_role`** au format « legacy » (commence par `eyJ`),
   car le moteur l'envoie comme jeton d'autorisation.

> Projet de production actuel : `mddbhfitloaesyrmldzm` (Francfort), installé.


## 2. Moteur (services/engine)

Le moteur est livré avec un `Dockerfile`. Deux processus doivent tourner :
l'API (`uvicorn`) et le **worker** de la file de traitements (`python -m app.worker`).

**Option gratuite — Render « Free » (Francfort), pour démarrer**
- « New → Blueprint » : `render.yaml` crée le service gratuit (API et file de traitements réunies, `WORKER_IN_API=true`).
- Limites : 512 Mo de mémoire (audit mesuré à environ 300 Mo pour 10 000 lignes, 420 Mo pour 50 000),
  processeur très lent, mise en veille après 15 minutes sans visite (réveil automatique, environ une minute).
- Pour des clients payants : `plan: starter` dans `render.yaml`.

**Option A — Render (Francfort), le plus simple**
- « New → Web Service » depuis le dépôt GitHub, dossier racine `services/engine`, environnement Docker, région Frankfurt.
- Commande de démarrage : `./start-all.sh` (lance l'API et le worker dans le même service).
- Au moins l'offre « Starter » (le traitement de fichiers demande de la mémoire ; l'offre gratuite s'endort).

**Option B — Scaleway Serverless Containers (Paris)**
- Construire et pousser l'image Docker, puis déployer avec la commande `./start-all.sh`
  et au minimum 1 instance toujours active (le worker doit tourner en continu).

Variables d'environnement du moteur (voir `services/engine/.env.example`) :

| Variable | Valeur |
|---|---|
| `APP_ENV` | `production` |
| `ENGINE_SECRET` | 64 caractères aléatoires — **identique** à celui de Vercel |
| `SUPABASE_URL` | URL du projet Supabase de production |
| `SUPABASE_SERVICE_ROLE_KEY` | clé `service_role` de production |
| `ANTHROPIC_API_KEY` | clé API Anthropic |
| `ANTHROPIC_MODEL` | nom du modèle Claude choisi |
| `ENCRYPTION_KEY` | 32 octets en base64 (chiffrement des jetons KoboToolbox) |
| `DEFAULT_PHONE_REGION` | `GN` |
| `MAX_UPLOAD_MB` | `50` |

Vérification : `https://<adresse-du-moteur>/health` doit répondre `{"status":"ok", …}`.

## 3. Site sur Vercel (apps/web)

> En ligne : https://yomireport.vercel.app (projet `yomireport`, équipe Team_Nanga), déployé avec
> l'outil Vercel, sans lien GitHub. L'offre « Hobby » est réservée à un usage non commercial :
> passer à l'offre Pro avant de vendre des abonnements.


1. Pousser le dépôt sur GitHub (dépôt **privé**).
2. Sur Vercel : « Add New → Project », importer le dépôt, **Root Directory = `apps/web`**
   (framework Next.js détecté automatiquement, gestionnaire pnpm).
3. Région des fonctions : **Frankfurt (fra1)** (Project Settings → Functions).
4. Variables d'environnement (Project Settings → Environment Variables) :

| Variable | Valeur |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | adresse publique, ex. `https://yomireport.vercel.app` |
| `NEXT_PUBLIC_SUPABASE_URL` | URL Supabase de production |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | clé `anon` (publique) de production |
| `SUPABASE_SERVICE_ROLE_KEY` | clé `service_role` — **jamais** préfixée `NEXT_PUBLIC_` |
| `ENGINE_URL` | adresse du moteur, ex. `https://yomireport-engine.onrender.com` |
| `ENGINE_SECRET` | le même secret que le moteur |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | comme pour le moteur |
| `CRON_SECRET` | 32 caractères aléatoires minimum (tâches planifiées) |
| `NEXT_PUBLIC_WHATSAPP_NUMBER` | numéro pour « Demander une démo » (ex. `224620000000`) |

5. Déployer. Les tâches planifiées (rappels d'expiration, suppression automatique des
   fichiers bruts) sont déclarées dans `apps/web/vercel.json` et appelées chaque jour par Vercel.

Générer un secret : `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

## 4. Après la mise en ligne

- S'inscrire, vérifier l'e-mail, créer l'organisation, importer un fichier de démonstration
  (`services/engine/demo/`), lancer l'audit, une correction, un tableau de bord, un rapport, une question à l'assistant.
- Ouvrir `/admin` avec le compte super-administrateur.
- Surveillance : journaux Vercel (onglet Logs) et Render ; « Advisors » de Supabase (sécurité et performance).
