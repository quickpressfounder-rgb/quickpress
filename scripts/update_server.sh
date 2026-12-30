#!/usr/bin/env bash
# ==============================================================================
# QuickPress One-Click Server Update Script
# Updates Partner Portal (PM2), Admin Portal, Rider Portal, Website & Backend API (Docker)
# ==============================================================================

set -e

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

echo "========================================================"
echo "🚀 Updating QuickPress Production Services on EC2"
echo "========================================================"

# 0. Redis Server Setup & Docker Network Wiring
echo "⚡ [0/5] Verifying Redis in-memory cache server on Docker network..."
if command -v docker &> /dev/null; then
    sudo docker network create quickpress-net 2>/dev/null || true
    if ! sudo docker ps --format '{{.Names}}' | grep -q "^quickpress-redis$"; then
        echo "  -> Starting quickpress-redis container on quickpress-net..."
        sudo docker start quickpress-redis 2>/dev/null || sudo docker run -d \
            --name quickpress-redis \
            --restart always \
            --network quickpress-net \
            redis:7-alpine \
            redis-server --maxmemory 256mb --maxmemory-policy allkeys-lru --save "" --appendonly no
    fi
    sudo docker network connect quickpress-net quickpress-redis 2>/dev/null || true
fi

# Ensure container-reachable REDIS_URL=redis://quickpress-redis:6379/0 is configured
for ENV_FILE in "$REPO_ROOT/.env" "$REPO_ROOT/backend-python/.env"; do
    if [ -f "$ENV_FILE" ]; then
        if grep -q "^REDIS_URL=redis://127\.0\.0\.1:6379" "$ENV_FILE"; then
            sed -i 's|^REDIS_URL=redis://127\.0\.0\.1:6379.*|REDIS_URL=redis://quickpress-redis:6379/0|' "$ENV_FILE"
            echo "  -> Updated loopback REDIS_URL to docker quickpress-redis in $ENV_FILE"
        elif ! grep -q "^REDIS_URL=" "$ENV_FILE"; then
            echo "REDIS_URL=redis://quickpress-redis:6379/0" >> "$ENV_FILE"
            echo "  -> Added REDIS_URL to $ENV_FILE"
        fi
    fi
done

# 1. Partner Frontend
echo "🏬 [1/5] Building Partner Portal & restarting PM2..."
cd "$REPO_ROOT/partner-frontend"
if [ ! -d "node_modules" ]; then
    npm install
fi
NITRO_PRESET=node-server npm run build
pm2 delete quickpress-partner 2>/dev/null || true
PORT=8082 NITRO_PORT=8082 pm2 start .output/server/index.mjs --name quickpress-partner
pm2 save

# 2. Admin Frontend (Ops Console Node.js Service on Port 8084)
echo "🛡️ [2/5] Building Ops / Admin Console & restarting PM2..."
cd "$REPO_ROOT/admin-frontend"
if [ ! -d "node_modules" ]; then
    npm install
fi
NITRO_PRESET=node-server npm run build
pm2 restart quickpress-admin || (PORT=8084 pm2 start .output/server/index.mjs --name quickpress-admin && pm2 save)

# 3. Rider Frontend
echo "🛵 [3/5] Building Rider Console & updating static files..."
cd "$REPO_ROOT/rider-frontend"
if [ ! -d "node_modules" ]; then
    npm install
fi
npm run build
sudo mkdir -p /var/www/quickpress/rider
sudo rm -rf /var/www/quickpress/rider/*
if [ -d "dist" ]; then
    sudo cp -r dist/* /var/www/quickpress/rider/
elif [ -d ".output/public" ]; then
    sudo cp -r .output/public/* /var/www/quickpress/rider/
fi
sudo chown -R www-data:www-data /var/www/quickpress/rider

# 4. Website (withquickpress.com)
echo "🌐 [4/5] Building Website & updating static files..."
cd "$REPO_ROOT/website"
if [ ! -d "node_modules" ]; then
    npm install
fi
npm run build
sudo mkdir -p /var/www/quickpress/website/apks
sudo find /var/www/quickpress/website -mindepth 1 -maxdepth 1 ! -name 'apks' -exec rm -rf {} +
sudo cp -r dist/* /var/www/quickpress/website/
sudo chown -R www-data:www-data /var/www/quickpress/website

# 5. Docker Backend & Persistent PostgreSQL Database
echo "🐳 [5/5] Ensuring Persistent PostgreSQL & Python FastAPI Backend Container..."
cd "$REPO_ROOT"
if command -v docker &> /dev/null; then
    # Ensure Docker network exists
    sudo docker network create quickpress-net 2>/dev/null || true

    # Ensure persistent PostgreSQL directory exists with exact container UID (70 Alpine / 999 Debian)
    sudo mkdir -p /home/ubuntu/quickpress-data/postgres
    PG_UID="$(sudo docker run --rm postgres:16-alpine id -u postgres 2>/dev/null || echo 70)"
    PG_GID="$(sudo docker run --rm postgres:16-alpine id -g postgres 2>/dev/null || echo 70)"
    sudo chown -R "${PG_UID}:${PG_GID}" /home/ubuntu/quickpress-data/postgres 2>/dev/null || true

    # Delegate container orchestration, safe Postgres startup & persistence checks cleanly
    if [ -f "$REPO_ROOT/scripts/ec2_postgres_deploy.sh" ]; then
        chmod +x "$REPO_ROOT/scripts/ec2_postgres_deploy.sh"
        REPO_ROOT="$REPO_ROOT" bash "$REPO_ROOT/scripts/ec2_postgres_deploy.sh"
    else
        sudo docker build -t quickpress-api .
        sudo docker restart quickpress-backend 2>/dev/null || true
    fi
fi

# 6. Sync Branded Friendly Error Pages & Reload Nginx
echo "🌐 Syncing Friendly Error Pages & reloading Nginx..."
sudo mkdir -p /var/cache/nginx/ola_tiles
sudo chown -R www-data:www-data /var/cache/nginx/ola_tiles 2>/dev/null || true
if [ -d "$REPO_ROOT/scripts/error-pages" ]; then
    sudo mkdir -p /var/www/quickpress/errors
    sudo cp -r "$REPO_ROOT/scripts/error-pages/"* /var/www/quickpress/errors/
    sudo chown -R www-data:www-data /var/www/quickpress/errors
    sudo chmod -R 644 /var/www/quickpress/errors/*
fi
if [ -f "$REPO_ROOT/scripts/quickpress_nginx.conf" ]; then
    sudo cp "$REPO_ROOT/scripts/quickpress_nginx.conf" /etc/nginx/sites-available/quickpress.conf
    sudo ln -sf /etc/nginx/sites-available/quickpress.conf /etc/nginx/sites-enabled/quickpress.conf 2>/dev/null || true
fi
sudo nginx -t && sudo systemctl reload nginx

echo "========================================================"
echo "✅ QuickPress Full Platform Update Complete & Live on EC2!"
echo "========================================================"
