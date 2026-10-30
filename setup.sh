#!/usr/bin/env bash
# =============================================================================
# setup.sh — Deploy + hardening otomatis Monitoring Ujian di VPS (Ubuntu 24.04)
#
# Menjalankan Fase 2-4 + 6 docs/DEPLOYMENT-VPS.md secara berurutan:
#   1. Cek prasyarat (root, docker, repo)
#   2. Isi/generate secret .env.production (TIDAK PERNAH regenerate bila sudah terisi)
#   3. Build & start stack (compose prod + override VPS bind 127.0.0.1)
#   4. Migrasi database + seed admin
#   5. nginx reverse proxy + TLS Let's Encrypt (certbot)
#   6. ufw, fail2ban, unattended-upgrades, cron backup harian
#   7. Verifikasi health lokal & via https
#
# PAKAIAN (di server, sebagai root; disarankan dalam tmux karena build lama):
#   tmux new -s deploy
#   cd /opt/Monitoring-Ujian
#   bash setup.sh --email email@kamu.com
#
# OPSI:
#   --email EMAIL        Email untuk Let's Encrypt (wajib bila sertifikat belum ada)
#   --domain DOMAIN      Default: 0xnote.tech
#   --admin-email EMAIL  Email akun admin seed. Default: admin@smpn5.sch.id
#   --repo DIR           Lokasi repo. Default: /opt/Monitoring-Ujian
#   --lock-ssh           (OPSIONAL, di akhir) matikan login root & password SSH.
#                        HANYA setelah kamu verifikasi bisa login sebagai user
#                        non-root pakai key — script akan menolak bila tidak
#                        menemukan authorized_keys user non-root.
#   --env-only           HANYA generate/lengkapi .env.production (tahap 1-2),
#                        lalu keluar — tanpa build, nginx, atau hardening.
#                        Contoh: bash setup.sh --env-only --admin-email a@b.c
#
# Idempotent: aman dijalankan ulang (mis. setelah git pull untuk update rilis).
# Kredensial admin hasil generate disimpan di /root/exam-admin-credentials.txt
# (chmod 600) dan dicetak sekali di akhir.
# =============================================================================
set -euo pipefail

# ---------- defaults & argumen ----------
DOMAIN="0xnote.tech"
CERT_EMAIL="${CERT_EMAIL:-}"
ADMIN_EMAIL="admin@smpn5.sch.id"
REPO_DIR="/opt/Monitoring-Ujian"
LOCK_SSH=0
ENV_ONLY=0

# usage: cetak blok komentar header saja (baris 2 sampai baris non-komentar pertama).
usage() { awk 'NR==1{next} /^#/{sub(/^# ?/,""); print; next} {exit}' "$0"; exit "${1:-0}"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --email)       CERT_EMAIL="$2"; shift 2;;
    --domain)      DOMAIN="$2"; shift 2;;
    --admin-email) ADMIN_EMAIL="$2"; shift 2;;
    --repo)        REPO_DIR="$2"; shift 2;;
    --lock-ssh)    LOCK_SSH=1; shift;;
    --env-only)    ENV_ONLY=1; shift;;
    -h|--help)     usage 0;;
    *) echo "Argumen tidak dikenal: $1"; usage 1;;
  esac
done

# ---------- logging ----------
LOG="/var/log/exam-setup-$(date +%Y%m%d-%H%M%S).log"
exec > >(tee -a "$LOG") 2>&1
trap 'echo "!! GAGAL di baris $LINENO (lihat log: $LOG)"' ERR

step() { echo; echo "============================================================"; echo ">> $*"; echo "============================================================"; }
ok()   { echo "   [ok] $*"; }
die()  { echo "   [GAGAL] $*" >&2; exit 1; }

APP_URL="https://${DOMAIN}"

# ---------- 1. prasyarat ----------
step "1/8 Prasyarat"
[ "$(id -u)" -eq 0 ] || die "Jalankan sebagai root (sudo -i dulu)."
command -v docker >/dev/null || die "Docker belum terpasang: curl -fsSL https://get.docker.com | sh"
docker compose version >/dev/null 2>&1 || die "Docker Compose plugin tidak ada."
[ -d "$REPO_DIR/.git" ] || die "Repo tidak ditemukan di $REPO_DIR (pakai --repo)."
cd "$REPO_DIR"
ok "root, docker, repo $REPO_DIR"

# ---------- 2. .env.production ----------
step "2/8 Environment produksi (.env.production)"

# File env: pakai yang ada; bila belum ada, turunkan dari contoh + nilai domain.
if [ ! -f .env.production ]; then
  cp .env.production.example .env.production
  sed -i "s|^APP_URL=.*|APP_URL=${APP_URL}|; s|^CORS_ORIGIN=.*|CORS_ORIGIN=${APP_URL}|; s|^TRUST_PROXY=.*|TRUST_PROXY=true|" .env.production
  grep -q '^APP_BIND_IP=' .env.production || echo 'APP_BIND_IP=127.0.0.1' >> .env.production
  ok ".env.production dibuat dari contoh"
fi

PW=$(openssl rand -hex 24)
S1=$(openssl rand -base64 48 | tr -d '\n')
S2=$(openssl rand -base64 48 | tr -d '\n')
S3=$(openssl rand -base64 48 | tr -d '\n')
AP=$(openssl rand -base64 18 | tr -d '\n/=+')
ADMIN_CRED_FILE="/root/exam-admin-credentials.txt"

# Isi HANYA placeholder yang masih ada (re-run tidak menimpa secret lama).
if grep -q '__GEN_POSTGRES_PASSWORD__' .env.production; then
  sed -i "s|__GEN_POSTGRES_PASSWORD__|$PW|g" .env.production;              ok "POSTGRES_PASSWORD digenerate"
elif grep -q 'GANTI_PASSWORD_PRODUKSI' .env.production; then
  sed -i "s|GANTI_PASSWORD_PRODUKSI_KUAT|$PW|; s|GANTI_PASSWORD_PRODUKSI|$PW|g" .env.production; ok "POSTGRES_PASSWORD digenerate"
else ok "POSTGRES_PASSWORD sudah terisi (dipertahankan)"; fi

if grep -q '__GEN_SECRET_1__' .env.production; then
  sed -i "s|__GEN_SECRET_1__|$S1|; s|__GEN_SECRET_2__|$S2|; s|__GEN_SECRET_3__|$S3|; s|__GEN_ADMIN_PASSWORD__|$AP|" .env.production
  { echo "# Kredensial admin Monitoring Ujian — generated $(date -Is)"; echo "username: admin"; echo "password: $AP"; } > "$ADMIN_CRED_FILE"
  chmod 600 "$ADMIN_CRED_FILE"
  ok "JWT/signature/admin secrets digenerate -> $ADMIN_CRED_FILE"
else
  sed -i "s|CHANGE_ME_access_secret_at_least_32_chars|$S1|; s|CHANGE_ME_refresh_secret_at_least_32_chars|$S2|" .env.production
  if grep -q '^API_SIGNATURE_SECRET=$' .env.production; then sed -i "s|^API_SIGNATURE_SECRET=$|API_SIGNATURE_SECRET=$S3|" .env.production; fi
  ok "secret lama dipertahankan (placeholder example diganti bila ada)"
fi

if grep -q '__FILL_ADMIN_EMAIL__' .env.production; then
  sed -i "s|__FILL_ADMIN_EMAIL__|$ADMIN_EMAIL|" .env.production;           ok "SEED_ADMIN_EMAIL=$ADMIN_EMAIL"
elif ! grep -q '^SEED_ADMIN_EMAIL=' .env.production; then
  { echo "SEED_ADMIN_USERNAME=admin"; echo "SEED_ADMIN_EMAIL=$ADMIN_EMAIL"; echo "SEED_ADMIN_PASSWORD=$AP"; } >> .env.production
  { echo "# Kredensial admin Monitoring Ujian — generated $(date -Is)"; echo "username: admin"; echo "password: $AP"; } > "$ADMIN_CRED_FILE"
  chmod 600 "$ADMIN_CRED_FILE"
  ok "SEED_ADMIN_* ditambahkan"
fi

# Nilai yang pasti untuk deployment publik via reverse proxy:
sed -i "s|^APP_URL=.*|APP_URL=${APP_URL}|; s|^CORS_ORIGIN=.*|CORS_ORIGIN=${APP_URL}|; s|^TRUST_PROXY=.*|TRUST_PROXY=true|; s|^COOKIE_SECURE=.*|COOKIE_SECURE=true|; s|^DEBUG_MODE=.*|DEBUG_MODE=false|" .env.production
grep -q '^APP_BIND_IP=' .env.production || echo 'APP_BIND_IP=127.0.0.1' >> .env.production
chmod 600 .env.production

# Cek placeholder HANYA pada baris non-komentar: teks dokumentasi di file env
# (mis. "# secret WAJIB nilai baru, bukan placeholder CHANGE_ME") bisa memuat
# kata placeholder dan bukan nilai yang perlu diisi.
LEFTOVER=$(grep -nE '__GEN|__FILL|CHANGE_ME|GANTI_PASSWORD' .env.production | grep -vE ':[[:space:]]*#' || true)
if [ -n "$LEFTOVER" ]; then
  echo "$LEFTOVER"
  die "Masih ada placeholder di .env.production — isi manual lalu ulangi."
fi
ok ".env.production lengkap, tanpa placeholder tersisa"

# Mode --env-only: berhenti di sini, .env.production sudah siap.
if [ "$ENV_ONLY" -eq 1 ]; then
  step "Mode --env-only selesai: .env.production siap"
  echo "  File          : $REPO_DIR/.env.production (chmod 600)"
  if [ -f "$ADMIN_CRED_FILE" ]; then
    echo "  Admin baru    : username 'admin', password di $ADMIN_CRED_FILE"
  else
    echo "  Admin         : secret lama dipertahankan (tidak digenerate ulang)"
  fi
  echo "  Deploy penuh  : bash setup.sh --email email@kamu.com"
  echo "  Log           : $LOG"
  exit 0
fi

# ---------- 3. file deploy (self-heal bila hilang) ----------
step "3/8 File deploy (compose override + nginx conf)"
mkdir -p deploy
if [ ! -f deploy/docker-compose.vps.yml ]; then
  cat > deploy/docker-compose.vps.yml <<'EOF'
# Override VPS publik: api bind 127.0.0.1 saja (port published Docker menembus
# ufw; hanya nginx yang menghadap internet). Butuh Compose >= v2.24.4 (!override).
services:
  api:
    ports: !override
      - "${APP_BIND_IP:-127.0.0.1}:${APP_PORT:-3000}:3000"
EOF
  ok "deploy/docker-compose.vps.yml dibuat"
else ok "deploy/docker-compose.vps.yml ada"; fi

NGINX_CONF="deploy/nginx-${DOMAIN}.conf"
if [ ! -f "$NGINX_CONF" ] && [ ! -f deploy/nginx-0xnote.conf ]; then
  cat > "$NGINX_CONF" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    client_max_body_size 10m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;

        # SSE / streaming monitoring ujian
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
EOF
  ok "$NGINX_CONF dibuat"
else
  NGINX_CONF=$([ -f "$NGINX_CONF" ] && echo "$NGINX_CONF" || echo deploy/nginx-0xnote.conf)
  ok "pakai $NGINX_CONF"
fi

# ---------- 4. build & start stack ----------
step "4/8 Build & start stack (bisa 5-15 menit)"
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml -f deploy/docker-compose.vps.yml"
$COMPOSE up -d --build || die "Build/start gagal — cek output di atas."
ok "stack up"

step "4b/8 Migrasi database + seed"
$COMPOSE run --rm migrate || die "migrate gagal — cek log: $COMPOSE logs migrate"
ok "migrasi + seed selesai"

# tunggu api sehat
APP_PORT_VAL=$(grep -E '^APP_PORT=' .env.production | cut -d= -f2); APP_PORT_VAL=${APP_PORT_VAL:-3000}
HEALTH_OK=0
for _ in $(seq 1 30); do
  if curl -sf -m 5 "http://127.0.0.1:${APP_PORT_VAL}/api/health" >/dev/null 2>&1; then HEALTH_OK=1; break; fi
  sleep 2
done
[ "$HEALTH_OK" -eq 1 ] || die "api tidak sehat setelah 60 detik: $COMPOSE logs api --tail 50"
ok "health check lokal OK (127.0.0.1:${APP_PORT_VAL})"

BIND=$(ss -tlnH | grep ":${APP_PORT_VAL} " | awk '{print $4}' | head -1 || true)
case "$BIND" in
  127.0.0.1:*|"[::1]:*") ok "api terikat hanya di localhost ($BIND)";;
  *) echo "   [PERINGATAN] api terikat di $BIND — override VPS mungkin tidak terpakai";;
esac

# ---------- 5. nginx + TLS ----------
step "5/8 nginx + HTTPS (Let's Encrypt)"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nginx certbot python3-certbot-nginx >/dev/null
ok "nginx + certbot terpasang"

# Bersihkan traefik yatim yang merebut 80/443 (sisa percobaan sebelumnya).
if ss -tlnH | grep -qE ':(80|443)\s'; then
  HOLDER_IS_NGINX=0
  if systemctl is-active --quiet nginx; then HOLDER_IS_NGINX=1; fi
  if [ "$HOLDER_IS_NGINX" -eq 0 ]; then
    TRAEFIK_IDS=$(docker ps -q --filter "name=traefik" || true)
    if [ -n "$TRAEFIK_IDS" ]; then
      echo "   port 80/443 dipegang Traefik — dihentikan..."
      docker stop $TRAEFIK_IDS >/dev/null && docker rm $TRAEFIK_IDS >/dev/null || true
      sleep 2
    fi
  fi
fi

SITE_CONF="/etc/nginx/sites-available/${DOMAIN}.conf"
# PENTING: certbot MENGEDIT file site conf ini saat penerbitan (menambah blok
# listen 443 ssl + redirect http->https). Menimpanya tanpa syarat dari repo
# pada re-run akan menghilangkan HTTPS. Timpa hanya bila file belum ada atau
# belum mengandung konfigurasi SSL.
if [ -f "$SITE_CONF" ] && grep -q "ssl_certificate" "$SITE_CONF"; then
  ok "site conf sudah dikelola certbot (blok SSL utuh) — TIDAK ditimpa"
else
  cp "$NGINX_CONF" "$SITE_CONF"
  ok "site conf dipasang dari repo ($NGINX_CONF)"
fi
ln -sf "$SITE_CONF" "/etc/nginx/sites-enabled/${DOMAIN}.conf"
rm -f /etc/nginx/sites-enabled/default
nginx -t || die "konfigurasi nginx invalid — perbaiki $NGINX_CONF"
systemctl enable --now nginx >/dev/null 2>&1 || true
systemctl restart nginx
ok "nginx aktif, site ${DOMAIN} terpasang"

if [ -d "/etc/letsencrypt/live/${DOMAIN}" ]; then
  # Sertifikat sudah ada — pastikan JUGA terpasang di nginx: bila conf baru
  # saja ditimpa dari repo (tanpa blok ssl), pasang ulang non-interaktif.
  if ! grep -q "ssl_certificate" "$SITE_CONF"; then
    certbot install --cert-name "$DOMAIN" --nginx --redirect \
      || die "certbot install gagal untuk sertifikat yang sudah ada"
    ok "blok SSL dipasang ulang ke nginx (certbot install)"
  else
    ok "sertifikat sudah ada & terpasang — renewal otomatis via timer certbot"
  fi
else
  [ -n "$CERT_EMAIL" ] || die "Sertifikat belum ada: jalankan dengan --email email@kamu.com"
  certbot --nginx -d "$DOMAIN" --redirect -m "$CERT_EMAIL" --agree-tos --no-eff-email \
    || die "certbot gagal — pastikan DNS ${DOMAIN} -> IP server ini dan port 80 terbuka"
  ok "sertifikat terpasang + redirect http->https"
fi

# ---------- 6. hardening ----------
step "6/8 Hardening (ufw, fail2ban, auto-update)"

# Redis memperingatkan "Memory overcommit must be enabled" dan BGSAVE/replikasi
# bisa gagal di bawah tekanan memori bila vm.overcommit_memory=0. Setting ini
# tingkat HOST kernel (tidak bisa dari dalam container), jadi dipersist di sini.
if [ "$(cat /proc/sys/vm/overcommit_memory)" != "1" ]; then
  echo 'vm.overcommit_memory = 1' > /etc/sysctl.d/99-redis-overcommit.conf
  sysctl -w vm.overcommit_memory=1 >/dev/null
  ok "vm.overcommit_memory=1 (persist di /etc/sysctl.d/99-redis-overcommit.conf)"
else ok "vm.overcommit_memory=1 sudah aktif"; fi

ufw allow OpenSSH >/dev/null
ufw allow 80/tcp  >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ok "ufw: 22/80/443 saja ($(ufw status | grep -c ALLOW) rule ALLOW)"

DEBIAN_FRONTEND=noninteractive apt-get install -y -qq fail2ban unattended-upgrades >/dev/null
systemctl enable --now fail2ban >/dev/null
echo 'unattended-upgrades unattended-upgrades/enable_auto_updates boolean true' | debconf-set-selections
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null
ok "fail2ban + unattended-upgrades aktif"

# ---------- 7. backup harian ----------
step "7/8 Cron backup database harian (02:17, retensi 14 hari)"
mkdir -p /opt/backups
if [ ! -f /etc/cron.d/exam-backup ]; then
  cat > /etc/cron.d/exam-backup <<'EOF'
SHELL=/bin/bash
17 2 * * * root docker exec exam-prod-db sh -c 'pg_dump -U exam exam_monitoring | gzip' > /opt/backups/db-$(date +\%F).sql.gz && find /opt/backups -name 'db-*.sql.gz' -mtime +14 -delete
EOF
  chmod 644 /etc/cron.d/exam-backup
  ok "cron /etc/cron.d/exam-backup dibuat"
else ok "cron backup sudah ada"; fi

# ---------- 8. verifikasi ----------
step "8/8 Verifikasi akhir"
$COMPOSE ps --format 'table {{.Name}}\t{{.Status}}' 2>/dev/null || $COMPOSE ps
if curl -sf -m 10 "${APP_URL}/api/health" >/dev/null; then
  ok "${APP_URL}/api/health -> OK (HTTPS hidup)"
else
  echo "   [PERINGATAN] ${APP_URL}/api/health belum merespons."
  echo "   Cek: dig +short ${DOMAIN} (harus IP server), ufw status, nginx -t"
fi

# ---------- opsional: kunci SSH ----------
if [ "$LOCK_SSH" -eq 1 ]; then
  step "Opsional: mengunci SSH (root login & password OFF)"
  CANDIDATES=$(find /home -maxdepth 3 -path '*/.ssh/authorized_keys' -size +0c 2>/dev/null || true)
  if [ -z "$CANDIDATES" ]; then
    echo "   [DILEWATI] Tidak ada user non-root dengan authorized_keys terisi."
    echo "   Pasang dulu key kamu (Fase 1a docs/DEPLOYMENT-VPS.md), lalu ulangi dengan --lock-ssh."
  else
    echo "   User dengan key SSH: "; echo "$CANDIDATES" | sed 's/^/     /'
    echo "   PENTING: pastikan kamu BISA login sebagai user itu pakai key dari laptop!"
    printf "   Ketik 'kunci' untuk lanjut, selain itu dibatalkan: "
    read -r ANSWER
    if [ "$ANSWER" = "kunci" ]; then
      cat > /etc/ssh/sshd_config.d/99-hardening.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
MaxAuthTries 3
EOF
      sshd -t && systemctl reload ssh
      ok "SSH dikunci. Jalur darurat: Browser Terminal panel Hostinger."
    else
      echo "   [DIBATALKAN] SSH tidak dikunci."
    fi
  fi
fi

# ---------- ringkasan ----------
step "SELESAI"
cat <<EOF
  Aplikasi   : ${APP_URL}
  Health     : ${APP_URL}/api/health
  Login      : username 'admin', password lihat ${ADMIN_CRED_FILE}
               (ganti password setelah login pertama!)
  Log setup  : ${LOG}
  Stack      : cd ${REPO_DIR} && docker compose -f docker-compose.prod.yml ps
  Update     : git pull && bash setup.sh   (idempotent, secret tidak digenerate ulang)

  Sisa manual (lihat docs/DEPLOYMENT-VPS.md):
   - Fase 1a: pasang key Mac ke user ghroot67, lalu jalankan ulang dengan
     --lock-ssh untuk mematikan login root & password.
   - Backup off-site berkala dari /opt/backups.
EOF
