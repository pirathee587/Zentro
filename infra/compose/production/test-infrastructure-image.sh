#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
case "$1" in
  caddy) docker run --rm --env-file release.env.example -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" "$2" caddy validate --config /etc/caddy/Caddyfile ;;
  keycloak)
    # Run the image under Docker's own health runner with the exact healthcheck command from compose.yml and
    # the production HTTP/management paths. start-dev uses its built-in dev database (no Supabase access).
    health="$(docker compose --env-file release.env.example -f compose.yml config --format json --no-env-resolution |
      jq -ce '.services.keycloak.healthcheck.test')"
    jq -e '.[0] == "CMD" and .[1] == "/bin/bash"' <<< "$health" >/dev/null || { echo "Keycloak healthcheck must exec /bin/bash"; exit 1; }
    fixture="$(mktemp)"
    trap 'docker compose -p keycloak-fixture -f "$fixture" down -v >/dev/null 2>&1; rm -f -- "$fixture"' EXIT
    jq -n --arg image "$2" --argjson test "$health" '{services: {keycloak: {image: $image,
      command: ["start-dev", "--http-host=0.0.0.0"], ports: ["127.0.0.1:8080:8080"],
      environment: {KC_HTTP_RELATIVE_PATH: "/auth", KC_HTTP_MANAGEMENT_RELATIVE_PATH: "/", KC_HEALTH_ENABLED: "true"},
      healthcheck: {test: $test, interval: "5s", timeout: "5s", retries: 36, start_period: "10s"}}}}' > "$fixture"
    docker compose -p keycloak-fixture -f "$fixture" up -d --wait --wait-timeout 240 ||
      { docker compose -p keycloak-fixture -f "$fixture" logs --tail 80; docker inspect --format '{{json .State.Health}}' keycloak-fixture-keycloak-1; exit 1; }
    [[ "$(docker inspect --format '{{.State.Health.Status}}' keycloak-fixture-keycloak-1)" == healthy ]]
    curl --fail --retry 10 --retry-delay 3 --retry-all-errors http://127.0.0.1:8080/auth/realms/master/.well-known/openid-configuration >/dev/null
    # Regression guard: the same probe through the image's BusyBox /bin/sh (the old CMD-SHELL form) cannot work.
    ! docker exec keycloak-fixture-keycloak-1 /bin/sh -c 'exec 3<>/dev/tcp/127.0.0.1/9000' 2>/dev/null ;;
  kafka)
    docker network create fixture
    trap 'docker rm -fv kafka >/dev/null; docker network rm fixture >/dev/null' EXIT
    docker run -d --name kafka --network fixture -e CLUSTER_ID=MkU3OEVBNTcwNTJENDM2Qk -e KAFKA_NODE_ID=1 -e KAFKA_PROCESS_ROLES=broker,controller -e KAFKA_CONTROLLER_QUORUM_VOTERS=1@kafka:9093 -e KAFKA_CONTROLLER_LISTENER_NAMES=CONTROLLER -e KAFKA_LISTENERS=INTERNAL://:9092,CONTROLLER://:9093 -e KAFKA_ADVERTISED_LISTENERS=INTERNAL://kafka:9092 -e KAFKA_LISTENER_SECURITY_PROTOCOL_MAP=INTERNAL:PLAINTEXT,CONTROLLER:PLAINTEXT -e KAFKA_INTER_BROKER_LISTENER_NAME=INTERNAL "$2"
    timeout 120 bash -c 'until docker exec kafka kafka-broker-api-versions --bootstrap-server kafka:9092 >/dev/null 2>&1; do sleep 3; done' || { docker logs --tail 60 kafka; docker exec kafka kafka-broker-api-versions --bootstrap-server kafka:9092; exit 1; }
    docker exec kafka kafka-topics --bootstrap-server kafka:9092 --create --topic fixture --partitions 1 --replication-factor 1 ;;
esac
