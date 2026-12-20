#!/bin/sh
# Lance le worker de la file de traitements ET l'API du moteur dans le même conteneur.
# Utile sur un hébergeur où un seul service est payé (ex. Render « Web Service »).
# Si le worker s'arrête, le conteneur s'arrête aussi (l'hébergeur le relance).
set -e
python -m app.worker &
WORKER_PID=$!
uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" &
API_PID=$!
# Attendre que l'un des deux processus se termine, puis arrêter l'autre.
while kill -0 "$WORKER_PID" 2>/dev/null && kill -0 "$API_PID" 2>/dev/null; do
  sleep 5
done
kill "$WORKER_PID" "$API_PID" 2>/dev/null || true
exit 1
