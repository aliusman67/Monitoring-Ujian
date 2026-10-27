#!/usr/bin/env bash
# =============================================================================
# generate-env.sh — automation khusus .env.production (TANPA deploy).
#
# Melakukan persis tahap "2/8 Environment produksi" milik setup.sh:
#   - generate & isi semua secret via openssl (HANYA yang masih placeholder;
#     nilai yang sudah terisi tidak pernah ditimpa -> aman dijalankan ulang)
#   - set APP_URL & CORS_ORIGIN = https://<domain>, TRUST_PROXY=true,
#     COOKIE_SECURE=true, DEBUG_MODE=false, APP_BIND_IP=127.0.0.1
#   - password admin seed disimpan ke /root/exam-admin-credentials.txt (600)
#   - TOLAK jalan (exit 1) bila masih ada placeholder tersisa
#     (__GEN_* / __FILL_* / CHANGE_ME / GANTI_PASSWORD)
#
# File ini wrapper tipis ke `setup.sh --env-only` supaya logika env hanya ada
# SATU tempat (anti-drift). Jalankan dari mana saja:
#
#   sudo bash scripts/generate-env.sh [--domain 0xnote.tech] [--admin-email a@b.c]
#
# Semua argumen setup.sh didukung dan diteruskan apa adanya.
# =============================================================================
set -euo pipefail

ROOT_DIR=$(cd "$(dirname "$0")/.." && pwd)
SETUP="$ROOT_DIR/setup.sh"

if [ ! -f "$SETUP" ]; then
  echo "ERROR: setup.sh tidak ditemukan di $ROOT_DIR" >&2
  echo "Script ini adalah wrapper 'setup.sh --env-only'. Pastikan setup.sh" >&2
  echo "ikut ter-copy ke server (satu folder di atas scripts/)." >&2
  exit 1
fi

# Jangan menduplikasi flag bila pemanggil sudah menyertakan --env-only sendiri.
for a in "$@"; do
  if [ "$a" = "--env-only" ]; then exec bash "$SETUP" "$@"; fi
done
exec bash "$SETUP" --env-only "$@"
