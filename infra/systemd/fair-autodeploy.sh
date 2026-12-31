#!/usr/bin/env bash
# Fast-forward the checkout to develop, pull the moving ghcr tags, and recreate the stack whenever
# the commit or an image differs from the last successful deploy, so a failed deploy is retried.
set -euo pipefail
cd /opt/fAIr-app

STATE_FILE=/var/lib/fair-autodeploy/deployed
SERVICES="api frontend-assets"
IMAGES="ghcr.io/hotosm/fair/api:develop ghcr.io/hotosm/fair/frontend:develop"

CHECKOUT_OWNER=$(stat -c %U .)
as_owner() { runuser -u "$CHECKOUT_OWNER" -- "$@"; }

as_owner git fetch --quiet origin develop
as_owner git merge --ff-only --quiet origin/develop
docker compose pull --quiet $SERVICES

current="$(as_owner git rev-parse HEAD) $(docker image inspect --format '{{.Id}}' $IMAGES | tr '\n' ' ')"
if [ -f "$STATE_FILE" ] && [ "$(cat "$STATE_FILE")" = "$current" ]; then
  echo "$(date -Is) no change"
  exit 0
fi

# A worker restart kills its running task; rows from before its worker or 12 hours are orphans or hung.
for service_queue in worker:default dataset-worker:datasets; do
  service=${service_queue%:*}
  worker=$(docker compose ps -q --status running "$service")
  if [ -n "$worker" ]; then
    worker_started=$(docker inspect --format '{{.State.StartedAt}}' "$worker")
    busy=$(docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' <<SQL
SELECT count(*) FROM django_tasks_database_dbtaskresult
WHERE status = 'RUNNING' AND queue_name = '${service_queue#*:}'
  AND started_at > '$worker_started' AND started_at > now() - interval '12 hours';
SQL
)
    if [ "$busy" != "0" ]; then
      echo "$(date -Is) change detected, deferred: $service is running $busy task(s)"
      exit 0
    fi
  fi
done

echo "$(date -Is) change detected, redeploying"
docker compose up -d
# WhiteNoise lists the frontend files at startup, so a new frontend build needs a fresh api.
docker compose restart api
# Only the superseded app images; model images carry the fAIr-models source label and stay cached.
docker image prune -f --filter "label=org.opencontainers.image.source=https://github.com/hotosm/fAIr"
mkdir -p "$(dirname "$STATE_FILE")"
echo "$current" > "$STATE_FILE"
echo "$(date -Is) redeploy complete"
