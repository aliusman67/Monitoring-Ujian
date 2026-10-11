# CLAUDE.md — Monitoring Ujian

## Tech stack

### Web & API
- **React 19** + **Next.js 15** (App Router) — frontend web dan backend API (Route Handlers) dalam satu aplikasi
- **PostgreSQL 16** — basis data
- **Prisma 6** — ORM (`prisma/schema.prisma`, migrasi di `prisma/migrations/`)
- **Redis 7** — cache, rate limit, anti-replay, pub/sub SSE (opsional; fallback in-memory bila `REDIS_URL` kosong)
- **TypeScript** + Node.js 22

### Mobile
- **React Native (Expo, development build)** + TypeScript — aplikasi **siswa** (Android dulu, iOS menyusul) di repo terpisah `mobile-quiz` (github.com/ZanCo21/mobile-quiz); konsumsi API via JWT Bearer. PRD mobile tetap di `docs/mobile/`
