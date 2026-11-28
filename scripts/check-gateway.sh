#!/usr/bin/env bash
set -euo pipefail

logs="$(mktemp -d)"
pids=()

cleanup() {
  local status="$?"
  if (( status != 0 )); then
    for log in "$logs"/*.log; do
      [[ -f "$log" ]] && { printf '\n--- %s ---\n' "$log"; cat "$log"; }
    done
  fi
  for pid in "${pids[@]}"; do
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  done
}
trap cleanup EXIT

export NACOS_ENABLED=false
export SPRING_PROFILES_ACTIVE=local
export SERVER_ADDRESS=127.0.0.1

SERVER_PORT=18083 java -jar backend/ride/target/ride-service-0.1.0-SNAPSHOT.jar >"$logs/ride.log" 2>&1 &
pids+=("$!")
SERVER_PORT=18080 RIDE_SERVICE_URI=http://127.0.0.1:18083 \
  java -jar backend/gateway/target/gateway-service-0.1.0-SNAPSHOT.jar >"$logs/gateway.log" 2>&1 &
pids+=("$!")

for ((attempt=0; attempt<60; attempt++)); do
  if result="$(curl --silent --fail --max-time 2 http://127.0.0.1:18080/api/ride)" &&
     jq -e '.service == "ride-service" and .stage == "scaffold"' <<<"$result" >/dev/null; then
    printf 'Gateway forwarded /api/ride successfully.\n'
    exit 0
  fi
  for pid in "${pids[@]}"; do
    kill -0 "$pid" 2>/dev/null || exit 1
  done
  sleep 1
done

printf 'Gateway smoke check timed out.\n' >&2
exit 1
