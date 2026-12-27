#!/usr/bin/env bash
# Starts an image of the API against an empty database, and checks that it
# migrates, answers, and runs without privileges.
# Usage: scripts/check-image.sh <image>
set -euo pipefail

image=${1:?Usage: $0 <image>}
name="image-check-$$"

cleanup() {
  docker rm --force "$name-api" "$name-db" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

wait_for() {
  for _ in $(seq 1 30); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "Timed out: $*" >&2
  docker logs "$name-api" >&2 2>/dev/null || true
  return 1
}

docker network create "$name" >/dev/null
docker run --detach --name "$name-db" --network "$name" \
  --env POSTGRES_PASSWORD=check --env POSTGRES_DB=check postgres:15 >/dev/null
# Over TCP: the server that initializes the database only listens on a socket.
wait_for docker exec "$name-db" pg_isready --host 127.0.0.1 --dbname check

run=(docker run --network "$name" --read-only --cap-drop ALL
  --security-opt no-new-privileges
  --env "DATABASE_URL=postgresql://postgres:check@$name-db:5432/check")

"${run[@]}" --rm --tmpfs /tmp "$image" npx prisma migrate deploy

"${run[@]}" --detach --name "$name-api" \
  --env JWT_SECRET=image-check-only --env CORS_ORIGIN=http://localhost \
  --env EMAIL_MODE=noop "$image" >/dev/null
wait_for docker exec "$name-api" wget --quiet --spider http://127.0.0.1:3000/readyz

test "$(docker exec "$name-api" id -u)" != 0
echo "The image migrates, answers, and does not run as root."
