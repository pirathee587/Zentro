#!/usr/bin/env bash
# Releases reuse the approved Kafka image named in candidates/kafka.image instead of rebuilding it: a rebuild
# always gets a new digest (fresh layer timestamps), which deploy-app-images.sh rightly refuses for a broker
# with existing data (ZENTRO_KAFKA_UPGRADE_REQUIRED). Changing the pin is a deliberate Kafka migration.
#
#   use-pinned-kafka.sh REGISTRY COMMIT_TAG SCAN_DIR
#
# The pin is a registry manifest digest (not a Docker image ID, which equals the config digest on the classic
# image store). The manifest bytes are fetched from the registry and must hash to that digest; they are
# saved as SCAN_DIR/kafka.manifest.json so the scan step checks the scanned config against them. The image is
# pulled by digest (the daemon verifies every layer) and tagged COMMIT_TAG for testing, scanning and archiving.
set -euo pipefail
registry="$1" tag="$2" scans="$3"
pin_file="$(dirname "$0")/candidates/kafka.image"

pin="$(tr -d '[:space:]' < "$pin_file")"
digest="${pin#*@}"
[[ "${pin%@*}" == "$registry/kafka" && "$digest" =~ ^sha256:[a-f0-9]{64}$ ]] ||
  { echo "kafka.image must be $registry/kafka@sha256:<64 hex>" >&2; exit 1; }

docker buildx imagetools inspect "$pin" --raw > "$scans/kafka.manifest.json"
[[ "sha256:$(sha256sum < "$scans/kafka.manifest.json" | cut -d' ' -f1)" == "$digest" ]] ||
  { echo "registry manifest does not hash to the pinned digest" >&2; exit 1; }
jq -e '(.mediaType == "application/vnd.docker.distribution.manifest.v2+json"
        or .mediaType == "application/vnd.oci.image.manifest.v1+json")
       and (.config.digest | test("^sha256:[a-f0-9]{64}$"))' "$scans/kafka.manifest.json" >/dev/null ||
  { echo "pinned Kafka digest must name a single-platform image manifest" >&2; exit 1; }

docker pull --quiet "$pin" >/dev/null
docker tag "$pin" "$tag"
jq -n --arg digest "$digest" '{"containerimage.digest": $digest, "zentro.pinned": true}' > "$scans/kafka.build.json"
echo "Using pinned Kafka $pin"
