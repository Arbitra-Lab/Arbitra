#!/usr/bin/env bash
# =============================================================================
# backup-verification.sh (issue #657)
# =============================================================================
# Verifies that the backup/restore procedure actually works, instead of just
# trusting that a backup file was produced:
#   1. Runs all migrations against a fresh "source" database.
#   2. Takes a pg_dump backup of it, timing the dump.
#   3. Restores that backup into a separate "restored" database, timing the
#      restore (this is the measured "recovery time").
#   4. Runs the existing TypeORM consistency checker (critical tables,
#      required foreign keys, required unique indexes) against the restored
#      database.
#   5. Fails (non-zero exit) if the restore exceeds RECOVERY_TIME_BUDGET_SEC
#      or the consistency checks fail.
#
# Usage:
#   bash ./scripts/backup-verification.sh
#
# Env vars (defaults match the repo's other DB scripts):
#   DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD
#   RECOVERY_TIME_BUDGET_SEC (default 3600, i.e. the issue's < 1 hour target)
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_USERNAME="${DB_USERNAME:-postgres}"
DB_PASSWORD="${DB_PASSWORD:-password}"
RECOVERY_TIME_BUDGET_SEC="${RECOVERY_TIME_BUDGET_SEC:-3600}"

SUFFIX=$(date +%s)
SOURCE_DB="arbitra_backup_verify_source_${SUFFIX}"
RESTORED_DB="arbitra_backup_verify_restored_${SUFFIX}"
BACKUP_FILE="/tmp/arbitra_backup_verify_${SUFFIX}.sql.gz"

export PGPASSWORD="$DB_PASSWORD"

cleanup() {
  dropdb --if-exists -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USERNAME" "$SOURCE_DB" >/dev/null 2>&1 || true
  dropdb --if-exists -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USERNAME" "$RESTORED_DB" >/dev/null 2>&1 || true
  rm -f "$BACKUP_FILE"
}
trap cleanup EXIT

echo "[1/5] Creating source database ${SOURCE_DB} and running migrations..."
createdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USERNAME" "$SOURCE_DB"
DATABASE_URL="postgres://${DB_USERNAME}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${SOURCE_DB}" \
  pnpm run migration:run

echo "[2/5] Backing up ${SOURCE_DB}..."
dump_start=$(date +%s)
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USERNAME" "$SOURCE_DB" | gzip > "$BACKUP_FILE"
dump_end=$(date +%s)
echo "  Backup completed in $((dump_end - dump_start))s -> ${BACKUP_FILE}"

echo "[3/5] Restoring backup into ${RESTORED_DB}..."
createdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USERNAME" "$RESTORED_DB"
restore_start=$(date +%s)
gunzip -c "$BACKUP_FILE" | psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USERNAME" -d "$RESTORED_DB" -q
restore_end=$(date +%s)
recovery_time_sec=$((restore_end - restore_start))
echo "  Restore completed in ${recovery_time_sec}s"

echo "[4/5] Checking recovery time against budget (${RECOVERY_TIME_BUDGET_SEC}s)..."
if [ "$recovery_time_sec" -gt "$RECOVERY_TIME_BUDGET_SEC" ]; then
  echo "::error::Recovery time ${recovery_time_sec}s exceeded budget of ${RECOVERY_TIME_BUDGET_SEC}s"
  exit 1
fi

echo "[5/5] Running consistency checks against restored database..."
DATABASE_URL="postgres://${DB_USERNAME}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${RESTORED_DB}" \
  pnpm run db:consistency

echo "✓ Backup verification passed (dump $((dump_end - dump_start))s, restore ${recovery_time_sec}s)"
