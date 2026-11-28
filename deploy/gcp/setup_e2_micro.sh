#!/usr/bin/env bash
# ==============================================================================
# MoaSelect Autonomous Consignment OS - Google Cloud Always Free (e2-micro)
# One-Click Production Provisioner (PM2 or Docker + Nginx + Let's Encrypt HTTPS)
# ==============================================================================
set -euo pipefail

MODE="pm2"
DOMAIN=""
EMAIL=""
REPO_URL=""
APP_DIR="/opt/moaselect"
CORS_ORIGINS=""

usage() {
  cat <<EOF
Usage:
  sudo bash deploy/gcp/setup_e2_micro.sh \\
    --domain api.yourdomain.com \\
    --email admin@yourdomain.com \\
    [--mode pm2|docker] \\
    [--repo https://github.com/user/repo.git] \\
    [--cors "https://moaselect.pages.dev,https://moaselect.web.app"] \\
    [--dir /opt/moaselect]
EOF
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode) MODE="$2"; shift 2 ;;
    --domain) DOMAIN="$2"; shift 2 ;;
    --email) EMAIL="$2"; shift 2 ;;
    --repo) REPO_URL="$2"; shift 2 ;;
    --cors) CORS_ORIGINS="$2"; shift 2 ;;
    --dir) APP_DIR="$2"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "Unknown option: $1"; usage ;;
  esac
done

if [[ -z "$DOMAIN" || -z "$EMAIL" ]]; then
  echo "[ERROR] --domain and --email are required for automatic HTTPS certification."
  usage
fi

if [[ "$MODE" != "pm2" && "$MODE" != "docker" ]]; then
  echo "[ERROR] --mode must be 'pm2' or 'docker'."
  exit 1
fi

if [[ "$EUID" -ne 0 ]]; then
  echo "[ERROR] Run this script with sudo: sudo bash $0 ..."
  exit 1
fi

echo "[1/7] Configuring 2GB Swap for e2-micro 1GB RAM stability..."
if ! swapon --show | grep -q "/swapfile"; then
  if [[ ! -f /swapfile ]]; then
    fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
  grep -q "/swapfile" /etc/fstab || echo "/swapfile none swap sw 0 0" >> /etc/fstab
  sysctl -w vm.swappiness=10 >/dev/null
  grep -q "vm.swappiness" /etc/sysctl.conf || echo "vm.swappiness=10" >> /etc/sysctl.conf
fi

echo "[2/7] Installing system packages, Nginx, Certbot, and UFW..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ca-certificates gnupg ufw nginx certbot python3-certbot-nginx sqlite3

ufw allow OpenSSH >/dev/null 2>&1 || true
ufw allow 'Nginx Full' >/dev/null 2>&1 || true
ufw --force enable >/dev/null 2>&1 || true

echo "[3/7] Preparing runtime (${MODE})..."
if [[ "$MODE" == "pm2" ]]; then
  if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 22 ]]; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs
  fi
  if ! command -v pm2 >/dev/null 2>&1; then
    npm install -g pm2
  fi
else
  if ! command -v docker >/dev/null 2>&1; then
    curl -fsSL https://get.docker.com | sh
    systemctl enable --now docker
  fi
fi

echo "[4/7] Syncing application workspace to ${APP_DIR}..."
mkdir -p "$APP_DIR"
if [[ -n "$REPO_URL" ]]; then
  if [[ -d "${APP_DIR}/.git" ]]; then
    git -C "$APP_DIR" pull --ff-only
  else
    git clone "$REPO_URL" "$APP_DIR"
  fi
elif [[ -f "$(pwd)/package.json" && "$(pwd)" != "$APP_DIR" ]]; then
  cp -a . "$APP_DIR/"
fi

cd "$APP_DIR"
mkdir -p data logs /var/backups/moaselect

echo "[5/7] Creating production .env if absent..."
if [[ ! -f .env ]]; then
  GEN_ADMIN_KEY="$(openssl rand -hex 24)"
  cat > .env <<ENVFILE
PORT=4000
BIND_HOST=127.0.0.1
NODE_ENV=production
CORS_ORIGINS=${CORS_ORIGINS}
ADMIN_API_KEY=${GEN_ADMIN_KEY}
DOMEGGOOK_MODE=SANDBOX
DOMEGGOOK_API_ENDPOINT=https://www.domeggook.com/ssl/api/
DOMEGGOOK_MARKET=supply
DATABASE_PATH=./data/consignment.db
AUTOPILOT_ENABLED=true
AUTOPILOT_TICK_MS=30000
ENVFILE
  chmod 600 .env
  echo "[INFO] Generated fresh 48-char ADMIN_API_KEY in ${APP_DIR}/.env"
fi

echo "[6/7] Building and starting application (${MODE})..."
if [[ "$MODE" == "pm2" ]]; then
  npm ci
  NODE_OPTIONS="--max-old-space-size=768" npm run build
  pm2 startOrReload ecosystem.config.cjs --update-env
  pm2 save
  pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true
else
  docker compose up -d --build
fi

echo "[7/7] Configuring Nginx Reverse Proxy + Automatic Let's Encrypt HTTPS..."
sed "s/__DOMAIN__/${DOMAIN}/g" "${APP_DIR}/deploy/gcp/nginx-moaselect.conf.template" > "/etc/nginx/sites-available/moaselect.conf"
ln -sf /etc/nginx/sites-available/moaselect.conf /etc/nginx/sites-enabled/moaselect.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

certbot --nginx \
  --non-interactive \
  --agree-tos \
  --redirect \
  --email "$EMAIL" \
  -d "$DOMAIN"

# Daily compressed SQLite backup (keeps latest 7 days)
cat > /etc/cron.daily/moaselect-db-backup <<'CRON'
#!/usr/bin/env bash
set -euo pipefail
DB="/opt/moaselect/data/consignment.db"
OUT="/var/backups/moaselect/consignment-$(date +%Y%m%d).db"
if [[ -f "$DB" ]]; then
  sqlite3 "$DB" ".backup '${OUT}'"
  gzip -f "$OUT"
  find /var/backups/moaselect -name "*.db.gz" -mtime +7 -delete
fi
CRON
chmod +x /etc/cron.daily/moaselect-db-backup

PUBLIC_IP="$(curl -fsS -H "Metadata-Flavor: Google" http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip 2>/dev/null || curl -fsS https://api.ipify.org || echo 'UNKNOWN')"
SAVED_KEY="$(grep '^ADMIN_API_KEY=' "${APP_DIR}/.env" | cut -d= -f2-)"

echo "======================================================================"
echo " MoaSelect e2-micro Production Deployment Complete"
echo "----------------------------------------------------------------------"
echo " HTTPS Endpoint       : https://${DOMAIN}"
echo " Health Check         : https://${DOMAIN}/api/health"
echo " Static External IPv4 : ${PUBLIC_IP}  <-- Register in Naver SmartStore API"
echo " Admin API Key        : ${SAVED_KEY}"
echo " Runtime Mode         : ${MODE}"
echo "======================================================================"
