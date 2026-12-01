#!/usr/bin/env bash
# Optional outbound-polling fallback for approved GitHub Deployment records.
# Install as /opt/zentro/bin/deploy-agent (root:root 0750); no credential or token is printed.
set -Eeuo pipefail
umask 077

root="${ZENTRO_AGENT_ROOT:-/opt/zentro}"
repo=pirathee587/Zentro
api="https://api.github.com/repos/$repo"
registry=ghcr.io/pirathee587/zentro
task=zentro-vm-deploy
environment=production-vm
workflow=.github/workflows/production.yml
token_file="$root/secrets/github-deploy.env"
state_dir="$root/data/deploy-agent"
deploy="$root/bin/deploy-app-images"
max_attempts=5
services=(api-gateway identity-partner-service parcel-pricing-service dispatch-courier-service
  tracking-reporting-service notification-integration-service keycloak caddy)

[[ $EUID == 0 ]] || { echo 'deploy-agent: must run as root' >&2; exit 1; }
install -d -o root -g root -m 0700 "$state_dir/attempts" "$state_dir/final" "$state_dir/done"
exec 8> "$state_dir/agent.lock"
flock -n 8 || exit 0
[[ -f "$token_file" && ! -L "$token_file" && "$(stat -c '%u:%a' "$token_file")" == 0:600 ]] || {
  echo "deploy-agent: $token_file must exist as root:root 0600" >&2; exit 1;
}
token="$(sed -n 's/^GITHUB_DEPLOY_TOKEN=//p' "$token_file")"
[[ "$token" =~ ^(github_pat_|ghp_)[A-Za-z0-9_]+$ ]] || { echo 'deploy-agent: invalid token format' >&2; exit 1; }
work="$(mktemp -d "$state_dir/work.XXXXXX")"
trap 'rm -f -- "$work"/*; rmdir -- "$work"' EXIT

github() { # URL [curl args...]; token travels in curl config on stdin, never in argv.
  local url="$1"; shift
  printf 'header = "Authorization: Bearer %s"\n' "$token" |
    curl -fsS --proto '=https' --connect-timeout 10 --max-time 60 --retry 3 --retry-delay 5 \
      -K - -H 'Accept: application/vnd.github+json' \
      -H 'X-GitHub-Api-Version: 2022-11-28' "$@" "$url"
}
report() {
  local id="$1" state="$2" description="$3" log_url="${4:-}"
  jq -nc --arg state "$state" --arg description "${description:0:140}" --arg log "$log_url" \
    '{state: $state, description: $description, auto_inactive: true} + (if $log == "" then {} else {log_url: $log} end)' \
    > "$work/status.json"
  github "$api/deployments/$id/statuses" -X POST --data-binary "@$work/status.json" -o /dev/null
}
mark_done() {
  local id="$1"
  : > "$state_dir/done/$id.new"
  mv -f -- "$state_dir/done/$id.new" "$state_dir/done/$id"
}
finalize() { # Persist the intended outcome first; retry reporting it without repeating deployment.
  local id="$1" state="$2" description="$3" log_url="${4:-}" result="$state_dir/final/$1"
  jq -nc --arg state "$state" --arg description "${description:0:140}" --arg log "$log_url" \
    '{state: $state, description: $description, log_url: $log}' > "$result.new"
  mv -f -- "$result.new" "$result"
  if report "$id" "$state" "$description" "$log_url"; then mark_done "$id"; return 0; fi
  echo "deploy-agent: could not report final status for deployment $id; will retry" >&2
  return 1
}
retryable() { # A failure before a final outcome can be safely recorded is retried on the next timer tick.
  local id="$1" reason="$2" attempt_file="$state_dir/attempts/$1" attempts=0
  [[ -f "$attempt_file" ]] && attempts="$(cat "$attempt_file")"
  [[ "$attempts" =~ ^[0-9]+$ ]] || attempts=0
  attempts=$((attempts + 1))
  printf '%s\n' "$attempts" > "$attempt_file.new"
  mv -f -- "$attempt_file.new" "$attempt_file"
  if (( attempts >= max_attempts )); then
    finalize "$id" failure "Gave up after $max_attempts attempts: $reason" "${run_url:-}" || exit 1
    mark_done "$id"
    exit 0
  fi
  echo "deploy-agent: retryable failure for deployment $id (attempt $attempts/$max_attempts): $reason" >&2
  exit 1
}
reject() {
  local id="$1" reason="$2"
  finalize "$id" failure "Rejected by VM agent: $reason" "${run_url:-}" || exit 1
  exit 1
}

if ! deployments="$(github "$api/deployments?environment=$environment&task=$task&per_page=100")"; then
  echo 'deploy-agent: GitHub deployment list unavailable; will retry next poll' >&2; exit 1
fi
jq -e 'type == "array"' <<< "$deployments" >/dev/null || {
  echo 'deploy-agent: GitHub deployment list response invalid; will retry next poll' >&2; exit 1;
}
mapfile -t pending < <(jq -r '[.[] | select(.task == "zentro-vm-deploy" and .environment == "production-vm"
  and .payload.mode == "agent")] | sort_by(.id) | .[].id' <<< "$deployments")
(( ${#pending[@]} > 0 )) || exit 0
for candidate in "${pending[@]}"; do
  [[ "$candidate" =~ ^[1-9][0-9]*$ ]] || { echo 'deploy-agent: invalid deployment ID in response' >&2; exit 1; }
done

# Retry saved final outcomes first; a network failure reporting success/failure must not redeploy.
for id in "${pending[@]}"; do
  [[ -e "$state_dir/done/$id" ]] && continue
  result="$state_dir/final/$id"
  if [[ -f "$result" ]]; then
    state="$(jq -r .state "$result")"
    description="$(jq -r .description "$result")"
    log_url="$(jq -r .log_url "$result")"
    if report "$id" "$state" "$description" "$log_url"; then mark_done "$id"; fi
    exit 0
  fi
done

# The oldest live ID runs first so a newer release cannot permanently starve an approved older one.
id=''
for candidate in "${pending[@]}"; do
  [[ -e "$state_dir/done/$candidate" ]] && continue
  id="$candidate"
  break
done
[[ -n "$id" ]] || exit 0
deployment="$(jq -c --argjson id "$id" '.[] | select(.id == $id)' <<< "$deployments")"
if ! current_state="$(github "$api/deployments/$id/statuses?per_page=1" | jq -r '.[0].state // "none"')"; then
  retryable "$id" 'GitHub deployment status unavailable'
fi
case "$current_state" in
  success|failure|error) mark_done "$id"; exit 0 ;;
  none|queued|pending|in_progress) ;;
  *) retryable "$id" 'unrecognized GitHub deployment state' ;;
esac

sha="$(jq -r '.sha // ""' <<< "$deployment")"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || reject "$id" 'invalid commit'
jq -e --arg task "$task" --arg env "$environment" \
  '.creator.login == "github-actions[bot]" and .task == $task and .environment == $env' \
  <<< "$deployment" >/dev/null || reject "$id" 'untrusted deployment record'
created="$(date -d "$(jq -r '.created_at' <<< "$deployment")" +%s)" || retryable "$id" 'invalid deployment timestamp'
(( $(date +%s) - created <= 7200 )) || reject "$id" 'deployment older than two hours'
release_run="$(jq -r '.payload.release_run_id | numbers' <<< "$deployment" 2>/dev/null || true)"
[[ "$release_run" =~ ^[1-9][0-9]*$ ]] || reject "$id" 'missing release run identifier'

if ! github "$api/compare/$sha...main" > "$work/compare.json"; then retryable "$id" 'GitHub commit ancestry check unavailable'; fi
jq -e '.status == "identical" or .status == "ahead"' "$work/compare.json" >/dev/null ||
  reject "$id" 'commit is not on main'
run_url=''
if ! github "$api/actions/runs/$release_run" > "$work/run.json"; then retryable "$id" 'GitHub Actions run unavailable'; fi
jq -e --arg sha "$sha" --arg repo "$repo" --arg path "$workflow" '
  .head_sha == $sha and .head_branch == "main" and .path == $path
  and .repository.full_name == $repo and .head_repository.full_name == $repo
  and (.event == "push" or .event == "workflow_dispatch")' "$work/run.json" >/dev/null ||
  reject "$id" 'release run provenance invalid'
run_url="$(jq -r '.html_url // ""' "$work/run.json")"
if ! github "$api/actions/runs/$release_run/approvals" > "$work/approvals.json"; then
  retryable "$id" 'GitHub approval status unavailable'
fi
jq -e 'any(.[]; .state == "approved" and any(.environments[]; .name == "production"))' \
  "$work/approvals.json" >/dev/null || reject "$id" 'production approval missing'
if ! github "$api/actions/runs/$release_run/jobs?per_page=100" > "$work/jobs.json"; then
  retryable "$id" 'GitHub workflow jobs unavailable'
fi
jq -e 'any(.jobs[]; .name == "build-images" and .conclusion == "success")' "$work/jobs.json" >/dev/null ||
  reject "$id" 'image build job did not succeed'

for service in "${services[@]}"; do
  if ! docker buildx imagetools inspect "$registry/$service:$sha" >/dev/null 2>&1; then
    retryable "$id" "$service commit tag unavailable in GHCR"
  fi
done

attempt_file="$state_dir/attempts/$id"
attempts=0
[[ -f "$attempt_file" ]] && attempts="$(cat "$attempt_file")"
[[ "$attempts" =~ ^[0-9]+$ ]] || attempts=0
attempts=$((attempts + 1))
printf '%s\n' "$attempts" > "$attempt_file.new"; mv -f -- "$attempt_file.new" "$attempt_file"
if (( attempts > max_attempts )); then
  finalize "$id" failure "Gave up after $max_attempts deployment attempts" "$run_url" || exit 1
  exit 1
fi

if ! report "$id" in_progress "VM fallback deploying ${sha:0:12} (attempt $attempts/$max_attempts)" "$run_url"; then
  retryable "$id" 'could not report deployment start to GitHub'
fi
echo "deploy-agent: applying approved image tag ${sha:0:12}"
status=0
output="$("$deploy" "$sha" "$root/infra/compose/production" 2>&1)" || status=$?
marker="$(grep -Eo 'ZENTRO_[A-Z_]+(:[^;]+)?' <<< "$output" | tail -n 1 || true)"
if [[ $status == 0 && "$output" == *ZENTRO_DEPLOY_OK* ]]; then
  finalize "$id" success "ZENTRO_DEPLOY_OK ${sha:0:12}" "$run_url" || exit 1
  echo "deploy-agent: deployment $id succeeded"
else
  reason="${marker:-deployment script failed (exit $status)}"
  if (( attempts >= max_attempts )); then
    finalize "$id" failure "Deployment failed after $max_attempts attempts: $reason" "$run_url" || exit 1
  else
    echo "deploy-agent: deployment $id failed (attempt $attempts/$max_attempts): $reason" >&2
  fi
  exit 1
fi
