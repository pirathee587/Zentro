#!/usr/bin/env bash
# Run as root in a disposable, network-disabled Linux container.
set -euo pipefail
[[ ! -e /opt/zentro && ! -e /var/log/zentro ]]
umask 077
export PRODUCTION_DIR=/opt/zentro/infra/compose/production
export ZENTRO_CONFIG_DIR="$PRODUCTION_DIR"
mkdir -p "$PRODUCTION_DIR/secrets" /opt/zentro/{bin,secrets,data/kafka,data/caddy/data,data/caddy/config,mocks} /var/log/zentro
cd "$PRODUCTION_DIR"
touch release.env /opt/zentro/secrets/tracking-probe.env
chmod 600 release.env /opt/zentro/secrets/tracking-probe.env
for service in s1 s2 s3 s4 s5 keycloak; do touch "secrets/$service.env"; chmod 600 "secrets/$service.env"; done

cat > /opt/zentro/bin/check-tracking-sse <<'MOCK'
#!/usr/bin/env bash
[[ "${FAILURE:-}" != sse || "$(cat "$PRODUCTION_DIR/running")" != candidate ]]
MOCK
printf '#!/usr/bin/env bash\nexit 0\n' > /opt/zentro/bin/tracking-probe-token
chmod 750 /opt/zentro/bin/check-tracking-sse /opt/zentro/bin/tracking-probe-token
export PATH="/opt/zentro/mocks:$PATH"

cat > /opt/zentro/mocks/docker <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  info)
    if [[ "${2:-}" == --format ]]; then printf '/opt/zentro\n'; fi ;;
  inspect)
    if [[ "$*" == *State.Health.Status* && "${FAILURE:-}" == startup && "$(cat "$PRODUCTION_DIR/running")" == candidate ]]; then
      printf 'unhealthy\n'
    else
      printf 'healthy\n'
    fi ;;
  logs) printf 'authorization=never-log-this-value\nservice log line\n' ;;
  compose)
    envfile=''
    command=''
    args=("$@")
    for i in "${!args[@]}"; do
      [[ "${args[i]}" == --env-file ]] && envfile="${args[i+1]}"
      case "${args[i]}" in pull|up|run|exec|ps|stop|config) command="${args[i]}"; break;; esac
    done
    tag="$(sed -n 's/^IMAGE_TAG=//p' "$envfile" 2>/dev/null || true)"
    case "$command" in
      config) exit 0 ;;
      pull) [[ "${FAILURE:-}" != pull ]] ;;
      up)
        if [[ "$tag" == "$NEW_TAG" ]]; then printf 'candidate\n' > "$PRODUCTION_DIR/running"; else printf 'previous\n' > "$PRODUCTION_DIR/running"; fi
        if [[ "${FAILURE:-}" == startup && "$tag" == "$NEW_TAG" && "${args[*]}" == *notification-integration-service* ]]; then exit 1; fi ;;
      run|exec) exit 0 ;;
      ps)
        if [[ "${args[*]}" == *'--status running'* && "${FAILURE:-}" == baseline ]]; then printf 'running-app\n';
        elif [[ "${args[*]}" == *'--status running'* ]]; then :
        elif [[ "${args[*]}" == *' -q '* || "${args[*]}" == *' -q '* ]]; then printf 'test-container\n';
        else printf 'compose status\n'; fi ;;
      stop) printf 'stopped\n' > "$PRODUCTION_DIR/running" ;;
    esac ;;
esac
MOCK
cat > /opt/zentro/mocks/curl <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
url=''
header_file=''
args=("$@")
for i in "${!args[@]}"; do
  [[ "${args[i]}" == -D ]] && header_file="${args[i+1]}"
  [[ "${args[i]}" == https://* ]] && url="${args[i]}"
done
running="$(cat "$PRODUCTION_DIR/running" 2>/dev/null || echo none)"
case "$url" in
  */.well-known/openid-configuration)
    [[ "${FAILURE:-}" != discovery || "$running" != candidate ]]
    printf '{"issuer":"test"}' ;;
  */protocol/openid-connect/certs)
    [[ "${FAILURE:-}" != jwks || "$running" != candidate ]]
    printf '{"keys":[{}]}' ;;
  */api/v1/parcels)
    if [[ "${args[*]}" == *OPTIONS* ]]; then
      if [[ "${FAILURE:-}" != cors || "$running" != candidate ]]; then
        printf 'access-control-allow-origin: https://zentro.jeyakumaranpiratheepan120.workers.dev\r\n' > "$header_file"
      fi
      exit 0
    fi
    if [[ "${FAILURE:-}" == https && "$running" == candidate ]]; then printf 502; else printf 401; fi ;;
  */auth/admin/realms|*/auth/health|*/auth/realms/master|*/actuator/health) printf 404 ;;
  *) exit 0 ;;
esac
MOCK
cat > /opt/zentro/mocks/jq <<'MOCK'
#!/usr/bin/env bash
cat >/dev/null
exit 0
MOCK
printf '#!/usr/bin/env bash\nprintf "Filesystem 1024-blocks Used Available Use%% Mounted on\\n/opt 1 1 99999999 1%% /opt\\n/docker 1 1 99999999 1%% /docker\\n"\n' > /opt/zentro/mocks/df
cat > /opt/zentro/mocks/awk <<'MOCK'
#!/usr/bin/env bash
if [[ "${*: -1}" == /proc/meminfo ]]; then exit 0; fi
exec /usr/bin/awk "$@"
MOCK
chmod 750 /opt/zentro/mocks/*

old_tag=1111111111111111111111111111111111111111
NEW_TAG=2222222222222222222222222222222222222222
export NEW_TAG
script="$1"
fixture_dir="$(cd -- "$(dirname -- "$script")" && pwd)"
cp -- "$fixture_dir/compose.yml" "$PRODUCTION_DIR/compose.yml"
run_deploy() { bash "$script" "$NEW_TAG" "$PRODUCTION_DIR"; }
for failure in pull startup https discovery jwks cors sse; do
  printf 'IMAGE_TAG=%s\n' "$old_tag" > images.env
  chmod 600 images.env
  printf 'previous\n' > running
  if output="$(FAILURE="$failure" run_deploy 2>&1)"; then exit 1; fi
  [[ "$(sed -n 's/^IMAGE_TAG=//p' images.env)" == "$old_tag" ]]
  if [[ "$failure" == pull ]]; then
    [[ "$output" == *ZENTRO_IMAGE_PULL_FAILED* ]]
    [[ "$(cat running)" == previous ]]
  else
    [[ "$output" == *ZENTRO_CANDIDATE_HEALTH_FAILED* && "$output" == *ZENTRO_ROLLBACK_OK* ]]
    [[ "$(cat running)" == previous ]]
  fi
  log_file="/var/log/zentro/deploy-$NEW_TAG.log"
  [[ "$(stat -c '%u:%a' "$log_file")" == 0:600 ]]
  grep -q 'compose ps' "$log_file"
  grep -q 'last 50 lines' "$log_file"
  ! grep -q 'never-log-this-value' "$log_file"
  printf 'PASS %s\n' "$failure"
done

rm -f images.env
printf 'previous\n' > running
if output="$(FAILURE=startup run_deploy 2>&1)"; then exit 1; fi
[[ "$output" == *ZENTRO_INITIAL_APPS_STOPPED* && ! -e images.env && "$(cat running)" == stopped ]]
printf 'PASS first-release failure\n'

printf 'IMAGE_TAG=%s\n' "$old_tag" > images.env
chmod 600 images.env
printf 'previous\n' > running
run_deploy | grep -Fx ZENTRO_DEPLOY_OK
[[ "$(sed -n 's/^IMAGE_TAG=//p' images.env)" == "$NEW_TAG" ]]
[[ "$(sed -n 's/^IMAGE_TAG=//p' images.previous.env)" == "$old_tag" ]]
printf 'PASS successful tag update and previous-tag backup\n'

if bash "$script" invalid "$PRODUCTION_DIR"; then exit 1; fi
[[ "$(sed -n 's/^IMAGE_TAG=//p' images.env)" == "$NEW_TAG" ]]
printf 'PASS malformed tag rejected\n'
