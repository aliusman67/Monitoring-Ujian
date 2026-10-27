# Deployment VPS Hostinger — 0xnote.tech

Panduan deploy + hardening untuk VPS produksi. Semua perintah dijalankan di
server kecuali yang ditandai **(Mac)**.

## Kondisi server (hasil inspeksi 2026-10-27)

| Item | Nilai |
|---|---|
| IP publik | `179.197.250.5` |
| OS | Ubuntu 24.04.5 LTS |
| Spek | 2 vCPU / 8 GB RAM / 96 GB disk — cukup; **tidak perlu swap** |
| Docker | 29.9.2 + Compose v5.6.1 ✅ terpasang |
| Repo | `/opt/Monitoring-Ujian` (branch `main`, owner `ghroot67`, remote SSH GitHub) ✅ |
| DNS | A record `@` → `179.197.250.5` ✅ (NS Hostinger) |
| User admin | `ghroot67` (uid 1000, grup `sudo`) ✅ ada |
| nginx | terpasang tapi status **failed** → diperbaiki di Fase 4 |
| ufw | inactive → Fase 1 |
| fail2ban, certbot | belum ada → Fase 1 & 4 |
| sshd | `PermitRootLogin yes` → dikunci di Fase 5 |

Urutan sengaja dibuat anti-terkunci: akses user `ghroot67` diverifikasi dulu
(Fase 1), login root baru dimatikan di akhir (Fase 5). Kalau ada masalah,
**Browser Terminal di panel Hostinger selalu bisa dipakai** sebagai jalur
darurat (tidak lewat sshd).

---

## Fase 1 — Hardening dasar + akses user admin

### 1a. Pasang key Mac kamu ke user `ghroot67`

**(Mac)** — catat public key personal kamu:

```bash
cat ~/.ssh/id_ed25519.pub
```

Login sebagai root (panel Hostinger → Browser Terminal, atau SSH root seperti
biasa), lalu **(server)**:

```bash
install -d -m 700 -o ghroot67 -g users /home/ghroot67/.ssh
echo 'TEMPEL_PUBLIC_KEY_MAC_DI_SINI' >> /home/ghroot67/.ssh/authorized_keys
chown ghroot67:users /home/ghroot67/.ssh/authorized_keys
chmod 600 /home/ghroot67/.ssh/authorized_keys
usermod -aG docker ghroot67   # agar bisa jalankan docker compose tanpa sudo
```

**(Mac)** — verifikasi login sebagai `ghroot67` PAKAI KEY:

```bash
ssh ghroot67@179.197.250.5 'whoami && docker ps'
```

Harus keluar `ghroot67` tanpa diminta password. **Jangan lanjut ke Fase 5
sebelum ini berhasil.**

### 1b. Firewall (ufw)

**(server, sebagai `ghroot67`)**:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable          # jawab y
sudo ufw status verbose
```

> Catatan penting: port yang di-publish Docker **menembus ufw** (Docker
> menulis aturan iptables sendiri). Karena itu port api di-bind ke
> `127.0.0.1` lewat `deploy/docker-compose.vps.yml` (Fase 3) — itulah yang
> benar-benar mengunci port 3000 dari internet, bukan ufw.

### 1c. fail2ban + update keamanan otomatis

```bash
sudo apt update
sudo apt install -y fail2ban unattended-upgrades
sudo systemctl enable --now fail2ban
sudo dpkg-reconfigure -plow unattended-upgrades   # pilih Yes
sudo fail2ban-client status sshd                  # jail sshd aktif
```

---

## Fase 2 — File environment produksi

### 2a. Transfer file baru dari Mac

File `.env.production`, `deploy/docker-compose.vps.yml`, dan
`deploy/nginx-0xnote.conf` sudah disiapkan di repo lokal (`.env.production`
di-gitignore, jadi harus di-scp; folder `deploy/` sebaiknya nanti ikut
di-commit).

**(Mac)**:

```bash
cd ~/Dev/Monitoring-Ujian
scp .env.production ghroot67@179.197.250.5:/opt/Monitoring-Ujian/.env.production
ssh ghroot67@179.197.250.5 'mkdir -p /opt/Monitoring-Ujian/deploy'
scp deploy/docker-compose.vps.yml deploy/nginx-0xnote.conf \
    ghroot67@179.197.250.5:/opt/Monitoring-Ujian/deploy/
```

### 2b. Generate secret DI SERVER (jangan pernah lewat chat/email)

**(server)**:

```bash
cd /opt/Monitoring-Ujian

PW=$(openssl rand -hex 24)
S1=$(openssl rand -base64 48 | tr -d '\n')
S2=$(openssl rand -base64 48 | tr -d '\n')
S3=$(openssl rand -base64 48 | tr -d '\n')
AP=$(openssl rand -base64 18 | tr -d '\n/=+')

sed -i "s|__GEN_POSTGRES_PASSWORD__|$PW|g; s|__GEN_SECRET_1__|$S1|; s|__GEN_SECRET_2__|$S2|; s|__GEN_SECRET_3__|$S3|; s|__GEN_ADMIN_PASSWORD__|$AP|" .env.production
chmod 600 .env.production

nano .env.production   # isi SEED_ADMIN_EMAIL dengan email admin sebenarnya
grep -c "__GEN\|__FILL" .env.production   # harus 0 — semua placeholder terisi

echo "=========================================="
echo "PASSWORD ADMIN (simpan sekarang, hanya tampil sekali):"
echo "  username: admin"
echo "  password: $AP"
echo "=========================================="
```

> `SEED_ADMIN_*` hanya dipakai saat seed pertama (migrate). Setelah akun
> admin terbentuk, password sebaiknya diganti dari dalam aplikasi dan nilai
> di `.env.production` tidak lagi berpengaruh.

---

## Fase 3 — Build & jalankan stack

**(server)** — build Next.js di 2 vCPU bisa 5–15 menit; pakai `nohup` agar
tidak mati kalau koneksi SSH putus:

```bash
cd /opt/Monitoring-Ujian

nohup docker compose --env-file .env.production \
  -f docker-compose.prod.yml -f deploy/docker-compose.vps.yml \
  up -d --build > /tmp/deploy.log 2>&1 &

tail -f /tmp/deploy.log     # tunggu sampai "Started" / prompt kembali
```

Jalankan migrasi + seed (one-shot):

```bash
docker compose --env-file .env.production \
  -f docker-compose.prod.yml -f deploy/docker-compose.vps.yml \
  run --rm migrate
```

Cek kesehatan stack:

```bash
docker compose -f docker-compose.prod.yml ps      # postgres, redis, api: healthy/running
curl -s http://127.0.0.1:3000/api/health          # harus respons OK
ss -tlnp | grep 3000                              # harus 127.0.0.1:3000, BUKAN 0.0.0.0
```

---

## Fase 4 — nginx + TLS (domain bisa diakses)

nginx di server ini sedang **failed** — diagnosa dulu:

```bash
sudo nginx -t                          # baca errornya
sudo journalctl -u nginx -n 30 --no-pager
```

Kalau errornya aneh/berakar dari template bawaan, reinstall bersih:

```bash
sudo apt install --reinstall -y nginx
```

Pasang site config aplikasi:

```bash
cd /opt/Monitoring-Ujian
sudo cp deploy/nginx-0xnote.conf /etc/nginx/sites-available/0xnote.conf
sudo ln -sf /etc/nginx/sites-available/0xnote.conf /etc/nginx/sites-enabled/0xnote.conf
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl enable --now nginx && sudo systemctl restart nginx
```

Sertifikat Let's Encrypt (ganti email):

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d 0xnote.tech --redirect -m EMAIL_KAMU@example.com --agree-tos --no-eff-email
systemctl list-timers | grep certbot   # auto-renew harus terdaftar
```

Uji dari internet:

```bash
curl -s https://0xnote.tech/api/health
```

---

## Fase 5 — Kunci SSH (setelah Fase 1a TERVERIFIKASI!)

⚠️ Jangan jalankan fase ini sebelum `ssh ghroot67@179.197.250.5` dari Mac
berhasil pakai key. Biarkan satu sesi SSH lama tetap terbuka saat menguji.

**(server)**:

```bash
sudo tee /etc/ssh/sshd_config.d/99-hardening.conf > /dev/null <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
MaxAuthTries 3
EOF

sudo sshd -t && sudo systemctl reload ssh
```

**(Mac)** — di terminal BARU, uji lagi:

```bash
ssh ghroot67@179.197.250.5 'echo aman'          # harus berhasil
ssh root@179.197.250.5                          # harus DITOLAK
```

Kalau terkunci: pakai Browser Terminal di panel Hostinger → hapus
`/etc/ssh/sshd_config.d/99-hardening.conf` → `systemctl reload ssh`.

---

## Fase 6 — Verifikasi akhir

1. Buka `https://0xnote.tech` → login sebagai admin (password dari Fase 2b).
2. Portal guru/admin: buat ujian dummy, upload satu gambar soal (uji volume
   `uploads` + `client_max_body_size`).
3. Login siswa di dua perangkat → cek SSE monitoring berjalan real-time
   (tanpa buffering nginx, event harus tiba seketika).
4. Dari Mac: `BASE_URL=https://0xnote.tech ./scripts/smoke-test.sh` (sesuaikan
   cara pakai script).
5. `sudo fail2ban-client status sshd` → pastikan jail hidup.

---

## Backup harian (WAJIB — ini data ujian)

**(server)**:

```bash
sudo mkdir -p /opt/backups
sudo tee /etc/cron.d/exam-backup > /dev/null <<'EOF'
SHELL=/bin/bash
17 2 * * * root docker exec exam-prod-db sh -c 'pg_dump -U exam exam_monitoring | gzip' > /opt/backups/db-$(date +\%F).sql.gz && find /opt/backups -name 'db-*.sql.gz' -mtime +14 -delete
EOF
```

Tes manual sekali: `sudo run-parts --test /etc/cron.d` tidak perlu; cukup
tunggu jam 02:17 atau jalankan perintah `docker exec ...`-nya langsung.
Simpan juga salinan off-site (scp ke Mac / object storage) secara berkala —
backup di disk yang sama tidak melindungi dari VPS hilang/rusak.

---

## Update rilis berikutnya

**(Mac)**: push ke `main` (atau merge PR dari `development`).
**(server)**:

```bash
cd /opt/Monitoring-Ujian
git pull
docker compose --env-file .env.production \
  -f docker-compose.prod.yml -f deploy/docker-compose.vps.yml \
  up -d --build
docker compose --env-file .env.production \
  -f docker-compose.prod.yml -f deploy/docker-compose.vps.yml \
  run --rm migrate
curl -s http://127.0.0.1:3000/api/health
```

> `deploy/docker-compose.vps.yml` hasil scp adalah file untracked di server —
> aman terhadap `git pull`. Lebih rapi: commit folder `deploy/` + dokumen ini
> ke repo (lihat catatan git di bawah), lalu hapus kebutuhan scp ke depannya.

---

## Troubleshooting

| Gejala | Cek |
|---|---|
| `https://0xnote.tech` tidak bisa dibuka | `sudo nginx -t`, `sudo systemctl status nginx`, `dig +short 0xnote.tech` harus = IP VPS |
| Login looping ke /login | `COOKIE_SECURE=true` + pastikan akses via HTTPS (bukan `http://IP:3000`) |
| api tidak start | `docker compose -f docker-compose.prod.yml logs api --tail 100`; pastikan tidak ada placeholder `__GEN_*__` tersisa di `.env.production` |
| migrate gagal | `docker compose ... logs migrate`; pastikan postgres `healthy` dulu |
| port 3000 terbuka ke publik | pastikan `-f deploy/docker-compose.vps.yml` selalu ikut; `ss -tlnp | grep 3000` harus `127.0.0.1` |
| build lambat/OOM | 8 GB cukup; pantau `free -h` selama build |
| certbot gagal | port 80 harus reachable dari internet (`ufw status`), DNS sudah propagasi |

## Catatan git di Mac

Git lokal sedang error *Xcode license*. Perbaiki sekali agar bisa commit
folder `deploy/` dan dokumen ini:

```bash
sudo xcodebuild -license accept
```
