#!/usr/bin/env bash
# ==============================================================================
# QuickPress Automated Daily PostgreSQL Backup Script
# Creates compressed pg_dump archives, verifies readability, retains 14 days.
# ==============================================================================

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/home/ubuntu/quickpress-data/backups}"
PG_CONTAINER="${PG_CONTAINER:-quickpress-postgres}"
PG_USER="${PG_USER:-quickpress_app}"
PG_DB="${PG_DB:-quickpress}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="$BACKUP_DIR/quickpress_${STAMP}.dump"
TMP_FILE="${OUT_FILE}.tmp"

if ! sudo docker ps --format '{{.Names}}' | grep -qx "$PG_CONTAINER"; then
  echo "$(date -Iseconds) [ERROR] Container $PG_CONTAINER is not running." >&2
  exit 1
fi

sudo docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" -Fc > "$TMP_FILE"

if [ ! -s "$TMP_FILE" ]; then
  rm -f "$TMP_FILE"
  echo "$(date -Iseconds) [ERROR] Empty backup file generated." >&2
  exit 1
fi

# Verify archive table-of-contents is readable before promoting
if ! sudo docker exec -i "$PG_CONTAINER" pg_restore -l < "$TMP_FILE" > /dev/null 2>&1; then
  rm -f "$TMP_FILE"
  echo "$(date -Iseconds) [ERROR] Backup archive integrity check failed." >&2
  exit 1
fi

mv "$TMP_FILE" "$OUT_FILE"
cp "$OUT_FILE" "$BACKUP_DIR/latest.dump"

# Clean backups older than RETENTION_DAYS
find "$BACKUP_DIR" -maxdepth 1 -type f -name "quickpress_*.dump" -mtime "+$RETENTION_DAYS" -delete

SIZE_BYTES="$(stat -c%s "$OUT_FILE" 2>/dev/null || wc -c < "$OUT_FILE")"
echo "$(date -Iseconds) [OK] Backup saved: $OUT_FILE (${SIZE_BYTES} bytes)"

