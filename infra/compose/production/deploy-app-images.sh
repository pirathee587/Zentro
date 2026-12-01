#!/usr/bin/env bash
set -euo pipefail
umask 077

tag="${1:-${IMAGE_TAG:-}}"
compose_dir="${2:-/opt/zentro/infra/compose/production}"
runtime_dir="${ZENTRO_CONFIG_DIR:-/opt/zentro/infra/compose/production}"
[[ "$tag" =~ ^[0-9a-f]{40}$ ]] || { echo 'ZENTRO_INVALID_IMAGE_TAG' >&2; exit 2; }
case "$compose_dir" in
  /opt/zentro/infra/compose/production) ;;
  "${GITHUB_WORKSPACE:-/nonexistent}/infra/compose/production") ;;
  *) echo 'ZENTRO_COMPOSE_PATH_INVALID' >&2; exit 2 ;;
esac
[[ -f "$compose_dir/compose.yml" ]] || { echo 'ZENTRO_COMPOSE_FILE_MISSING' >&2; exit 2; }
[[ -f "$runtime_dir/release.env" ]] || { echo 'ZENTRO_RELEASE_CONFIG_MISSING' >&2; exit 2; }
[[ $EUID == 0 ]] || { echo 'ZENTRO_DEPLOY_REQUIRES_ROOT' >&2; exit 2; }

log_dir=/var/log/zentro
install -d -o root -g root -m 0700 "$log_dir"
chown root:root "$log_dir"
chmod 0700 "$log_dir"
log_file="$log_dir/deploy-$tag.log"
touch "$log_file"
chown root:root "$log_file"
chmod 0600 "$log_file"
exec 9>>"$runtime_dir/deployment.lock"
flock -n 9 || { echo 'ZENTRO_DEPLOY_LOCKED' >&2; exit 1; }
exec 3>>"$log_file"

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*" >&3; }
redact() {
  sed -E \
    -e 's/((password|passwd|secret|token|authorization|api[-_]?key)([[:space:]]*[:=][[:space:]]*|[[:space:]]+))(bearer[[:space:]]+)?[^[:space:],;]+/\1[REDACTED]/Ig' \
    -e 's/([?&](access_token|token|key|password|secret)=)[^&[:space:]]+/\1[REDACTED]/Ig' \
    -e 's/((cookie|set-cookie):[[:space:]]*)[^[:space:]]+/\1[REDACTED]/Ig' \
    -e 's/(bearer[[:space:]]+)[A-Za-z0-9._~+\/-]{12,}/\1[REDACTED]/Ig' \
    -e 's#(https?://[^/:[:space:]]+:)[^@/[:space:]]+@#\1[REDACTED]@#g'
}
run_logged() {
  log "RUN $*"
  "$@" 1>&3 2>&3
}

services=(api-gateway identity-partner-service parcel-pricing-service dispatch-courier-service tracking-reporting-service notification-integration-service)
infrastructure=(kafka keycloak caddy)
repositories=("${services[@]}" "${infrastructure[@]}")
state_file="$runtime_dir/images.env"
candidate="$(mktemp "$runtime_dir/.images.XXXXXXXX")"
previous="$(mktemp "$runtime_dir/.images.previous.XXXXXXXX")"
diagnostics="$(mktemp -d "$runtime_dir/.deploy.XXXXXXXX")"
failure_reason=''
cleanup() {
  rm -f -- "$candidate" "$previous" "$diagnostics/headers" "$diagnostics/body"
  rmdir -- "$diagnostics" 2>/dev/null || true
}
trap cleanup EXIT
printf 'IMAGE_TAG=%s\n' "$tag" > "$candidate"
chmod 0600 "$candidate"

if [[ -e "$state_file" ]]; then
  [[ -f "$state_file" && ! -L "$state_file" && "$(stat -c '%u:%a' "$state_file")" == 0:600 ]] || {
    echo 'ZENTRO_RELEASE_STATE_INVALID' >&2; exit 1;
  }
  if grep -Eq '^IMAGE_TAG=[0-9a-f]{40}$' "$state_file"; then
    cp -- "$state_file" "$previous"
  else
    # Migrate the previous digest manifest by reading the revision label of the current gateway image.
    old_gateway="$(docker ps -q --filter label=com.docker.compose.project=zentro-production \
      --filter label=com.docker.compose.service=api-gateway | head -n 1)"
    old_tag=''
    if [[ -n "$old_gateway" ]]; then
      old_tag="$(docker inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$old_gateway")"
    fi
    [[ "$old_tag" =~ ^[0-9a-f]{40}$ ]] || { echo 'ZENTRO_BASELINE_TAG_UNAVAILABLE' >&2; exit 1; }
    printf 'IMAGE_TAG=%s\n' "$old_tag" > "$previous"
    chmod 0600 "$previous"
  fi
fi

next=(docker compose --env-file "$runtime_dir/release.env" --env-file "$candidate" -f "$compose_dir/compose.yml")
current=(docker compose --env-file "$runtime_dir/release.env" --env-file "$previous" -f "$compose_dir/compose.yml")
unset IMAGE_TAG
if [[ ! -s "$previous" ]]; then
  running_apps="$("${next[@]}" ps --status running -q "${services[@]}" 2>/dev/null || true)"
  [[ -z "$running_apps" ]] || { echo 'ZENTRO_BASELINE_REQUIRED' >&2; exit 1; }
fi

require_private_file() {
  [[ -f "$1" && ! -L "$1" && "$(stat -c '%u:%a' "$1")" == 0:600 ]]
}
for service in s1 s2 s3 s4 s5 keycloak; do
  require_private_file "$runtime_dir/secrets/$service.env" || {
    echo "ZENTRO_CONFIG_INVALID: secrets/$service.env" >&2; exit 1;
  }
done
require_private_file "$runtime_dir/release.env" || { echo 'ZENTRO_CONFIG_INVALID: release.env' >&2; exit 1; }
require_private_file /opt/zentro/secrets/tracking-probe.env || {
  echo 'ZENTRO_CONFIG_INVALID: tracking probe fixture' >&2; exit 1;
}
for path in /opt/zentro/bin/check-tracking-sse /opt/zentro/bin/tracking-probe-token; do
  [[ -f "$path" && ! -L "$path" && -x "$path" && "$(stat -c '%u:%a' "$path")" == 0:750 ]] || {
    echo 'ZENTRO_TRACKING_PROBE_SETUP_INVALID' >&2; exit 1;
  }
done
[[ -d /opt/zentro/data/kafka && -d /opt/zentro/data/caddy/data && -d /opt/zentro/data/caddy/config ]] || {
  echo 'ZENTRO_DATA_PATHS_MISSING' >&2; exit 1;
}
docker info >/dev/null 2>&1 || { echo 'ZENTRO_DOCKER_UNAVAILABLE' >&2; exit 1; }
docker_root="$(docker info --format '{{.DockerRootDir}}')"
df -Pk /opt/zentro "$docker_root" | awk 'NR > 1 && $4 < 8388608 { exit 1 }' || {
  echo 'ZENTRO_DISK_CAPACITY_FAILED' >&2; exit 1;
}
awk '/^MemTotal:/ { found=1; if ($2 < 12582912) exit 1 } END { if (!found) exit 1 }' /proc/meminfo || {
  echo 'ZENTRO_MEMORY_CAPACITY_FAILED' >&2; exit 1;
}
"${next[@]}" config --quiet >/dev/null 2>&1 || { echo 'ZENTRO_COMPOSE_CONFIG_FAILED' >&2; exit 1; }

api=https://zentro-production.indiasouthcentral.cloudapp.azure.com
issuer="$api/auth/realms/zentro"
origin=https://zentro.jeyakumaranpiratheepan120.workers.dev
curl_https=(curl -fsS --connect-timeout 4 --max-time 8 --retry 5 --retry-delay 5 --retry-all-errors)
curl_status=(curl -fsS --connect-timeout 4 --max-time 8 --retry 5 --retry-delay 5)

verify_identity() {
  if ! "${curl_https[@]}" "$issuer/.well-known/openid-configuration" |
    jq -e --arg issuer "$issuer" '.issuer == $issuer and .token_endpoint == ($issuer + "/protocol/openid-connect/token") and .jwks_uri == ($issuer + "/protocol/openid-connect/certs")' >/dev/null; then
    failure_reason='OIDC discovery'; return 1
  fi
  if ! "${curl_https[@]}" "$issuer/protocol/openid-connect/certs" | jq -e '.keys | type == "array" and length > 0' >/dev/null; then
    failure_reason='OIDC JWKS'; return 1
  fi
}

expect_status() {
  local path="$1" expected="$2" actual
  actual="$("${curl_status[@]}" -o /dev/null -w '%{http_code}' "$api$path")" || true
  if [[ ! "$actual" =~ ^[0-9]{3}$ ]]; then
    failure_reason="API $path request"; return 1
  fi
  if [[ "$actual" != "$expected" ]]; then failure_reason="API $path expected $expected got $actual"; return 1; fi
}

verify_release() {
  local path
  verify_identity || return 1
  for path in /auth/admin/realms /auth/health /auth/realms/master /actuator/health; do
    expect_status "$path" 404 || return 1
  done
  expect_status /api/v1/parcels 401 || return 1
  if ! "${curl_https[@]}" -D "$diagnostics/headers" -o /dev/null -X OPTIONS "$api/api/v1/parcels" \
    -H "Origin: $origin" -H 'Access-Control-Request-Method: GET'; then
    failure_reason='CORS preflight request'; return 1
  fi
  if ! tr -d '\r' < "$diagnostics/headers" | grep -Fix "access-control-allow-origin: $origin" >/dev/null; then
    failure_reason='CORS allow-origin'; return 1
  fi
  if ! timeout 90 /opt/zentro/bin/check-tracking-sse "$api" >/dev/null 2>&1; then
    failure_reason='tracking SSE'; return 1
  fi
}

capture_diagnostics() {
  local stack_name="$1" service container
  local -n stack="$stack_name"
  log "===== $stack_name compose ps ====="
  "${stack[@]}" ps -a >&3 2>&1 || true
  for service in "${repositories[@]}"; do
    while IFS= read -r container; do
      [[ -n "$container" ]] || continue
      log "===== $service container $container last 50 lines ====="
      docker logs --tail 50 "$container" 2>&1 | redact >&3 || true
    done < <("${stack[@]}" ps -a -q "$service" 2>/dev/null || true)
  done
}

start_stack() {
  local stack_name="$1"
  local stack_tag="$tag"
  local -n stack="$stack_name"
  failure_reason=''
  [[ "$stack_name" != current ]] || stack_tag="$(sed -n 's/^IMAGE_TAG=//p' "$previous")"
  if [[ "$stack_name" == current ]] && ! run_logged env "IMAGE_TAG=$stack_tag" "${stack[@]}" pull; then
    failure_reason='rollback image pull'; return 1
  fi
  if ! run_logged env "IMAGE_TAG=$stack_tag" "${stack[@]}" up -d --no-deps --wait --wait-timeout 180 "${infrastructure[@]}"; then
    failure_reason='infrastructure container health'; return 1
  fi
  if ! run_logged "${stack[@]}" run --rm --no-deps kafka-topics; then
    failure_reason='Kafka topic initialization'; return 1
  fi
  if ! run_logged "${stack[@]}" exec -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile; then
    failure_reason='Caddy config validation'; return 1
  fi
  if ! run_logged env "IMAGE_TAG=$stack_tag" "${stack[@]}" up -d --no-deps --wait --wait-timeout 180 "${services[@]}"; then
    local service container health
    for service in "${services[@]}"; do
      container="$("${stack[@]}" ps -q "$service" 2>/dev/null || true)"
      health='missing'
      if [[ -n "$container" ]]; then health="$(docker inspect --format '{{.State.Health.Status}}' "$container" 2>/dev/null || echo unknown)"; fi
      if [[ "$health" != healthy ]]; then failure_reason="$service /actuator/health ($health)"; break; fi
    done
    [[ -n "$failure_reason" ]] || failure_reason='application container health'
    return 1
  fi
  verify_release
}

log "Deployment started for image tag ${tag:0:12}"
if ! run_logged env "IMAGE_TAG=$tag" "${next[@]}" pull; then
  capture_diagnostics next
  log "ZENTRO_IMAGE_PULL_FAILED: compose pull, log=${log_file##*/}"
  echo "ZENTRO_IMAGE_PULL_FAILED: compose pull, log=${log_file##*/}" >&2
  exit 1
fi

if ! { start_stack next; } 1>&3 2>&3; then
  candidate_reason="$failure_reason"
  capture_diagnostics next
  if [[ -s "$previous" ]]; then
    if { start_stack current; } 1>&3 2>&3; then
      log "Rollback succeeded to $(sed -n 's/^IMAGE_TAG=//p' "$previous")"
      log "ZENTRO_CANDIDATE_HEALTH_FAILED: $candidate_reason, rollback=ok, log=${log_file##*/}"
      echo "ZENTRO_ROLLBACK_OK; ZENTRO_CANDIDATE_HEALTH_FAILED: $candidate_reason, rollback=ok, log=${log_file##*/}" >&2
    else
      rollback_reason="$failure_reason"
      capture_diagnostics current
      log "ZENTRO_CANDIDATE_HEALTH_FAILED: $candidate_reason, rollback=failed ($rollback_reason), log=${log_file##*/}"
      echo "ZENTRO_ROLLBACK_FAILED: $rollback_reason; ZENTRO_CANDIDATE_HEALTH_FAILED: $candidate_reason, rollback=failed ($rollback_reason), log=${log_file##*/}" >&2
    fi
  else
    "${next[@]}" stop "${services[@]}" >&3 2>&1 || true
    log "ZENTRO_CANDIDATE_HEALTH_FAILED: $candidate_reason, first-release-apps-stopped, log=${log_file##*/}"
    echo "ZENTRO_INITIAL_APPS_STOPPED; ZENTRO_CANDIDATE_HEALTH_FAILED: $candidate_reason, first-release-apps-stopped, log=${log_file##*/}" >&2
  fi
  exit 1
fi

if [[ -s "$previous" ]]; then cp -- "$previous" "$runtime_dir/images.previous.env"; chmod 0600 "$runtime_dir/images.previous.env"; fi
mv -- "$candidate" "$state_file"
chmod 0600 "$state_file"
log "Deployment succeeded for image tag ${tag:0:12}"
echo ZENTRO_DEPLOY_OK
