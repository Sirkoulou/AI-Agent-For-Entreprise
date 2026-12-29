# AI-Entreprise

Assistant IA interne (RAG) d'**AI-Entreprise**, reposant sur **FastAPI**, **Next.js**, **Ollama**, **Sentence Transformers**, **ChromaDB** et **SQLite**, entièrement orchestré avec **Docker**.

---

## Fonctionnalités principales

- **Chat documentaire (RAG) & citations** : réponses en streaming depuis Ollama, recherche hybride (vectorielle ChromaDB + BM25), filtrage strict par droits d'accès aux dossiers (RBAC), reprise d'historique via URL, reformulation des questions de suivi, et rendus structurés (tableaux Markdown, schémas Mermaid, graphiques JSON).
- **Rapports & fichiers privés** : génération et révision de rapports structurés avec export **PDF** (`reportlab`) et **Excel** (`openpyxl`), ainsi que téléversement et analyse privée de fichiers (`PDF`, `DOCX`, `TXT`, `XLS`, `XLSX`, `CSV`) isolés de la base de connaissance commune.
- **Comptes, sécurité & cycle de vie** : inscription avec validation administrateur, sessions par cookies `HttpOnly`, hachage Argon2, 8 codes personnels de récupération à usage unique, expiration automatique des comptes stagiaires avec fenêtre de réactivation (48 h) et suppression différée.
- **Agenda & notifications** : création d'événements (selon permission du rôle), recherche de participants et invitation par groupes de rôles, rappels automatiques et panneau de notifications.
- **Administration** : gestion des demandes d'inscription, utilisateurs, rôles, réactivations, durée de validité, base de connaissance (dossiers, accès par rôle, indexation), FAQ et paramètres LLM/RAG.
- **Interface bilingue FR / EN** : détection automatique de la langue du navigateur avec bascule manuelle depuis le menu profil.

---

## Architecture & conteneurs

Définie dans `docker-compose.yml` :

| Service | Rôle | Réseau | Exposition |
|---|---|---|---|
| `web` | Frontend Next.js (App Router, TypeScript, Tailwind) + proxy `/api/*` vers `api` | `internal`, `edge` | `127.0.0.1:${APP_PORT:-3000}:3000` (`8501` par défaut dans `.env.example`) |
| `api` | Backend FastAPI + Uvicorn, schedulers (rappels, purge) | `internal` (aucun accès Internet) | Port `8000` interne uniquement |
| `ollama` | Serveur LLM local (`alpine/ollama`) | `internal` (aucun accès Internet) | Aucun port publié |
| `ollama-pull` *(profil `init`)* | Téléchargement initial du modèle `OLLAMA_MODEL` | `edge` | Exécution ponctuelle |
| `models-init` *(profil `init`)* | Préchauffage du modèle d'embeddings Hugging Face dans `/data/hf` | `edge` | Exécution ponctuelle |
| `unit-test` *(profil `test`)* | Image dédiée aux tests isolés | `none` | Exécution ponctuelle |

Volumes persistants :
- `ai_entreprise_data` : base SQLite (`/data/sqlite/ai-entreprise.sqlite3`), index ChromaDB, cache Hugging Face (`/data/hf`), exports.
- `kb_documents` : documents de la base de connaissance (`/data/uploads/kb`).
- `ollama_models` : modèles téléchargés pour Ollama.

---

## Arborescence du dépôt

```text
.
├── app/
│   ├── api/            # Application FastAPI, dépendances session, routeurs (/api/v1/*)
│   ├── db/             # Connexion SQLite, initialisation idempotente (init.py), seed
│   ├── rag/            # Embeddings, ChromaDB, ingestion, recherche, génération, eval, chunking/
│   ├── services/       # Logique métier (accounts, administration, agenda, chat, files, notifications, reports, roles)
│   ├── static/fonts/   # Polices Inter locales (.woff2)
│   └── config.py       # Configuration Pydantic Settings (.env)
├── db/
│   ├── schema.sql      # Schéma SQLite initial
│   └── migrations/     # Migrations SQL (0002_chunking.sql, 0003_password_reset_requests.sql)
├── docker/             # Dockerfiles (api, web, unit-test) et entrypoint.sh
├── scripts/            # Scripts de téléchargement des modèles et polices
├── tests/
│   ├── unit/           # Tests unitaires backend (pytest)
│   ├── integration/    # Tests d'intégration pipeline RAG (Ollama + ChromaDB)
│   └── rag_eval/       # Jeu de référence d'évaluation RAG
├── web/                # Application Next.js (src/app, components, hooks, lib, services, styles)
├── docker-compose.yml
├── Makefile
├── .env.example
└── requirements*.txt / requirements.in / requirements.lock
```

---

## Démarrage rapide (Docker)

### Prérequis
- Docker et Docker Compose (`docker compose`)
- `make`

### Installation et lancement

1. **Configurer les variables d'environnement** :
   ```bash
   make env
   ```
   Adapter si besoin `.env` (notamment `SECRET_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `OLLAMA_MODEL` — `qwen2.5:1.5b` par défaut — et `APP_PORT=8501`).

2. **Construire les images et télécharger les modèles** *(accès réseau requis pour cette étape uniquement)* :
   ```bash
   make build
   make models
   ```
   *(Ou `make bootstrap` pour enchaîner `env`, `fonts`, `build` et `models`.)*

3. **Démarrer les conteneurs** :
   ```bash
   make up
   ```

4. **Accéder à l'application** :
   Ouvrir **http://localhost:8501** (ou le port configuré dans `APP_PORT`).

   > À la première connexion avec le compte administrateur initial, un changement de mot de passe et la confirmation des 8 codes de récupération sont demandés.

---

## Commandes utiles (`Makefile`)

| Commande | Description |
|---|---|
| `make env` | Copie `.env.example` vers `.env` s'il n'existe pas |
| `make fonts` | Télécharge les polices Inter dans `app/static/fonts` |
| `make build` | Construit les images Docker `api` et `web` |
| `make models` | Exécute `ollama-pull` et `models-init` (profil `init`) |
| `make bootstrap` | Exécute `env`, `fonts`, `build` et `models` |
| `make up` | Démarre les services en arrière-plan (`docker compose up -d`) |
| `make down` | Arrête et supprime les conteneurs (`docker compose down`) |
| `make logs` | Suit les logs du service `api` |
| `make shell` | Ouvre un shell dans un conteneur éphémère `api` |
| `make test` | Exécute les tests unitaires backend (`tests/unit`) dans Docker |
| `make test-integration` | Exécute les tests d'intégration (`tests/integration`) avec Ollama/ChromaDB |
| `make web-test` / `make typecheck` | Valide `eslint`, `tsc --noEmit` et `next build` via le build de l'image `web` |
| `make rag-eval` | Lance l'évaluation RAG (`python -m app.rag.eval`, `CHUNKING_ENGINE=langchain` par défaut) |
| `make reindex` | Réindexe les documents (`python -m app.rag.chunking.reindex`, options via `ARGS="..."`) |
| `make reset-data` | Supprime les conteneurs **et** les volumes de données (irréversible, confirmation demandée) |

---

## Configuration & exécution hors ligne

- Toutes les variables disponibles sont documentées dans `.env.example` et validées au démarrage par `app/config.py`.
- Après l'exécution de `make models`, les modèles Ollama et Hugging Face sont mis en cache dans les volumes Docker : `HF_HUB_OFFLINE=1` (activé par défaut dans `.env.example`) permet au service `api` de fonctionner entièrement hors ligne sur le réseau `internal`.
- Le fuseau horaire du système hôte est transmis via `TZ` et `/etc/localtime`.
# AI-Agent-For-Entreprise
