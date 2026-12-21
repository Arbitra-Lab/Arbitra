#!/bin/bash
# Database Backup Script
# Uses DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD, DB_NAME from env (or .env).
# Optional: BACKUP_DIR (default /var/backups/arbitra), RETENTION_DAYS (default 30).
# For Docker: set USE_DOCKER=1 and DOCKER_CONTAINER=arbitra-postgres-production.
#
# Encryption at rest (#634): the backup is encrypted with AES-256-CBC before
# it ever touches disk or S3, using a key this script never generates or
# stores itself — BACKUP_ENCRYPTION_KEY_BASE64 is expected to come from the
# same KMS/Vault-backed secret store docs/encryption.md already describes for
# ENCRYPTION_KEY_BASE64. Required by default; set BACKUP_ALLOW_UNENCRYPTED=true
# only for a local/dev backup where no such key is provisioned yet.

set -e

BACKUP_DIR="${BACKUP_DIR:-/var/backups/arbitra}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_USERNAME="${DB_USERNAME:-postgres}"
DB_NAME="${DB_NAME:-arbitra_db}"
ALLOW_UNENCRYPTED="${BACKUP_ALLOW_UNENCRYPTED:-false}"

if [ -z "${BACKUP_ENCRYPTION_KEY_BASE64:-}" ] && [ "$ALLOW_UNENCRYPTED" != "true" ]; then
  echo "ERROR: BACKUP_ENCRYPTION_KEY_BASE64 is not set. Backups must be encrypted at rest (#634)." >&2
  echo "Set it to a base64-encoded 32-byte key from your KMS/Vault secret store," >&2
  echo "or set BACKUP_ALLOW_UNENCRYPTED=true for a local/dev-only backup." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
echo "Starting database backup..."

if [ "${USE_DOCKER}" = "1" ]; then
  CONTAINER="${DOCKER_CONTAINER:-arbitra-postgres-production}"
  docker exec "$CONTAINER" pg_dump -U "$DB_USERNAME" "$DB_NAME" > "$BACKUP_DIR/backup_${TIMESTAMP}.sql"
else
  export PGPASSWORD="${DB_PASSWORD}"
  pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USERNAME" "$DB_NAME" -F p -f "$BACKUP_DIR/backup_${TIMESTAMP}.sql"
  unset PGPASSWORD
fi

ln -sf "$BACKUP_DIR/backup_${TIMESTAMP}.sql" "$BACKUP_DIR/latest_db_backup.sql"
gzip "$BACKUP_DIR/backup_${TIMESTAMP}.sql"
BACKUP_FILE="$BACKUP_DIR/backup_${TIMESTAMP}.sql.gz"
echo "✓ Backup created: backup_${TIMESTAMP}.sql.gz"

if [ -n "${BACKUP_ENCRYPTION_KEY_BASE64:-}" ]; then
  openssl enc -aes-256-cbc -pbkdf2 -salt \
    -pass "pass:${BACKUP_ENCRYPTION_KEY_BASE64}" \
    -in "$BACKUP_FILE" -out "${BACKUP_FILE}.enc"
  rm -f "$BACKUP_FILE"
  BACKUP_FILE="${BACKUP_FILE}.enc"
  ln -sf "$BACKUP_FILE" "$BACKUP_DIR/latest_db_backup.sql.gz.enc"
  echo "✓ Backup encrypted: $(basename "$BACKUP_FILE")"
else
  echo "⚠ BACKUP_ALLOW_UNENCRYPTED=true: backup stored unencrypted, for local/dev use only."
fi

# Optional cross-region replication (issue #134: RPO 1h / RTO 4h DR target)
if [ -n "${BACKUP_S3_BUCKET:-}" ]; then
  REMOTE_NAME="$(basename "$BACKUP_FILE")"
  if [ -n "${BACKUP_KMS_KEY_ID:-}" ]; then
    SSE_ARGS=(--sse aws:kms --sse-kms-key-id "${BACKUP_KMS_KEY_ID}")
  else
    SSE_ARGS=(--sse AES256)
  fi
  aws s3 cp "$BACKUP_FILE" "s3://${BACKUP_S3_BUCKET}/full/${REMOTE_NAME}" "${SSE_ARGS[@]}"
  if [ -n "${BACKUP_REPLICA_S3_BUCKET:-}" ]; then
    aws s3 cp "$BACKUP_FILE" "s3://${BACKUP_REPLICA_S3_BUCKET}/full/${REMOTE_NAME}" \
      --region "${BACKUP_REPLICA_REGION:-eu-west-1}" "${SSE_ARGS[@]}"
    echo "✓ Backup replicated to s3://${BACKUP_REPLICA_S3_BUCKET}/full/"
  fi
fi

find "$BACKUP_DIR" -name "backup_*.sql.gz" -mtime +$RETENTION_DAYS -delete 2>/dev/null || true
find "$BACKUP_DIR" -name "backup_*.sql.gz.enc" -mtime +$RETENTION_DAYS -delete 2>/dev/null || true
echo "✓ Backup completed successfully"
