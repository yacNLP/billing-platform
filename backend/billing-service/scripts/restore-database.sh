#!/usr/bin/env bash
# Restores a copy into an EMPTY database, in one transaction. It refuses a
# database that already holds tables, so it cannot replace existing data.
# Usage: RESTORE_DATABASE_URL=postgresql://... scripts/restore-database.sh <file>
set -euo pipefail
source "$(dirname "$0")/pg-env.sh"

: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL is required}"
file=${1:?Usage: $0 <file>}

pg_env "$RESTORE_DATABASE_URL"

tables=$(psql --no-psqlrc --tuples-only --no-align --command \
  "SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')")

if [ "$tables" != 0 ]; then
  echo "Refused: this database already holds $tables tables." >&2
  exit 1
fi

# The dump creates the public schema itself when it was changed.
pg_restore --no-owner --no-privileges --file=- "$file" |
  sed -E 's/^CREATE SCHEMA public;$/CREATE SCHEMA IF NOT EXISTS public;/' |
  psql --no-psqlrc --quiet --single-transaction --set ON_ERROR_STOP=1 --output=/dev/null

echo "Restored. Now run prisma/checks/production-check.sql on it."
