# TODO

## En place

- **Backend (`app/`)** : API FastAPI (`/api/v1`), authentification par cookie `HttpOnly`, gestion des comptes (approbation, validité stagiaire, réactivation 48 h, suppression différée, 8 codes de récupération), RBAC par dossier, agenda/rappels, notifications, rapports PDF/Excel et analyse privée de fichiers (PDF, DOCX, TXT, XLS, XLSX, CSV).
- **RAG (`app/rag/`)** : ingestion, chunking LangChain (`app/rag/chunking/`), indexation/réindexation (`app/rag/chunking/reindex.py`), recherche hybride (ChromaDB + BM25), génération Ollama en streaming et évaluation (`app/rag/eval.py`).
- **Frontend (`web/`)** : application Next.js App Router (TypeScript, Tailwind CSS), interface bilingue FR/EN complète avec détection de la langue navigateur et sélecteur manuel.
- **Infrastructure (`docker/`, `docker-compose.yml`, `Makefile`)** : isolation réseau (`internal` sans Internet pour `api` et `ollama`), profils `init` et `test`, volumes persistants.

## À faire / À valider

### Validation dans Docker
- [ ] Reconstruire et démarrer les services (`make build`, `make models` au premier lancement, puis `make up`).
- [ ] Exécuter les tests unitaires backend dans le conteneur (`make test`).
- [ ] Exécuter les tests d'intégration avec Ollama et ChromaDB réels (`make test-integration`).
- [ ] Réaliser une recette complète sur `http://localhost:8501` avec un compte approuvé et des documents indexés :
  - [ ] Connexion, changement de mot de passe initial et confirmation des 8 codes de récupération.
  - [ ] Chat RAG avec citations, suivis de conversation, rendus structurés (tableaux, Mermaid, graphiques) et analyse de fichier privé.
  - [ ] Génération, modification et export PDF/Excel d'un rapport.
  - [ ] Agenda, invitations, rappels et panneau de notifications.
  - [ ] Écrans d'administration (inscriptions, utilisateurs, rôles, réactivations, validité, base de connaissance, FAQ, paramètres IA).
  - [ ] Vérification visuelle et fonctionnelle en français et en anglais (desktop et mobile).

### Nettoyage mineur (optionnel)
- [ ] Supprimer les 8 directives `eslint-disable` inutilisées (`react-hooks/set-state-in-effect`) signalées en warning par `npm run lint` dans `web/`.
- [ ] Supprimer `todo.py` à la racine s'il n'est plus utilisé.
