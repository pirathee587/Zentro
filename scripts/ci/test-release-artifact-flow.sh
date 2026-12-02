#!/usr/bin/env bash
# Regression test for the production image archive hand-off between production.yml and image-security.yml.
# Evaluates the committed job/step conditions for every release trigger, so that whenever the publish job
# runs, the reusable scan workflow has uploaded production-images (and verification-only runs do not).
# Requires bash, python3 and mikefarah yq v4 (preinstalled on GitHub-hosted Ubuntu runners).
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
yq -o=json '.' .github/workflows/production.yml > "$work/production.json"
yq -o=json '.' .github/workflows/image-security.yml > "$work/image-security.json"
yq -o=json '.' .github/workflows/kafka-candidate.yml > "$work/kafka-candidate.json"
yq -o=json 'explode(.)' infra/compose/production/compose.yml > "$work/production-compose.json"

python3 -I - "$work/production.json" "$work/image-security.json" "$work/kafka-candidate.json" \
  "$work/production-compose.json" <<'PY'
import json, re, sys

production = json.load(open(sys.argv[1]))
scan = json.load(open(sys.argv[2]))
kafka_candidate = json.load(open(sys.argv[3]))
jobs = production["jobs"]
failures = []

def check(name, condition):
    print(("PASS  " if condition else "FAIL  ") + name)
    if not condition:
        failures.append(name)

TOKEN = re.compile(r"\s*(\(|\)|&&|\|\||!=|==|!|'[^']*'|true|false|null|[A-Za-z_][A-Za-z0-9_.-]*)")

def evaluate(expression, context):
    """Evaluate the GitHub expression subset used by these conditions."""
    expression = expression.strip()
    if expression.startswith("${{") and expression.endswith("}}"):
        expression = expression[3:-2]
    out, position = [], 0
    while position < len(expression.rstrip()):
        match = TOKEN.match(expression, position)
        if not match:
            raise ValueError(f"unsupported expression syntax: {expression!r}")
        token = match.group(1); position = match.end()
        if token in ("(", ")", "==", "!="): out.append(token)
        elif token == "&&": out.append(" and ")
        elif token == "||": out.append(" or ")
        elif token == "!": out.append(" not ")
        elif token in ("true", "false", "null"): out.append({"true": "True", "false": "False", "null": "None"}[token])
        elif token.startswith("'"): out.append(repr(token[1:-1]))
        elif token in context: out.append(repr(context[token]))
        elif token.startswith("inputs."): out.append("None")
        else: raise ValueError(f"unknown context value {token!r}")
    return bool(eval("".join(out), {"__builtins__": {}}, {}))

upload = next(step for step in scan["jobs"]["scan"]["steps"]
              if step.get("with", {}).get("name") == "production-images")
archive_with = jobs["build-images"]["with"]["archive_images"]
save_script = next(step["run"] for step in scan["jobs"]["scan"]["steps"] if step.get("name") == "Build production images")

check("archive upload does not depend on the caller's event name", "event_name" not in upload["if"])
check("archive upload fails when the tarball is missing", upload["with"].get("if-no-files-found") == "error")
check("tarball is written exactly when archive_images is true",
      '"${{ inputs.archive_images }}" == true' in save_script and "production-images.tar.gz" in save_script)
publish_steps = jobs["publish"]["steps"]
check("publish needs the scan workflow", "build-images" in jobs["publish"]["needs"])
check("publish downloads production-images first, without continue-on-error",
      publish_steps[0].get("with", {}).get("name") == "production-images" and not publish_steps[0].get("continue-on-error"))

scenarios = {
    "automatic push to main": {"github.event_name": "push"},
    "manual publication": {"github.event_name": "workflow_dispatch", "inputs.publish_images": True,
                           "inputs.deploy_backend": False},
    "manual publication and deployment": {"github.event_name": "workflow_dispatch", "inputs.publish_images": True,
                                          "inputs.deploy_backend": True},
    "manual verification only": {"github.event_name": "workflow_dispatch", "inputs.publish_images": False,
                                 "inputs.deploy_backend": False},
    "manual deployment of an earlier publication": {"github.event_name": "workflow_dispatch",
                                                    "inputs.publish_images": False, "inputs.deploy_backend": True},
}
expected_upload = {"automatic push to main": True, "manual publication": True,
                   "manual publication and deployment": True, "manual verification only": False,
                   "manual deployment of an earlier publication": False}
for name, context in scenarios.items():
    context = {"github.ref": "refs/heads/main", **context}
    scan_runs = evaluate(jobs["build-images"]["if"], context)
    archive = evaluate(archive_with, context)
    # In a reusable workflow, github.event_name is the caller's event.
    uploads = scan_runs and evaluate(upload["if"], {"github.event_name": context["github.event_name"],
                                                    "inputs.archive_images": archive})
    publish_runs = evaluate(jobs["publish"]["if"], context)
    check(f"{name}: production-images uploaded = {expected_upload[name]}", uploads == expected_upload[name])
    check(f"{name}: publish never runs without the uploaded archive", not publish_runs or uploads)

# The scan workflow's own pull_request trigger has no inputs and must never archive images.
check("pull request scans do not upload production-images",
      not evaluate(upload["if"], {"github.event_name": "pull_request"}))

# Stable Kafka: releases reuse the pinned, approved image; pull requests still build kafka.Dockerfile.
build_step = next(step for step in scan["jobs"]["scan"]["steps"] if step.get("name") == "Build production images")
from_dockerfile = build_step.get("env", {}).get("KAFKA_FROM_DOCKERFILE", "")
check("Kafka source is chosen by an explicit step condition", from_dockerfile.startswith("${{"))
for name, context in scenarios.items():
    check(f"{name}: Kafka is the pinned image, not a rebuild",
          not evaluate(from_dockerfile, {"github.event_name": context["github.event_name"]}))
check("pull requests build and test kafka.Dockerfile", evaluate(from_dockerfile, {"github.event_name": "pull_request"}))
pinned_branch, _, built_branch = save_script.partition('bash "$directory/use-pinned-kafka.sh" "$registry" "$tag" release-scans')
check("pinned Kafka is used exactly when not building from the Dockerfile",
      pinned_branch.rstrip().endswith('if [[ "$service" == kafka && "$KAFKA_FROM_DOCKERFILE" != true ]]; then')
      and built_branch.lstrip().startswith("else") and "docker buildx build" in re.split(r"\n\s*fi\n", built_branch, maxsplit=1)[0])
check("pinned Kafka still runs the infrastructure image test and the vulnerability scan",
      save_script.index("use-pinned-kafka.sh") < save_script.index('test-infrastructure-image.sh" "$service" "$tag"')
      and "--severity HIGH,CRITICAL --exit-code 1" in save_script)
check("scan verifies the pinned image against the registry's manifest bytes",
      'cp "release-scans/$service.manifest.json" release-scans/scanned-manifest.tmp' in save_script
      and '.Metadata.ImageID == $config' in save_script)
publish_script = next(step["run"] for step in publish_steps if step.get("name") == "Publish digest manifest")
kafka_publish, _, other_publish = publish_script.partition('if [[ "$service" == kafka ]]; then')[2].partition("else")
check("publish carbon-copies the pinned Kafka manifest instead of pushing a re-encoded image",
      "docker buildx imagetools create --prefer-index=false" in kafka_publish and "docker push" not in kafka_publish
      and '."zentro.pinned" == true' in kafka_publish and "docker push" in re.split(r"\n\s*fi\n", other_publish, maxsplit=1)[0])
check("publish still keeps existing commit tags and checks digest and scanned config",
      "Keep an existing commit tag immutable" in publish_script
      and '"$digest" == "$expected_manifest"' in publish_script and '"$remote_config" == "$scanned_config"' in publish_script)
pin = open("infra/compose/production/candidates/kafka.image").read()
check("candidates/kafka.image is one registry manifest digest",
      re.fullmatch(r"ghcr\.io/pirathee587/zentro/kafka@sha256:[a-f0-9]{64}\n", pin) is not None)
candidate_jobs = kafka_candidate["jobs"]
candidate_steps = candidate_jobs["candidate"]["steps"]
candidate_build = next(step for step in candidate_steps
                       if step.get("name") == "Build, test and scan the patched Kafka candidate")
publish_job = candidate_jobs["publish"]
publish_script = next(step["run"] for step in publish_job["steps"]
                      if step.get("name") == "Publish with a unique run tag and verify the immutable digest")
check("patched Kafka publication is manual and defaults off",
      set(kafka_candidate["on"]) == {"workflow_dispatch"}
      and kafka_candidate["on"]["workflow_dispatch"]["inputs"]["publish"]["default"] is False)
check("Kafka candidate builds the existing patched Dockerfile and runs the fixture",
      "infra/compose/production/candidates/kafka.Dockerfile" in candidate_build["run"]
      and 'test-infrastructure-image.sh kafka "$tag"' in candidate_build["run"])
check("Kafka candidate uses the approved Trivy pin and HIGH/CRITICAL gate",
      "(docker.io/)?aquasec/trivy@sha256:" in candidate_steps[1]["run"]
      and "--severity HIGH,CRITICAL --exit-code 1" in candidate_build["run"])
check("Kafka publication requires explicit opt-in and its protected environment",
      "inputs.publish" in publish_job["if"] and "refs/heads/main" in publish_job["if"]
      and publish_job["environment"] == "kafka-publication"
      and publish_job["needs"] == "candidate")
check("Kafka publication revalidates scan output and records the digest-pinned manifest",
      "sha256sum -c kafka.image.tar.sha256" in publish_script
      and "kafka.vulnerabilities.json" in publish_script
      and "kafka.published-manifest.json" in publish_script
      and "kafka.image" in publish_script)
production_compose = json.load(open(sys.argv[4]))
s5_service = production_compose["services"]["notification-integration-service"]
check("production Compose leaves webhook delivery to secrets/s5.env (never forced on)",
      "WEBHOOKS_ENABLED" not in s5_service["environment"]
      and s5_service["env_file"] == "./secrets/s5.env")
check("webhook delivery defaults to off when WEBHOOKS_ENABLED is unset",
      "${WEBHOOKS_ENABLED:false}" in open(
          "backend/notification-integration-service/src/main/resources/application.yml").read()
      and "\nWEBHOOKS_ENABLED=false\n" in open("backend/notification-integration-service/.env.example").read())
check("S5 health gate uses readiness so failing merchant endpoints cannot fail a release",
      s5_service["healthcheck"]["test"][-1] == "http://127.0.0.1:8085/actuator/health/readiness")

if failures:
    sys.exit(f"{len(failures)} release artifact check(s) failed")
print("release artifact flow: all checks passed")
PY

# Behaviour of use-pinned-kafka.sh against a mocked docker (no registry access).
mkdir -p "$work/kafka/candidates" "$work/kafka/bin" "$work/kafka/scans"
cp infra/compose/production/use-pinned-kafka.sh "$work/kafka/"
cat > "$work/kafka/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -e
case "$1" in
  buildx) [[ "$2 $3 $5" == "imagetools inspect --raw" ]]; cat "$MANIFEST" ;;
  pull) [[ -z "${PULL_FAIL:-}" ]]; echo "pull $3" >> "$DOCKER_LOG" ;;
  tag) echo "tag $2 $3" >> "$DOCKER_LOG" ;;
  *) exit 1 ;;
esac
MOCK
chmod 755 "$work/kafka/bin/docker"
export PATH="$work/kafka/bin:$PATH" DOCKER_LOG="$work/kafka/docker.log" MANIFEST="$work/kafka/manifest"
registry=ghcr.io/pirathee587/zentro tag=ghcr.io/pirathee587/zentro/kafka:0123456789abcdef0123456789abcdef01234567
manifest() { jq -cn --arg type "$1" '{schemaVersion: 2, mediaType: $type,
  config: {digest: "sha256:\("c" * 64)"}, layers: []}' > "$MANIFEST"; }
pin_to() { printf '%s/kafka@sha256:%s\n' "${2:-$registry}" "$1" > "$work/kafka/candidates/kafka.image"; }
hash_of() { sha256sum < "$MANIFEST" | cut -d' ' -f1; }
run_pin() { rm -f "$DOCKER_LOG" "$work/kafka/scans"/*; bash "$work/kafka/use-pinned-kafka.sh" "$registry" "$tag" "$work/kafka/scans" >/dev/null 2>&1; }
result() { if [[ $2 == "$3" ]]; then echo "PASS  $1"; else echo "FAIL  $1"; exit 1; fi; }

manifest application/vnd.docker.distribution.manifest.v2+json; pin_to "$(hash_of)"
run_pin && ok=yes || ok=no
result "pinned Kafka is pulled by digest, tagged for the commit and recorded" "$ok $(tr '\n' ' ' < "$DOCKER_LOG" 2>/dev/null)" \
  "yes pull $registry/kafka@sha256:$(hash_of) tag $registry/kafka@sha256:$(hash_of) $tag "
result "build record carries the registry manifest digest" \
  "$(jq -c . "$work/kafka/scans/kafka.build.json")" "{\"containerimage.digest\":\"sha256:$(hash_of)\",\"zentro.pinned\":true}"
result "registry manifest bytes are kept for the scan check" "$(cmp -s "$MANIFEST" "$work/kafka/scans/kafka.manifest.json" && echo same)" same
manifest application/vnd.oci.image.manifest.v1+json; pin_to "$(hash_of)"
run_pin && ok=yes || ok=no; result "OCI image manifests are accepted" "$ok" yes

manifest application/vnd.docker.distribution.manifest.v2+json; pin_to "$(hash_of)"; printf ' ' >> "$MANIFEST"
run_pin && ok=yes || ok=no; result "manifest bytes not matching the pinned digest are rejected before pulling" "$ok $([[ -f $DOCKER_LOG ]] && echo pulled || echo not-pulled)" "no not-pulled"
manifest application/vnd.oci.image.index.v1+json; pin_to "$(hash_of)"
run_pin && ok=yes || ok=no; result "an image index (multi-platform or wrapped) is rejected" "$ok" no
manifest application/vnd.docker.distribution.manifest.v2+json; pin_to "$(hash_of)" ghcr.io/someone-else/zentro
run_pin && ok=yes || ok=no; result "a pin outside this repository's registry is rejected" "$ok" no
printf 'ghcr.io/pirathee587/zentro/kafka:latest\n' > "$work/kafka/candidates/kafka.image"
run_pin && ok=yes || ok=no; result "a mutable tag instead of a digest is rejected" "$ok" no
pin_to "$(hash_of)"; export PULL_FAIL=1
run_pin && ok=yes || ok=no; result "a failed pull stops the release" "$ok" no
unset PULL_FAIL
rm -rf -- "$work/kafka"
echo "pinned Kafka helper: all checks passed"
