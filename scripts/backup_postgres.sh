#!/usr/bin/env bash
# ==============================================================================
# QuickPress Automated Daily PostgreSQL Backup & Encrypted Off-Site Sync Script
# 1. Generates verified pg_dump custom archive (-Fc) + compact business-core tar.gz
# 2. Enforces bounded local retention (max RETENTION_COUNT files) so disk stays safe
# 3. Encrypts with AES-256-CBC (PBKDF2) & dispatches off-site via offsite_backup.py
# ==============================================================================

set -euo pipefail
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="${REPO_ROOT:-$(cd "$SCRIPT_DIR/.." && pwd)}"
BACKUP_DIR="${BACKUP_DIR:-/home/ubuntu/quickpress-data/backups}"
PG_CONTAINER="${PG_CONTAINER:-quickpress-postgres}"
PG_USER="${PG_USER:-quickpress_app}"
PG_DB="${PG_DB:-quickpress}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
RETENTION_COUNT="${RETENTION_COUNT:-7}"
FORCE_OFFSITE="${FORCE_OFFSITE:-0}"

for arg in "$@"; do
  case "$arg" in
    --force-offsite) FORCE_OFFSITE=1 ;;
  esac
done

mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="$BACKUP_DIR/quickpress_${STAMP}.dump"
TMP_FILE="${OUT_FILE}.tmp"
CORE_ARCHIVE="$BACKUP_DIR/latest_core.tar.gz"
CORE_STAGE="$BACKUP_DIR/.core_stage_${STAMP}"
trap 'rm -rf "$CORE_STAGE" "$TMP_FILE" "${CORE_ARCHIVE}.tmp"' EXIT

if ! sudo docker ps --format '{{.Names}}' | grep -qx "$PG_CONTAINER"; then
  echo "$(date -Iseconds) [ERROR] Container $PG_CONTAINER is not running." >&2
  exit 1
fi

# 1. Full pg_dump custom archive + integrity verification
sudo docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" -Fc > "$TMP_FILE"

if [ ! -s "$TMP_FILE" ]; then
  rm -f "$TMP_FILE"
  echo "$(date -Iseconds) [ERROR] Empty backup file generated." >&2
  exit 1
fi

if ! sudo docker exec -i "$PG_CONTAINER" pg_restore -l < "$TMP_FILE" > /dev/null 2>&1; then
  rm -f "$TMP_FILE"
  echo "$(date -Iseconds) [ERROR] Backup archive integrity check failed." >&2
  exit 1
fi

mv "$TMP_FILE" "$OUT_FILE"
cp "$OUT_FILE" "$BACKUP_DIR/latest.dump"

# 2. Compact Business-Core Disaster Recovery Bundle (Schema + all non-refresh_tokens data)
rm -rf "$CORE_STAGE"
mkdir -p "$CORE_STAGE"
sudo docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" --exclude-table-data=public.quickpress_documents > "$CORE_STAGE/schema_and_aux.sql"
sudo docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -c "\copy (SELECT id, collection, data, updated_at FROM public.quickpress_documents WHERE collection <> 'refresh_tokens') TO STDOUT" > "$CORE_STAGE/quickpress_documents_core.tsv"

cat > "$CORE_STAGE/restore_core.sh" << 'RESTORE_EOF'
#!/usr/bin/env bash
set -euo pipefail
PG_CONTAINER="${PG_CONTAINER:-quickpress-postgres}"
PG_USER="${PG_USER:-quickpress_app}"
PG_DB="${PG_DB:-quickpress}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sudo docker exec -i "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 < "$DIR/schema_and_aux.sql"
sudo docker exec -i "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -c "\copy public.quickpress_documents (id, collection, data, updated_at) FROM STDIN" < "$DIR/quickpress_documents_core.tsv"
echo "Core restore complete."
RESTORE_EOF
chmod +x "$CORE_STAGE/restore_core.sh"

tar -C "$CORE_STAGE" -czf "${CORE_ARCHIVE}.tmp" .
tar -tzf "${CORE_ARCHIVE}.tmp" > /dev/null
mv "${CORE_ARCHIVE}.tmp" "$CORE_ARCHIVE"
rm -rf "$CORE_STAGE"

# 3. Bounded local retention (keep newest RETENTION_COUNT dumps & clean older than RETENTION_DAYS)
find "$BACKUP_DIR" -maxdepth 1 -type f -name "quickpress_*.dump" -mtime "+$RETENTION_DAYS" -delete
ls -1t "$BACKUP_DIR"/quickpress_*.dump 2>/dev/null | tail -n +"$((RETENTION_COUNT + 1))" | while IFS= read -r old_dump; do
  [ -n "$old_dump" ] && rm -f "$old_dump"
done

STATS_JSON="$(sudo docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -tAc "SELECT json_build_object('total_docs', (SELECT COUNT(*) FROM quickpress_documents), 'business_docs', (SELECT COUNT(*) FROM quickpress_documents WHERE collection <> 'refresh_tokens'))")"

# 4. Encrypt & sync off-site
OFFSITE_FLAGS=(
  --backup-dir "$BACKUP_DIR"
  --full-dump "$OUT_FILE"
  --core-archive "$CORE_ARCHIVE"
  --repo-root "$REPO_ROOT"
  --stats-json "$STATS_JSON"
)
if [ "$FORCE_OFFSITE" = "1" ]; then
  OFFSITE_FLAGS+=(--force-offsite)
fi

python3 "$SCRIPT_DIR/offsite_backup.py" "${OFFSITE_FLAGS[@]}"

SIZE_BYTES="$(stat -c%s "$OUT_FILE" 2>/dev/null || wc -c < "$OUT_FILE")"
echo "$(date -Iseconds) [OK] Backup & off-site encryption complete: $OUT_FILE (${SIZE_BYTES} bytes)"
