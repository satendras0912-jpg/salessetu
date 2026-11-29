#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_ACTIONS" == true && "$API_URL" == http://127.0.0.1:55321 ]]
[[ "$DB_URL" == *@127.0.0.1:55322/* ]]
umask 077
dir="$(mktemp -d)"
volume="$(docker volume create)"
container="consultation-qa-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
cleanup() {
  docker rm -f "$container" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
  rm -rf "$dir"
}
trap cleanup EXIT
image=n8nio/n8n:2.49.8
export N8N_ENCRYPTION_KEY="$(openssl rand -hex 32)"
export KR_QA_WEBHOOK_KEY="$(openssl rand -hex 32)"
export KR_QA_DEDUPE_KEY="$(openssl rand -hex 32)"
export KR_QA_RUN_ID="$(node -p "require('node:crypto').randomUUID()")"
export KR_QA_N8N_URL=http://127.0.0.1:5679/webhook/kavyarpit-consultation-staging-qa
node local-staging/scripts/consultation-n8n.mjs prepare "$dir"
chmod 0444 "$dir/workflow.json" "$dir/credentials.json"
opts=(--network host -e N8N_ENCRYPTION_KEY -e N8N_PORT=5679 -e N8N_RUNNERS_BROKER_PORT=5681 -e N8N_LISTEN_ADDRESS=127.0.0.1
  -e N8N_DIAGNOSTICS_ENABLED=false -e N8N_VERSION_NOTIFICATIONS_ENABLED=false
  -v "$volume:/home/node/.n8n")
docker run --rm "${opts[@]}" -v "$dir/credentials.json:/tmp/qa-creds.json:ro" "$image" import:credentials --input=/tmp/qa-creds.json
docker run --rm "${opts[@]}" -v "$dir/workflow.json:/tmp/qa-flow.json:ro" "$image" import:workflow --input=/tmp/qa-flow.json
docker run --rm "${opts[@]}" "$image" publish:workflow --id=KRStageConsultQA
docker run -d --name "$container" "${opts[@]}" "$image" start >/dev/null
for attempt in {1..60}; do
  if curl -fsS http://127.0.0.1:5679/healthz/readiness >/dev/null 2>&1; then break; fi
  if [[ "$(docker inspect -f '{{.State.Running}}' "$container")" != true ]]; then
    docker logs "$container" 2>&1 | tail -25
    exit 1
  fi
  sleep 2
done
curl -fsS http://127.0.0.1:5679/healthz/readiness >/dev/null
psql "$DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
insert into public.organizations(id, name, slug, organization_type)
values ('1d6c4444-0000-4000-8000-000000000088','Kavyarpit QA','ci-kr-consultation','brokerage');
insert into public.lead_capture_routes(route_key, display_name, organization_id)
values ('kavyarpit-web','QA consultation','1d6c4444-0000-4000-8000-000000000088');
SQL
node local-staging/scripts/consultation-n8n.mjs verify
