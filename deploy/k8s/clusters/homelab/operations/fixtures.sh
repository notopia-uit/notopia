#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../../.." && pwd)"

NAMESPACE="${NAMESPACE:-notopia}"
CNPG_SERVICE="${CNPG_SERVICE:-cnpg-notopia-rw}"
MEILI_SERVICE="${MEILI_SERVICE:-meilisearch}"
CNPG_PORT="${HOMELAB_FIXTURES_CNPG_PORT:-15432}"
MEILI_PORT="${HOMELAB_FIXTURES_MEILI_PORT:-17700}"

PF_PIDS=()
AUTH_SCALED_DOWN=0
AUTH_REPLICAS_ORIGINAL=""

cleanup() {
  for pid in "${PF_PIDS[@]:-}"; do
    [[ -n "$pid" ]] && kill "$pid" 2>/dev/null || true
  done
  if [[ "$AUTH_SCALED_DOWN" == "1" ]]; then
    kubectl -n "$NAMESPACE" scale deployment/authorization \
      --replicas="${AUTH_REPLICAS_ORIGINAL:-1}" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

usage() {
  cat >&2 <<'EOF'
Usage: fixtures.sh [all|authorization|note|document|search|billing]...

Seeds the development fixture data into the homelab cluster via the shared
databases and Meilisearch. Uses checked-in generated fixture data and local
fixture runners; no images or Flux resources are changed.
EOF
  exit 1
}

secret_value() {
  local name="$1" key="$2"
  kubectl -n "$NAMESPACE" get secret "$name" \
    -o "jsonpath={.data.${key}}" | base64 -d
}

start_port_forward() {
  local service="$1" local_port="$2" remote_port="$3"
  kubectl -n "$NAMESPACE" port-forward "svc/$service" \
    "${local_port}:${remote_port}" >/dev/null 2>&1 &
  local pid=$!
  PF_PIDS+=("$pid")

  for _ in $(seq 1 100); do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "port-forward for svc/$service exited before becoming ready" >&2
      return 1
    fi
    if (echo >"/dev/tcp/127.0.0.1/${local_port}") >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.2
  done

  echo "timed out waiting for port-forward svc/$service on ${local_port}" >&2
  return 1
}

build_database_url() {
  local user="$1" password="$2" dbname="$3"
  DB_URL_USER="$user" \
    DB_URL_PASSWORD="$password" \
    DB_URL_HOST="127.0.0.1" \
    DB_URL_PORT="$CNPG_PORT" \
    DB_URL_NAME="$dbname" \
    node -e '
      const url = new URL("postgres://placeholder@127.0.0.1");
      url.username = process.env.DB_URL_USER;
      url.password = process.env.DB_URL_PASSWORD;
      url.hostname = process.env.DB_URL_HOST;
      url.port = process.env.DB_URL_PORT;
      url.pathname = "/" + encodeURIComponent(process.env.DB_URL_NAME);
      url.searchParams.set("sslmode", "disable");
      process.stdout.write(url.toString());
    '
}

run_note() {
  echo "==> note fixtures"
  local user password dbname
  user="$(secret_value cnpg-notopia-note-credentials username)"
  password="$(secret_value cnpg-notopia-note-credentials password)"
  dbname="$(secret_value cnpg-notopia-note-credentials dbname)"

  PGHOST=127.0.0.1 \
    PGPORT="$CNPG_PORT" \
    PGUSER="$user" \
    PGPASSWORD="$password" \
    PGDATABASE="$dbname" \
    PGSSLMODE=disable \
    psql -v ON_ERROR_STOP=1 \
    -f "$REPO_ROOT/internal/notefixturegen/fixtures.gen.sql"
}

run_document() {
  echo "==> document fixtures"
  local user password dbname
  user="$(secret_value cnpg-notopia-document-credentials username)"
  password="$(secret_value cnpg-notopia-document-credentials password)"
  dbname="$(secret_value cnpg-notopia-document-credentials dbname)"

  (
    cd "$REPO_ROOT"
    NOTOPIA_DOCUMENT_DB_HOST=127.0.0.1 \
      NOTOPIA_DOCUMENT_DB_PORT="$CNPG_PORT" \
      NOTOPIA_DOCUMENT_DB_USER="$user" \
      NOTOPIA_DOCUMENT_DB_PASSWORD="$password" \
      NOTOPIA_DOCUMENT_DB_NAME="$dbname" \
      NODE_ENV=production \
      OTEL_SDK_DISABLED=true \
      pnpm exec nx run document:fixtures --skip-nx-cache
  )
}

run_search() {
  echo "==> search-worker (Meilisearch) fixtures"
  local api_key
  api_key="$(secret_value search-worker NOTOPIA_SEARCH_WORKER_MEILI_API_KEY)"

  (
    cd "$REPO_ROOT"
    NOTOPIA_SEARCH_WORKER_MEILI_HOST="http://127.0.0.1:${MEILI_PORT}" \
      NOTOPIA_SEARCH_WORKER_MEILI_API_KEY="$api_key" \
      NOTOPIA_SEARCH_WORKER_MEILI_NOTE_SEARCH_KEY_UID="00000000-0000-4000-8000-000000000001" \
      NODE_ENV=production \
      OTEL_SDK_DISABLED=true \
      pnpm exec nx run search-worker:fixtures --skip-nx-cache
  )
}

run_billing() {
  echo "==> billing fixtures"
  local user password dbname url
  user="$(secret_value cnpg-notopia-billing-credentials username)"
  password="$(secret_value cnpg-notopia-billing-credentials password)"
  dbname="$(secret_value cnpg-notopia-billing-credentials dbname)"
  url="$(build_database_url "$user" "$password" "$dbname")"

  (
    cd "$REPO_ROOT"
    NOTOPIA_BILLINGFIXTURES_DATABASE_URL="$url" \
      NOTOPIA_BILLINGFIXTURES_GENERAL_APP_ENV=development \
      NOTOPIA_BILLINGFIXTURES_LOG_LEVEL=info \
      OTEL_METRICS_EXPORTER=none \
      OTEL_TRACES_EXPORTER=none \
      OTEL_LOGS_EXPORTER=none \
      OTEL_PROPAGATORS=none \
      go run ./cmd/billingfixtures/
  )
}

run_authorization() {
  echo "==> authorization fixture memberships"
  local user password dbname

  user="$(secret_value cnpg-notopia-authorization-credentials username)"
  password="$(secret_value cnpg-notopia-authorization-credentials password)"
  dbname="$(secret_value cnpg-notopia-authorization-credentials dbname)"

  AUTH_REPLICAS_ORIGINAL="$(
    kubectl -n "$NAMESPACE" get deployment/authorization -o jsonpath='{.spec.replicas}'
  )"
  kubectl -n "$NAMESPACE" scale deployment/authorization --replicas=0 >/dev/null
  AUTH_SCALED_DOWN=1

  for _ in $(seq 1 120); do
    if [[ -z "$(kubectl -n "$NAMESPACE" get pods \
      -l app.kubernetes.io/name=authorization -o name)" ]]; then
      break
    fi
    sleep 1
  done
  if [[ -n "$(kubectl -n "$NAMESPACE" get pods \
    -l app.kubernetes.io/name=authorization -o name)" ]]; then
    echo "authorization pods did not stop" >&2
    return 1
  fi

  PGHOST=127.0.0.1 \
    PGPORT="$CNPG_PORT" \
    PGUSER="$user" \
    PGPASSWORD="$password" \
    PGDATABASE="$dbname" \
    PGSSLMODE=disable \
    psql -v ON_ERROR_STOP=1 -f "$SCRIPT_DIR/fixtures-authorization.sql"

  kubectl -n "$NAMESPACE" scale deployment/authorization \
    --replicas="${AUTH_REPLICAS_ORIGINAL:-1}" >/dev/null
  AUTH_SCALED_DOWN=0
  kubectl -n "$NAMESPACE" rollout status deployment/authorization --timeout=180s
}

[[ $# -gt 0 ]] || usage
targets=("$@")
for target in "${targets[@]}"; do
  case "$target" in
  all | authorization | note | document | search | billing) ;;
  *) usage ;;
  esac
done

if [[ " ${targets[*]} " == *" all "* ]]; then
  targets=(note document search billing authorization)
fi

need_cnpg=0
need_meili=0
for target in "${targets[@]}"; do
  case "$target" in
  note | document | billing | authorization) need_cnpg=1 ;;
  search) need_meili=1 ;;
  esac
done

if [[ "$need_cnpg" == "1" ]]; then
  start_port_forward "$CNPG_SERVICE" "$CNPG_PORT" 5432
fi
if [[ "$need_meili" == "1" ]]; then
  start_port_forward "$MEILI_SERVICE" "$MEILI_PORT" 7700
fi

for target in "${targets[@]}"; do
  case "$target" in
  note) run_note ;;
  document) run_document ;;
  search) run_search ;;
  billing) run_billing ;;
  authorization) run_authorization ;;
  esac
done
