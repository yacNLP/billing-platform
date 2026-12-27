#!/usr/bin/env bash
# Writes a compressed copy of a database. It only reads the database.
# Usage: DATABASE_URL=postgresql://... scripts/backup-database.sh <directory>
# Needs a pg_dump at least as recent as the server.
set -euo pipefail
source "$(dirname "$0")/pg-env.sh"
umask 077

: "${DATABASE_URL:?DATABASE_URL is required}"
directory=${1:?Usage: $0 <directory>}
file="$directory/revenueops-$(date -u +%Y%m%dT%H%M%SZ).dump"

mkdir -p "$directory"
trap 'rm -f "$file.partial"' EXIT

pg_env "$DATABASE_URL"

pg_dump --format=custom --no-owner --no-privileges --file="$file.partial"
pg_restore --list "$file.partial" >/dev/null
mv "$file.partial" "$file"

echo "$file"
