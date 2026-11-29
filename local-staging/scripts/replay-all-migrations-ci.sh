#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_ACTIONS:?This replay is restricted to an isolated GitHub Actions runner.}"
: "${GITHUB_WORKSPACE:?}"
: "${RUNNER_TEMP:?}"

readonly SUPABASE_CLI_VERSION="3.2.0"
readonly REPLAY_ROOT="$RUNNER_TEMP/salessetu-full-migration-replay"
readonly REPLAY_SUPABASE="$REPLAY_ROOT/supabase"

cleanup() {
  npx --yes "supabase@$SUPABASE_CLI_VERSION" stop --workdir "$REPLAY_ROOT" --no-backup >/dev/null 2>&1 || true
  rm -rf "$REPLAY_ROOT"
}
trap cleanup EXIT

rm -rf "$REPLAY_ROOT"
mkdir -p "$REPLAY_SUPABASE"
mkdir -p "$REPLAY_SUPABASE/migrations"
cp "$GITHUB_WORKSPACE/local-staging/supabase/config.toml" "$REPLAY_SUPABASE/config.toml"

# This config is copied to a disposable runner directory, so it cannot link to
# a hosted project. The base migrations run first; a synthetic founder/platform
# fixture then satisfies the explicit historic bootstrap prerequisites.
sed -i 's/^project_id = .*/project_id = "salessetu-local-full-replay"/' "$REPLAY_SUPABASE/config.toml"

for migration in "$GITHUB_WORKSPACE"/supabase/migrations/{001..036}_*.sql; do
  test -f "$migration"
  cp "$migration" "$REPLAY_SUPABASE/migrations/"
done
npx --yes "supabase@$SUPABASE_CLI_VERSION" start --workdir "$REPLAY_ROOT" >/dev/null

set -a
eval "$(npx --yes "supabase@$SUPABASE_CLI_VERSION" status --workdir "$REPLAY_ROOT" --output env)"
set +a

case "$API_URL" in
  http://127.0.0.1:55321|http://localhost:55321) ;;
  *) echo "Refusing non-local Supabase API URL" >&2; exit 1 ;;
esac

# Migrations 037 and 041 intentionally use these historic bootstrap IDs. The
# fixture lives only in this disposable database and contains no production
# password, token, tenant, lead, deal, booking or other customer record.
psql "$DB_URL" --set ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
  '00000000-0000-0000-0000-000000000000',
  '5eec53aa-d4c3-4baf-b31e-dd4c072dde0b',
  'authenticated', 'authenticated', 'digitalavalokan@gmail.com',
  '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', now(),
  jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
  '{}'::jsonb, now(), now()
)
on conflict (id) do update set
  email = excluded.email,
  email_confirmed_at = excluded.email_confirmed_at,
  updated_at = now();

insert into public.organizations (
  id, name, slug, organization_type, status, email, settings, metadata, created_by
)
values (
  '955b8449-5c16-4eeb-a778-e2cd95f44ca7',
  'SalesSetu Platform', 'salessetu-platform', 'platform', 'active',
  'digitalavalokan@gmail.com',
  jsonb_build_object('timezone', 'Asia/Kolkata', 'locale', 'en-IN', 'default_currency', 'INR'),
  jsonb_build_object('staging_fixture', true),
  '5eec53aa-d4c3-4baf-b31e-dd4c072dde0b'
)
on conflict (id) do update set
  name = excluded.name,
  status = excluded.status,
  updated_at = now();
SQL

cp -R "$GITHUB_WORKSPACE/supabase/migrations/." "$REPLAY_SUPABASE/migrations/"

# The source migration dated 20261102093000 references idempotency_key, which
# is introduced by the next-day reliability guard. Reorder only its disposable
# copy between that guard and the owner-permissions migration. Production files
# and SQL bytes remain unchanged; this is the staging manifest's dependency fix.
mv "$REPLAY_SUPABASE/migrations/20261102093000_lead_capture_duplicate_protection.sql" \
  "$REPLAY_SUPABASE/migrations/20261102100050_lead_capture_duplicate_protection.sql"
npx --yes "supabase@$SUPABASE_CLI_VERSION" migration up --workdir "$REPLAY_ROOT"

expected_count="$(find "$REPLAY_SUPABASE/migrations" -maxdepth 1 -type f -name '*.sql' | wc -l | tr -d ' ')"
applied_count="$(psql "$DB_URL" --tuples-only --no-align --command 'select count(*) from supabase_migrations.schema_migrations')"
test "$applied_count" = "$expected_count"

# The replay must retain the repo's intended service-role-only capture RPCs.
psql "$DB_URL" --set ON_ERROR_STOP=1 --command "
  do \$\$
  declare
    anon_execute boolean := has_function_privilege('anon', 'public.ingest_lead_capture_intake(jsonb)', 'EXECUTE');
    authenticated_execute boolean := has_function_privilege('authenticated', 'public.ingest_lead_capture_intake(jsonb)', 'EXECUTE');
    service_role_execute boolean := has_function_privilege('service_role', 'public.ingest_lead_capture_intake(jsonb)', 'EXECUTE');
  begin
    raise notice 'ingest_lead_capture_intake execute privileges: anon=%, authenticated=%, service_role=%', anon_execute, authenticated_execute, service_role_execute;
    if anon_execute or authenticated_execute or not service_role_execute then
      raise exception 'unexpected ingest_lead_capture_intake privileges after local replay';
    end if;
  end
  \$\$;"

psql "$DB_URL" --set ON_ERROR_STOP=1 --file "$GITHUB_WORKSPACE/local-staging/scripts/test-intake-execution-permissions.sql"

# Use an actual connection as the disposable stack's PostgREST login.
# Supabase's local stack provisions its authenticator with the local DB password.
api_db_url="$(python3 - <<'PY'
import os
from urllib.parse import urlsplit, urlunsplit
url = urlsplit(os.environ["DB_URL"])
if url.hostname not in {"127.0.0.1", "localhost"} or url.port != 55322 or url.username != "postgres":
    raise SystemExit("Expected the disposable replay database")
netloc = "authenticator:" + url.netloc.split(":", 1)[1]
print(urlunsplit(url._replace(netloc=netloc)))
PY
)"
psql "$api_db_url" --set ON_ERROR_STOP=1 --file "$GITHUB_WORKSPACE/local-staging/scripts/test-intake-api-connection.sql"

# The optional transport fixture is pinned by the review workflow.
if [[ -n "${INTAKE_TRANSPORT_FIXTURE:-}" ]]; then
  (
    cd "$INTAKE_TRANSPORT_FIXTURE"
    psql "$DB_URL" --set ON_ERROR_STOP=1 --file local-staging/scripts/test-intake-synthetic-flow.sql
    psql "$DB_URL" --set ON_ERROR_STOP=1 --file local-staging/scripts/setup-intake-transport-fixture.sql
    node local-staging/scripts/test-intake-transport.mjs
    psql "$DB_URL" --set ON_ERROR_STOP=1 --file local-staging/scripts/verify-intake-transport-fixture.sql
  )
fi

if [[ "${RUN_N8N_CONSULTATION_QA:-}" == 1 ]]; then
  bash "$GITHUB_WORKSPACE/local-staging/scripts/test-consultation-n8n.sh"
fi

printf 'PASS: isolated full migration replay applied %s migrations with capture RPC privileges checked\n' "$applied_count"
