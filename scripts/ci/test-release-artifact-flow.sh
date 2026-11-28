#!/usr/bin/env bash
# Regression test for the production image archive hand-off between production.yml and image-security.yml.
# Evaluates the committed job/step conditions for every release trigger, so that whenever the publish job
# runs, the reusable scan workflow has uploaded production-images (and verification-only runs do not).
# Requires bash, python3 and mikefarah yq v4 (preinstalled on GitHub-hosted Ubuntu runners).
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -f -- "$work"/*.json; rmdir -- "$work"' EXIT
yq -o=json '.' .github/workflows/production.yml > "$work/production.json"
yq -o=json '.' .github/workflows/image-security.yml > "$work/image-security.json"

python3 -I - "$work/production.json" "$work/image-security.json" <<'PY'
import json, re, sys

production = json.load(open(sys.argv[1]))
scan = json.load(open(sys.argv[2]))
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

if failures:
    sys.exit(f"{len(failures)} release artifact check(s) failed")
print("release artifact flow: all checks passed")
PY
