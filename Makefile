.PHONY: bootstrap env fonts build download-embeddings models up down logs shell test test-integration web-test typecheck reset-data rag-eval reindex

env:
	@test -f .env || cp .env.example .env
	@echo "Renseigner .env (SECRET_KEY, ADMIN_*, OLLAMA_MODEL)."

fonts:
	sh scripts/fetch_fonts.sh

build:
	docker compose build api web

download-embeddings:
	@scripts/download-embedding-model.sh

models:
	docker compose --profile init run --rm ollama-pull
	docker compose --profile init run --rm models-init

bootstrap: env fonts build models

up:
	docker compose up -d

down:
	docker compose down

logs:
	docker compose logs -f api

shell:
	docker compose run --rm --entrypoint sh api

test:
	docker compose run --rm --no-deps --entrypoint pytest api -q -p no:cacheprovider tests/unit

test-integration:
	docker compose run --rm --entrypoint pytest api -v -s -p no:cacheprovider tests/integration

web-test:
	docker compose build web

typecheck:
	docker compose build web

reset-data:
	@printf "Supprimer les volumes de données (irréversible) ? [oui/NON] " && read r && [ "$$r" = "oui" ] && docker compose down -v

rag-eval:
	docker compose run --rm --env CHUNKING_ENGINE=$${CHUNKING_ENGINE:-langchain} api python -m app.rag.eval $(ARGS)

reindex:
	docker compose run --rm api python -m app.rag.chunking.reindex $(ARGS)
