#!/usr/bin/env bash
# Offline tests for deploy-agent.sh. Run as root on Linux with jq, Python, flock and GNU date.
set -euo pipefail
agent="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
[[ $EUID == 0 ]]
base="$(mktemp -d)"
trap 'rm -rf -- "$base"' EXIT
export ZENTRO_AGENT_ROOT="$base/opt" FIX="$base/fixtures" LOG="$base/log"
mkdir -p "$ZENTRO_AGENT_ROOT"/{bin,secrets,data} "$FIX" "$LOG" "$base/mocks"
export PATH="$base/mocks:$PATH"

sha=0123456789abcdef0123456789abcdef01234567
repos=(api-gateway identity-partner-service parcel-pricing-service dispatch-courier-service
  tracking-reporting-service notification-integration-service keycloak caddy)
printf 'GITHUB_DEPLOY_TOKEN=github_pat_%s\n' "$(printf 'A%.0s' {1..40})" > "$ZENTRO_AGENT_ROOT/secrets/github-deploy.env"
chmod 600 "$ZENTRO_AGENT_ROOT/secrets/github-deploy.env"

cat > "$base/mocks/curl" <<'MOCK'
#!/usr/bin/env bash
cat >/dev/null # Discard the curl config containing the token.
url="${*: -1}"
out=''; method=GET; data=''
args=("$@")
for i in "${!args[@]}"; do
  case "${args[i]}" in
    -o) out="${args[i+1]}" ;;
    -X) method="${args[i+1]}" ;;
    --data-binary) data="${args[i+1]#@}" ;;
  esac
done
emit() { if [[ -n "$out" ]]; then cat > "$out"; else cat; fi; }
case "$url" in
  */deployments\?environment=*) emit < "$FIX/deployments.json" ;;
  */deployments/*/statuses\?per_page=1)
    [[ "${FAIL_STATUS_GET:-}" != 1 ]] || exit 22
    id="${url%/statuses?per_page=1}"; id="${id##*/}"
    state="$(awk -v id="$id" '$1 == id { state=$2 } END { print state }' "$LOG/statuses" 2>/dev/null || true)"
    if [[ -z "$state" ]]; then printf '[]' | emit; else printf '[{"state":"%s"}]' "$state" | emit; fi ;;
  */deployments/*/statuses)
    [[ "$method" == POST ]]
    id="${url%/statuses}"; id="${id##*/}"
    state="$(jq -r .state "$data")"
    if [[ "${FAIL_FINAL_REPORT:-}" == 1 && "$state" == failure ]]; then exit 22; fi
    printf '%s %s\n' "$id" "$state" >> "$LOG/statuses"; : | emit ;;
  */compare/*) printf '{"status":"%s"}' "${COMPARE:-ahead}" | emit ;;
  */actions/runs/*/approvals)
    run="${url%/approvals}"; run="${run##*/}"
    if [[ "${MISSING_APPROVAL:-}" == "$run" ]]; then printf '[]' | emit
    else printf '[{"state":"approved","environments":[{"name":"production"}]}]' | emit; fi ;;
  */actions/runs/*/jobs*)
    printf '{"jobs":[{"name":"build-images","status":"completed","conclusion":"success"}]}' | emit ;;
  */actions/runs/*)
    jq -nc --arg sha "${RUN_SHA:-$SHA}" '{head_sha:$sha, head_branch:"main", path:".github/workflows/production.yml",
      repository:{full_name:"pirathee587/Zentro"}, head_repository:{full_name:"pirathee587/Zentro"},
      event:"push", html_url:"https://github.com/pirathee587/Zentro/actions/runs/1"}' | emit ;;
  *) echo "unexpected GitHub URL $url" >&2; exit 22 ;;
esac
MOCK
cat > "$base/mocks/docker" <<'MOCK'
#!/usr/bin/env bash
[[ "$1 $2 $3" == 'buildx imagetools inspect' ]]
service="${4#ghcr.io/pirathee587/zentro/}"
service="${service%%:*}"
[[ "${MISMATCH:-}" != "$service" ]]
printf 'ghcr.io image exists\n'
MOCK
cat > "$ZENTRO_AGENT_ROOT/bin/deploy-app-images" <<'MOCK'
#!/usr/bin/env bash
[[ "$1" == "$SHA" ]]
printf '%s\n' "$1" > "$LOG/deployed-tag"
echo called >> "$LOG/deploy-calls"
if [[ "${DEPLOY_FAIL:-}" == 1 ]]; then echo 'ZENTRO_CANDIDATE_HEALTH_FAILED: api-gateway /actuator/health'; exit 1; fi
echo ZENTRO_DEPLOY_OK
MOCK
chmod 750 "$base/mocks/curl" "$base/mocks/docker" "$ZENTRO_AGENT_ROOT/bin/deploy-app-images"
export SHA="$sha"

deployment() { # ID [creator] [extra payload JSON]
  jq -nc --argjson id "$1" --arg sha "$sha" --arg creator "${2:-github-actions[bot]}" \
    --arg created "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --argjson extra "${3:-{}}" \
    '{id:$id, sha:$sha, task:"zentro-vm-deploy", environment:"production-vm", created_at:$created,
      creator:{login:$creator}, payload:({release_run_id:11, mode:"agent"} + $extra)}'
}
reset() {
  rm -f "$LOG"/* "$FIX/deployments.json"
  find "$ZENTRO_AGENT_ROOT/data/deploy-agent" -type f -delete 2>/dev/null || true
  unset FAIL_STATUS_GET FAIL_FINAL_REPORT COMPARE MISSING_APPROVAL MISMATCH DEPLOY_FAIL RUN_SHA
}
calls() { [[ -f "$LOG/deploy-calls" ]] && wc -l < "$LOG/deploy-calls" | tr -d ' ' || echo 0; }
pass=0
check() { if eval "$2"; then echo "PASS  $1"; pass=$((pass + 1)); else echo "FAIL  $1"; exit 1; fi; }
run_agent() { bash "$agent"; }

reset; deployment 100 > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"
run_agent >/dev/null 2>&1
check 'approved release is deployed and finalized once' '[[ $(calls) == 1 && "$(cat "$LOG/deployed-tag")" == "$SHA" && -e "$ZENTRO_AGENT_ROOT/data/deploy-agent/done/100" ]]'
check 'agent reports in progress then success' '[[ "$(cat "$LOG/statuses")" == $'"'"'100 in_progress\n100 success'"'"' ]]'
run_agent >/dev/null 2>&1
check 'completed deployment is ignored on later polls' '[[ $(calls) == 1 ]]'

reset; deployment 101 'some-user' > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"
! run_agent >/dev/null 2>&1
check 'untrusted deployment creator is rejected and marked done' '[[ $(calls) == 0 && "$(cat "$LOG/statuses")" == "101 failure" && -e "$ZENTRO_AGENT_ROOT/data/deploy-agent/done/101" ]]'

reset; deployment 102 > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"; export MISSING_APPROVAL=11
! run_agent >/dev/null 2>&1
check 'missing production approval is rejected' '[[ $(calls) == 0 && "$(cat "$LOG/statuses")" == "102 failure" ]]'

reset; deployment 103 > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"; export COMPARE=diverged
! run_agent >/dev/null 2>&1
check 'commit outside main is rejected' '[[ $(calls) == 0 && "$(cat "$LOG/statuses")" == "103 failure" ]]'

reset; deployment 104 > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"; export RUN_SHA=fedcba9876543210fedcba9876543210fedcba98
! run_agent >/dev/null 2>&1
check 'wrong workflow commit is rejected' '[[ $(calls) == 0 && "$(cat "$LOG/statuses")" == "104 failure" ]]'

reset; deployment 105 > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"; export MISSING_APPROVAL=11
! run_agent >/dev/null 2>&1
check 'approval lookup failure does not deploy' '[[ $(calls) == 0 ]]'

reset; deployment 106 > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"; export MISMATCH=caddy
for _ in 1 2 3 4; do ! run_agent >/dev/null 2>&1; done
run_agent >/dev/null 2>&1
check 'missing GHCR tag retries five times then reports failure' '[[ $(calls) == 0 && "$(cat "$LOG/statuses")" == "106 failure" && -e "$ZENTRO_AGENT_ROOT/data/deploy-agent/done/106" ]]'

reset; deployment 107 > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"; export FAIL_STATUS_GET=1
for _ in 1 2 3 4; do ! run_agent >/dev/null 2>&1; done
run_agent >/dev/null 2>&1
check 'GitHub API status failure stays retryable up to five attempts' '[[ $(calls) == 0 && "$(cat "$LOG/statuses")" == "107 failure" ]]'

reset; deployment 108 > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"; export DEPLOY_FAIL=1
for _ in 1 2 3 4; do ! run_agent >/dev/null 2>&1; done
! run_agent >/dev/null 2>&1
check 'failed deployment attempts stop at five and report a reason' '[[ $(calls) == 5 && "$(tail -1 "$LOG/statuses")" == "108 failure" && -e "$ZENTRO_AGENT_ROOT/data/deploy-agent/done/108" ]]'

reset; deployment 109 > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"; export FAIL_STATUS_GET=1 FAIL_FINAL_REPORT=1
for _ in 1 2 3 4; do ! run_agent >/dev/null 2>&1; done
! run_agent >/dev/null 2>&1
check 'unreported final status remains pending for retry' '[[ -f "$ZENTRO_AGENT_ROOT/data/deploy-agent/final/109" && ! -e "$ZENTRO_AGENT_ROOT/data/deploy-agent/done/109" ]]'
unset FAIL_STATUS_GET FAIL_FINAL_REPORT
run_agent >/dev/null 2>&1
check 'final status is reported before marking the ID done' '[[ -e "$ZENTRO_AGENT_ROOT/data/deploy-agent/done/109" && "$(tail -1 "$LOG/statuses")" == "109 failure" ]]'

chmod 644 "$ZENTRO_AGENT_ROOT/secrets/github-deploy.env"
reset; deployment 110 > "$FIX/one.json"; jq -s . "$FIX/one.json" > "$FIX/deployments.json"
! run_agent >/dev/null 2>&1
check 'weak token file permissions stop the agent' '[[ $(calls) == 0 ]]'
echo "deploy-agent tests: $pass passed"
