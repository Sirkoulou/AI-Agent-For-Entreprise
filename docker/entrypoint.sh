#!/bin/sh
set -eu

if [ "$#" -gt 0 ]; then
  exec "$@"
fi

# Initialise la base (idempotent) puis lance l'application.
python -m app.db.init
exec uvicorn app.api.main:app \
  --host 0.0.0.0 \
  --port 8000 \
  --workers 1