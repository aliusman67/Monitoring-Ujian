# syntax=docker/dockerfile:1
#
# =============================================================================
# Dua profile runtime yang sengaja dibedakan:
#
#   development  (target: development, docker-compose.yml)
#     - `npm run dev` : hot reload / compile-on-request, murah untuk coding,
#       TIDAK layak dipakai saat ujian.
#     - NODE_ENV=development + DEBUG_MODE=true : logging Prisma longgar,
#       cookie Secure DIMATIKAN (http localhost), reset-password URL dicetak ke
#       log agar bisa diuji tanpa SMTP.
#     - Semua konfigurasi datang RUNTIME lewat env_file .env (dev) compose.
#
#   production   (target: production, docker-compose.prod.yml)
#     - Build sekali (standalone output) -> `node server.js`.
#     - NODE_ENV=production : cookie Secure, HSTS aktif, log Prisma minimal,
#       tautan reset TIDAK dicetak. Mode debug dipaksa mati (ENV DEBUG_MODE=
#       false di sini + guard di src/lib/env.ts) walau .env.production salah.
#     - Non-root, healthcheck, tanpa source map/dev tooling.
#     - Konfigurasi runtime lewat env_file .env.production (bukan .env dev).
#
# PENTING: TIDAK ADA secret yang di-bake ke image di kedua stage. Nilai runtime
# selalu lewat environment. .dockerignore memblokir .env* dari context build.
# =============================================================================

ARG APP_VERSION=0.1.0

# ---------- base ----------
FROM node:22-alpine AS base
WORKDIR /app
# OpenSSL dibutuhkan Prisma engine di Alpine
RUN apk add --no-cache openssl libc6-compat

# ---------- deps ----------
FROM base AS deps
# Lockfile TANPA glob `*`: `npm ci` menolak jalan tanpa package-lock.json dan
# error-nya membingungkan bila file hilang dari context - lebih baik gagal
# cepat dan jelas di langkah COPY ini.
COPY package.json package-lock.json ./
# devDependencies ikut: `prisma` CLI dibutuhkan `prisma generate` di kedua stage.
# Cache mount BuildKit: unduhan npm dipakai ulang antar-build (lebih cepat,
# tetap deterministik karena `npm ci` menghapus node_modules lama).
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# ---------- development ----------
# ENV dev vs prod dibedakan di sini. Perubahan perilaku aplikasi yang membaca
# nilai ini: src/lib/env.ts (isProduction), session.ts (cookie Secure),
# prisma.ts (logging), forgot-password (cetak token ke log saat dev).
FROM base AS development
ARG APP_VERSION
ENV NODE_ENV=development \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
# WATCHPACK_POLLING: hot reload via bind-mount di Docker macOS/Windows sering
# kehilangan event filesystem; polling menjamin HMR jalan.
ENV WATCHPACK_POLLING=true
LABEL org.opencontainers.image.title="exam-monitoring-api" \
      org.opencontainers.image.version="${APP_VERSION}" \
      env="development"

COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
EXPOSE 3000
# Tidak ada HEALTHCHECK di dev: restart-per-edit akan memicu flapping palsu.
CMD ["npm", "run", "dev"]

# ---------- builder ----------
FROM base AS builder
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# `public/` boleh kosong (aplikasi ini API-murni), tetapi stage production
# melakukan COPY darinya - pastikan direktamanya SELALU ada agar build tidak
# gagal saat folder tersebut terhapus dari repo.
RUN mkdir -p public
# `npm run build` sudah = `prisma generate && next build` (lihat package.json),
# jadi generate TIDAK diulang di sini.
RUN npm run build

# ---------- production ----------
FROM base AS production
ARG APP_VERSION
# DEBUG_MODE=false dipatok di image: perlindungan berlapis agar mode debug
# tidak pernah aktif di produksi walau file env runtime salah mengisi.
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    DEBUG_MODE=false \
    PORT=3000 \
    HOSTNAME=0.0.0.0
# HOSTNAME=0.0.0.0 wajib: default Next standalone bind ke localhost dan
# kontainer jadi tidak terjangkau dari jaringan sekolah.
LABEL org.opencontainers.image.title="exam-monitoring-api" \
      org.opencontainers.image.version="${APP_VERSION}" \
      env="production"
# Kontrak environment RUNTIME produksi (diisi via .env.production + compose -f
# docker-compose.prod.yml --env-file .env.production, JANGAN bake ke image):
#   wajib : DATABASE_URL, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET
#   signature: SIGNATURE_ENFORCE (off|warn|jwt|all) + API_SIGNATURE_SECRET (bila != off)
#   opsional: REDIS_URL (multi-instance), CORS_ORIGIN (domain frontend),
#             TRUST_PROXY (false bila terpapar tanpa proxy),
#             COOKIE_SECURE (default true di production; false HANYA untuk
#             jaringan tertutup/audit via http://<ip> — tanpa TLS login lewat
#             IP akan looping karena browser menolak cookie Secure)
#   Secret JWT & signature: openssl rand -base64 48

RUN addgroup -g 1001 -S nodejs && adduser -S nextjs -u 1001

# Direktori upload (UPLOAD_DIR default ./uploads relatif thd /app). Dibuat
# SEBELUM USER + dimiliki nextjs agar named-volume `uploads:` di compose
# mewarisi ownership ini — kontainer non-root bisa menulis tanpa chmod host.
RUN mkdir -p /app/uploads && chown -R nextjs:nodejs /app/uploads

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma

USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
