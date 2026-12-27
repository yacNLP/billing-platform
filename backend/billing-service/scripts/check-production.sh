#!/usr/bin/env bash
# Shows the state of a database, and writes it to a file to compare it later. It
# only reads the database.
# Usage: DATABASE_URL=postgresql://... scripts/check-production.sh <file>
# Exit code: 0 when nothing blocks the deploy. 3 on a blocking finding, or when the
# check could not finish. Another one when it could not start.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/pg-env.sh

: "${DATABASE_URL:?DATABASE_URL is required}"
file=${1:?Usage: $0 <file>}

pg_env "$DATABASE_URL"

# Without pipefail, the exit code would be the one of tee: always 0.
psql --no-psqlrc --file=prisma/checks/production-check.sql | tee "$file"
