#!/usr/bin/env bash
# ==============================================================================
# QuickPress Production PostgreSQL & Backend Orchestrator (EC2 Host)
# Idempotently ensures:
#   1. 2GB swap safeguard for small instances
#   2. Persistent Docker PostgreSQL 16 bound to /home/ubuntu/quickpress-data/postgres
#   3. Strong non-root role quickpress_app + database quickpress
#   4. Zero-data-loss migration + row-count parity verification from Supabase
#   5. Atomic .env update preserving all unrelated credentials (WhatsApp/Razorpay/etc.)
#   6. Backend restart + live health check + daily backup + restart persistence test
# ==============================================================================

set -euo pipefail

REPO_ROOT="${REPO_ROOT:-/home/ubuntu/quickpress}"
cd "$REPO_ROOT"

if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
fi
touch .env

upsert_env() {
  local key="$1"
  local val="$2"
  local file="$3"
  [ -z "$val" ] && return 0
  python3 - "$key" "$val" "$file" <<'PY'
import pathlib, sys

k, v, path = sys.argv[1], sys.argv[2], pathlib.Path(sys.argv[3])
lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
out = []
found = False
for line in lines:
    if line.startswith(f"{k}="):
        out.append(f"{k}={v}")
        found = True
    else:
        out.append(line)
if not found:
    out.append(f"{k}={v}")
path.write_text("\n".join(out) + "\n", encoding="utf-8")
PY
}

ensure_env_default() {
  local key="$1"
  local val="$2"
  local file="$3"
  [ -z "$val" ] && return 0
  if ! grep -q "^${key}=" "$file" 2>/dev/null; then
    upsert_env "$key" "$val" "$file"
  fi
}

# 1. Swap safeguard for 1-2 GB EC2 instances
if [ ! -f /swapfile ] && [ "$(swapon --show | wc -l)" -eq 0 ]; then
  echo "💾 Creating 2GB swap file for database & container stability..."
  sudo fallocate -l 2G /swapfile 2>/dev/null || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

# 2. Persistent host storage (never wiped on deploy; match postgres container UID dynamically — 70 on Alpine, 999 on Debian)
sudo mkdir -p /home/ubuntu/quickpress-data/postgres /home/ubuntu/quickpress-data/backups
PG_UID="$(sudo docker run --rm postgres:16-alpine id -u postgres 2>/dev/null || echo 70)"
PG_GID="$(sudo docker run --rm postgres:16-alpine id -g postgres 2>/dev/null || echo 70)"
sudo chown -R "${PG_UID}:${PG_GID}" /home/ubuntu/quickpress-data/postgres 2>/dev/null || true
sudo chmod 700 /home/ubuntu/quickpress-data/postgres 2>/dev/null || true
sudo chown -R "${USER:-ubuntu}":"${USER:-ubuntu}" /home/ubuntu/quickpress-data/backups 2>/dev/null || true

# 3. Resolve strong password for quickpress_app
EXISTING_PG_PASS="$(grep -E '^POSTGRES_PASSWORD=' .env | head -n1 | cut -d'=' -f2- || true)"
EC2_PG_PASS="${EC2_POSTGRES_PASSWORD:-$EXISTING_PG_PASS}"
if [ -z "$EC2_PG_PASS" ]; then
  echo "❌ EC2_POSTGRES_PASSWORD secret missing and POSTGRES_PASSWORD not found in .env" >&2
  exit 1
fi
NEW_DB_URL="postgresql://quickpress_app:${EC2_PG_PASS}@quickpress-postgres:5432/quickpress?sslmode=disable"

# 4. Private Docker network & persistent PostgreSQL container
sudo docker network create quickpress-net 2>/dev/null || true
if ! sudo docker ps -a --format '{{.Names}}' | grep -qx "quickpress-postgres"; then
  echo "🐘 Creating persistent quickpress-postgres container..."
  sudo docker run -d \
    --name quickpress-postgres \
    --restart always \
    --network quickpress-net \
    -v /home/ubuntu/quickpress-data/postgres:/var/lib/postgresql/data \
    -p 127.0.0.1:5432:5432 \
    -e POSTGRES_DB=quickpress \
    -e POSTGRES_USER=quickpress_app \
    -e POSTGRES_PASSWORD="$EC2_PG_PASS" \
    postgres:16-alpine
else
  if ! sudo docker ps --format '{{.Names}}' | grep -qx "quickpress-postgres"; then
    sudo docker start quickpress-postgres
  else
    sudo docker restart quickpress-postgres
  fi
  sudo docker network connect quickpress-net quickpress-postgres 2>/dev/null || true
fi

echo "⏳ Waiting for quickpress-postgres readiness..."
PG_READY=0
for _i in $(seq 1 30); do
  if sudo docker exec quickpress-postgres pg_isready -q 2>/dev/null; then
    PG_READY=1
    break
  fi
  sleep 1
done
if [ "$PG_READY" -ne 1 ]; then
  echo "❌ quickpress-postgres did not become ready within 30s" >&2
  sudo docker logs --tail 30 quickpress-postgres || true
  exit 1
fi

# 5. Ensure non-root role quickpress_app + database ownership cleanly (handles fresh or pre-existing DBs)
SUPER_USER=""
if sudo docker exec quickpress-postgres psql -U postgres -d postgres -c "SELECT 1;" >/dev/null 2>&1; then
  SUPER_USER="postgres"
elif sudo docker exec quickpress-postgres psql -U quickpress_app -d postgres -c "SELECT 1;" >/dev/null 2>&1; then
  SUPER_USER="quickpress_app"
fi

if [ -z "$SUPER_USER" ]; then
  echo "❌ Unable to authenticate with quickpress-postgres (checked postgres & quickpress_app)." >&2
  sudo docker logs --tail 30 quickpress-postgres || true
  exit 1
fi

sudo docker exec -i quickpress-postgres psql -U "$SUPER_USER" -d postgres -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'quickpress_app') THEN
    EXECUTE format('CREATE ROLE quickpress_app WITH LOGIN PASSWORD %L', '${EC2_PG_PASS}');
  ELSE
    EXECUTE format('ALTER ROLE quickpress_app WITH LOGIN PASSWORD %L', '${EC2_PG_PASS}');
  END IF;
END
\$\$;
SELECT 'CREATE DATABASE quickpress OWNER quickpress_app'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'quickpress')\gexec
SQL
sudo docker exec -i quickpress-postgres psql -U "$SUPER_USER" -d quickpress -v ON_ERROR_STOP=1 <<SQL
ALTER DATABASE quickpress OWNER TO quickpress_app;
GRANT ALL PRIVILEGES ON DATABASE quickpress TO quickpress_app;
GRANT ALL ON SCHEMA public TO quickpress_app;
DO \$\$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO quickpress_app', r.tablename);
  END LOOP;
END
\$\$;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO quickpress_app;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO quickpress_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO quickpress_app;
SQL

# 6. Resolve source Supabase URL before modifying DATABASE_URL
CURRENT_DB_URL="$(grep -E '^DATABASE_URL=' .env | head -n1 | cut -d'=' -f2- || true)"
SOURCE_DB_URL=""
if [ -n "$CURRENT_DB_URL" ] && ! echo "$CURRENT_DB_URL" | grep -q "quickpress-postgres"; then
  SOURCE_DB_URL="$CURRENT_DB_URL"
elif [ -n "${SUPABASE_FALLBACK_DATABASE_URL:-}" ] && ! grep -q "quickpress-postgres" .env; then
  SOURCE_DB_URL="$SUPABASE_FALLBACK_DATABASE_URL"
fi

ensure_env_default "SUPABASE_URL" "${SUPABASE_URL:-}" .env
ensure_env_default "SUPABASE_SERVICE_ROLE_KEY" "${SUPABASE_SERVICE_ROLE_KEY:-}" .env
ensure_env_default "JWT_SECRET" "${JWT_SECRET:-}" .env
ensure_env_default "ADMIN_EMAILS" "official.quickpress@gmail.com,admin@quickpress.online,admin@quickpress.in" .env
ensure_env_default "PORT" "8000" .env
upsert_env "CF_ACCESS_TEAM_DOMAIN" "${CF_ACCESS_TEAM_DOMAIN:-}" .env
upsert_env "CF_ACCESS_AUD" "${CF_ACCESS_AUD:-}" .env
upsert_env "APP_ENV" "production" .env
upsert_env "POSTGRES_USER" "quickpress_app" .env
upsert_env "POSTGRES_PASSWORD" "$EC2_PG_PASS" .env
upsert_env "POSTGRES_DB" "quickpress" .env
if [ "${ALLOW_TEST_OTP_BYPASS:-}" = "true" ]; then
  upsert_env "ALLOW_TEST_OTP_BYPASS" "true" .env
else
  upsert_env "ALLOW_TEST_OTP_BYPASS" "false" .env
fi
if [ -n "$SOURCE_DB_URL" ]; then
  upsert_env "SUPABASE_PRE_MIGRATION_URL" "$SOURCE_DB_URL" .env
fi

# 7. Build API image and run verified migration + parity gate
sudo docker build -t quickpress-api .

echo "📦 Verifying schema & migrating data to EC2 Docker PostgreSQL..."
sudo docker run --rm \
  --network quickpress-net \
  -e SOURCE_DATABASE_URL="$SOURCE_DB_URL" \
  -e TARGET_DATABASE_URL="$NEW_DB_URL" \
  -v /home/ubuntu/quickpress/scripts:/app/ext_scripts:ro \
  -v /home/ubuntu/quickpress-data/backups:/home/ubuntu/quickpress-data/backups \
  quickpress-api python /app/ext_scripts/migrate_supabase_to_ec2_postgres.py

# Only update DATABASE_URL after 100% migration parity check passes
upsert_env "DATABASE_URL" "$NEW_DB_URL" .env

# 8. Restart quickpress-backend on private Docker PostgreSQL
sudo docker rm -f quickpress-backend 2>/dev/null || true
for _w in $(seq 1 10); do
  if ! sudo docker ps -a --format '{{.Names}}' | grep -qx 'quickpress-backend'; then
    break
  fi
  sudo docker rm -f quickpress-backend 2>/dev/null || true
  sleep 1
done

FIREBASE_MOUNT=""
if [ -f "/home/ubuntu/quickpress/quickpress-firebase-service-account.json" ]; then
  FIREBASE_MOUNT="-v /home/ubuntu/quickpress/quickpress-firebase-service-account.json:/app/quickpress-firebase-service-account.json"
fi

sudo docker run -d \
  --name quickpress-backend \
  --restart always \
  --network quickpress-net \
  --add-host=host.docker.internal:host-gateway \
  --env-file .env \
  $FIREBASE_MOUNT \
  -p 127.0.0.1:8000:8000 \
  quickpress-api

echo "🔍 Verifying backend & Docker PostgreSQL health on port 8000..."
HEALTH_OK=0
for _i in $(seq 1 20); do
  HEALTH_JSON="$(curl -s --max-time 4 http://127.0.0.1:8000/api/health || true)"
  if echo "$HEALTH_JSON" | grep -q '"status":"ok"' && echo "$HEALTH_JSON" | grep -q '"database":"supabase-postgresql"'; then
    HEALTH_OK=1
    echo "✅ Backend API healthy on EC2 Docker Postgres: $HEALTH_JSON"
    break
  fi
  sleep 2
done
if [ "$HEALTH_OK" -ne 1 ]; then
  echo "❌ Backend failed health check! Dumping logs:" >&2
  sudo docker logs --tail 50 quickpress-backend || true
  exit 1
fi

# 8b. Sync Option A tax, SAC 9997, commission & margin guard rules into live AWS Postgres
echo "[EC2 Deploy] 8b. Running Option A DB sync inside quickpress-backend..."
sudo docker exec -e PYTHONPATH=/app quickpress-backend python scripts/sync_marketplace_tax_and_guard.py
sudo docker exec -i -e PYTHONPATH=/app quickpress-backend python - <<'PY'
import asyncio, json
from app.db.client import database

async def verify():
    await database.connect()
    rules_doc = await database.find_one("financial_rules", {"_id": "active_rules"})
    if not rules_doc:
        rules_doc = await database.collection("financial_rules").find_one({})
    assert rules_doc, "financial_rules missing in EC2 PostgreSQL"
    rules = rules_doc.get("rules") if isinstance(rules_doc.get("rules"), dict) else rules_doc
    gst = rules.get("gst") or {}
    comm = rules.get("commission") or {}
    deliv = rules.get("delivery") or {}
    pricing = rules.get("pricing") or {}
    assert gst.get("sacCode") == "9997", f"Unexpected SAC: {gst.get('sacCode')}"
    assert float(gst.get("laundryGstRate", -1)) == 0.0, f"Unexpected unregistered GST: {gst.get('laundryGstRate')}"
    assert float(gst.get("registeredLaundryGstRate", -1)) == 0.18, f"Unexpected regular GST: {gst.get('registeredLaundryGstRate')}"
    assert float(gst.get("commissionGstRate", -1)) == 0.18, f"Unexpected comm GST: {gst.get('commissionGstRate')}"
    assert float(gst.get("tdsRate", -1)) == 0.001, f"Unexpected TDS: {gst.get('tdsRate')}"
    assert float(gst.get("tcsRate", -1)) == 0.005, f"Unexpected TCS: {gst.get('tcsRate')}"
    assert float(comm.get("standardRate", -1)) == 0.25, f"Unexpected standard commission: {comm.get('standardRate')}"
    assert float(comm.get("silverRate", -1)) == 0.22, f"Unexpected silver commission: {comm.get('silverRate')}"
    assert float(comm.get("goldRate", -1)) == 0.20, f"Unexpected gold commission: {comm.get('goldRate')}"
    assert float(deliv.get("plusFreeDeliveryMinOrder", -1)) == 249.0, f"Unexpected Plus MOV: {deliv.get('plusFreeDeliveryMinOrder')}"
    assert float(deliv.get("plusFreeDeliveryBaseMaxKm", -1)) == 5.0, f"Unexpected Plus base km: {deliv.get('plusFreeDeliveryBaseMaxKm')}"
    assert float(deliv.get("plusFreeDelivery8KmMinOrder", -1)) == 399.0, f"Unexpected Plus 8km MOV: {deliv.get('plusFreeDelivery8KmMinOrder')}"
    assert float(deliv.get("targetPlatformProfit", -1)) == 50.0, f"Unexpected margin guard: {deliv.get('targetPlatformProfit')}"

    fare = await database.find_one("fare_rate_settings", {"_id": "global_distance_rate_config"})
    if not fare:
        fare = await database.collection("fare_rate_settings").find_one({})
    assert fare, "fare_rate_settings missing in EC2 PostgreSQL"
    elite = await database.find_one("membership_plans", {"_id": "elite"})
    if elite:
        assert int(elite.get("monthly_order_limit", -1)) == 50, f"Unexpected elite limit: {elite}"

    print("VERIFIED_FINANCIAL_RULES_GST=" + json.dumps(gst, sort_keys=True))
    print("VERIFIED_FINANCIAL_RULES_COMMISSION=" + json.dumps(comm, sort_keys=True))
    print("VERIFIED_FINANCIAL_RULES_DELIVERY=" + json.dumps(deliv, sort_keys=True))
    print("VERIFIED_FINANCIAL_RULES_PRICING=" + json.dumps(pricing, sort_keys=True))
    print("VERIFIED_FARE_RATE_SETTINGS=" + json.dumps({
        "singleRiderMode": fare.get("singleRiderMode"),
        "roundTripBaseFare": fare.get("roundTripBaseFare"),
        "roundTripExtraKmRate": fare.get("roundTripExtraKmRate"),
        "roundTripMinFare": fare.get("roundTripMinFare"),
        "optOutPickupSharePercent": fare.get("optOutPickupSharePercent"),
        "optOutDeliverySharePercent": fare.get("optOutDeliverySharePercent"),
    }, sort_keys=True))
    print("VERIFIED_ELITE_PLAN=" + json.dumps({
        "_id": elite.get("_id"),
        "monthly_order_limit": elite.get("monthly_order_limit"),
        "free_express_count": elite.get("free_express_count"),
    } if elite else None, sort_keys=True))

asyncio.run(verify())
PY

# 9. Verify daily backup script & archive integrity
PG_USER=quickpress_app PG_DB=quickpress bash scripts/backup_postgres.sh

# 10. Live Container Restart Persistence Test (proves 0 data loss across restarts)
BEFORE_ROWS="$(sudo docker exec quickpress-postgres psql -U quickpress_app -d quickpress -tAc 'SELECT COUNT(*) FROM quickpress_documents;')"
echo "🧪 Restart Persistence Test: rows before restart = $BEFORE_ROWS"
sudo docker restart quickpress-postgres quickpress-backend >/dev/null
sudo docker network connect quickpress-net quickpress-postgres 2>/dev/null || true
sudo docker network connect quickpress-net quickpress-backend 2>/dev/null || true

RESTART_OK=0
for _i in $(seq 1 25); do
  if curl -s -f http://127.0.0.1:8000/api/health | grep -q '"database":"supabase-postgresql"'; then
    RESTART_OK=1
    break
  fi
  sleep 2
done
if [ "$RESTART_OK" -ne 1 ]; then
  echo "❌ Backend failed to recover after Postgres restart!" >&2
  sudo docker logs --tail 40 quickpress-backend || true
  exit 1
fi

AFTER_ROWS="$(sudo docker exec quickpress-postgres psql -U quickpress_app -d quickpress -tAc 'SELECT COUNT(*) FROM quickpress_documents;')"
echo "🧪 Restart Persistence Test: rows after restart  = $AFTER_ROWS"
if [ "$AFTER_ROWS" -lt "$BEFORE_ROWS" ]; then
  echo "❌ Persistence check failed! Row count dropped on restart ($BEFORE_ROWS -> $AFTER_ROWS)" >&2
  exit 1
fi
echo "✅ Restart Persistence Test PASSED ($BEFORE_ROWS -> $AFTER_ROWS rows, 0 data loss)."

# 11. Install daily backup (02:30) and 2-min watchdog crons idempotently
EXISTING_CRON="$((crontab -l 2>/dev/null || true) | grep -v "backup_postgres.sh" | grep -v "db_watchdog.sh" || true)"
{
  if [ -n "$EXISTING_CRON" ]; then
    printf '%s\n' "$EXISTING_CRON"
  fi
  echo "30 2 * * * PG_USER=quickpress_app PG_DB=quickpress bash /home/ubuntu/quickpress/scripts/backup_postgres.sh >> /home/ubuntu/quickpress-data/backups/backup.log 2>&1"
  echo "*/2 * * * * bash /home/ubuntu/quickpress/scripts/db_watchdog.sh >> /home/ubuntu/quickpress-data/backups/watchdog.log 2>&1"
} | crontab -
echo "✅ Installed daily backup & 2-min DB watchdog cron jobs."

# 12. Docker disk hygiene & systemd journald size cap (prevents disk exhaustion on EC2)
echo "🧹 Running post-deploy Docker & journal disk hygiene..."
sudo docker image prune -f >/dev/null 2>&1 || true
sudo docker image prune -a -f --filter "until=168h" >/dev/null 2>&1 || true
sudo docker builder prune -f --keep-storage 1GB >/dev/null 2>&1 || sudo docker builder prune -f --filter "until=168h" >/dev/null 2>&1 || true
if command -v journalctl >/dev/null 2>&1; then
  sudo mkdir -p /etc/systemd/journald.conf.d
  printf "[Journal]\nSystemMaxUse=100M\nMaxRetentionSec=7day\n" | sudo tee /etc/systemd/journald.conf.d/quickpress.conf >/dev/null || true
  sudo journalctl --vacuum-size=100M >/dev/null 2>&1 || true
fi
echo "✅ Disk hygiene complete ($(df -h / | awk 'NR==2{print $4 " free / " $5 " used"}'))."

