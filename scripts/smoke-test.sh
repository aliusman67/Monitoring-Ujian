#!/usr/bin/env bash
#
# Smoke test alur utama API monitoring ujian.
# Jalankan setelah `docker compose up -d` dan seed selesai.
#
#   ./scripts/smoke-test.sh [BASE_URL]
#
# Menguji kedua jalur auth, lalu satu siklus quiz penuh:
# buat -> publish -> siswa join -> start -> jawab -> langgar -> monitor -> submit -> hasil.

set -euo pipefail

BASE="${1:-http://localhost:3000}"
COOKIES="$(mktemp)"
trap 'rm -f "$COOKIES"' EXIT

PASS=0
FAIL=0

step() { printf '\n\033[1m== %s\033[0m\n' "$1"; }
ok()   { printf '  \033[32mOK\033[0m   %s\n' "$1"; PASS=$((PASS + 1)); }
bad()  { printf '  \033[31mGAGAL\033[0m %s\n' "$1"; FAIL=$((FAIL + 1)); }

# jq wajib ada untuk membaca respons JSON
command -v jq >/dev/null || { echo "Butuh jq: brew install jq"; exit 1; }

check() { # check <deskripsi> <json> <ekspresi jq>
  if [ "$(echo "$2" | jq -r "$3" 2>/dev/null)" = "true" ]; then ok "$1"; else
    bad "$1"; echo "$2" | jq -c '.error // .' 2>/dev/null | head -3 | sed 's/^/       /'
  fi
}

step "Kesehatan layanan"
HEALTH=$(curl -sS "$BASE/api/health")
check "GET /api/health" "$HEALTH" '.data.database == "up"'

step "Auth jalur session (web)"
LOGIN=$(curl -sS -c "$COOKIES" -X POST "$BASE/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@smpn5.sch.id","password":"Admin#12345"}')
check "login admin" "$LOGIN" '.success'
CSRF=$(echo "$LOGIN" | jq -r '.data.session.csrfToken')

ME=$(curl -sS -b "$COOKIES" "$BASE/api/auth/me")
check "GET /api/auth/me via cookie" "$ME" '.data.role == "ADMIN"'

NOCSRF=$(curl -sS -b "$COOKIES" -X POST "$BASE/api/subjects" \
  -H 'Content-Type: application/json' -d '{"code":"XX","name":"Tes"}')
check "POST tanpa header CSRF ditolak" "$NOCSRF" '.error.code == "FORBIDDEN"'

step "Auth jalur JWT (mobile)"
TOKEN=$(curl -sS -X POST "$BASE/api/auth/token" \
  -H 'Content-Type: application/json' \
  -d '{"email":"budi.guru@smpn5.sch.id","password":"Guru#12345","deviceId":"smoke-test"}')
check "ambil token guru" "$TOKEN" '.data.tokens.accessToken != null'
GURU=$(echo "$TOKEN" | jq -r '.data.tokens.accessToken')
REFRESH=$(echo "$TOKEN" | jq -r '.data.tokens.refreshToken')

ROTATE=$(curl -sS -X POST "$BASE/api/auth/refresh" \
  -H 'Content-Type: application/json' -d "{\"refreshToken\":\"$REFRESH\"}")
check "rotasi refresh token" "$ROTATE" '.data.tokens.accessToken != null'

REUSE=$(curl -sS -X POST "$BASE/api/auth/refresh" \
  -H 'Content-Type: application/json' -d "{\"refreshToken\":\"$REFRESH\"}")
check "refresh token lama ditolak (deteksi reuse)" "$REUSE" '.error.code == "UNAUTHORIZED"'

BAD=$(curl -sS -X POST "$BASE/api/auth/token" \
  -H 'Content-Type: application/json' \
  -d '{"email":"budi.guru@smpn5.sch.id","password":"salah"}')
check "password salah ditolak" "$BAD" '.error.code == "UNAUTHORIZED"'

AUTH_GURU=(-H "Authorization: Bearer $GURU")

step "Data acuan"
SUBJ=$(curl -sS "${AUTH_GURU[@]}" "$BASE/api/subjects?perPage=1")
check "GET /api/subjects" "$SUBJ" '.success'
SUBJECT_ID=$(echo "$SUBJ" | jq -r '.data[0].id')

CLS=$(curl -sS "${AUTH_GURU[@]}" "$BASE/api/classrooms?perPage=1")
check "GET /api/classrooms" "$CLS" '.success'
CLASS_ID=$(echo "$CLS" | jq -r '.data[0].id')

QS=$(curl -sS "${AUTH_GURU[@]}" "$BASE/api/questions?perPage=5")
check "GET /api/questions" "$QS" '(.data | length) > 0'
QIDS=$(echo "$QS" | jq -c '[.data[].id | {questionId: .}]')

STU=$(curl -sS "${AUTH_GURU[@]}" "$BASE/api/users?role=STUDENT&classroomId=$CLASS_ID&perPage=1")
check "GET /api/users (filter kelas)" "$STU" '(.data | length) > 0'
STUDENT_EMAIL=$(echo "$STU" | jq -r '.data[0].email')

step "Buat dan publikasikan quiz"
START_AT=$(node -e 'console.log(new Date(Date.now()+60000).toISOString())')
END_AT=$(node -e 'console.log(new Date(Date.now()+3*3600000).toISOString())')

QUIZ=$(curl -sS "${AUTH_GURU[@]}" -X POST "$BASE/api/quizzes" \
  -H 'Content-Type: application/json' \
  -d "{\"title\":\"Smoke Test $(date +%H%M%S)\",\"subjectId\":\"$SUBJECT_ID\",
       \"scheduledStartAt\":\"$START_AT\",\"scheduledEndAt\":\"$END_AT\",
       \"durationMinutes\":30,\"maxViolations\":3,\"shuffleQuestions\":true,
       \"classroomIds\":[\"$CLASS_ID\"],\"questions\":$QIDS}")
check "POST /api/quizzes" "$QUIZ" '.data.status == "DRAFT"'
QUIZ_ID=$(echo "$QUIZ" | jq -r '.data.id')

BADTIME=$(curl -sS "${AUTH_GURU[@]}" -X POST "$BASE/api/quizzes" \
  -H 'Content-Type: application/json' \
  -d "{\"title\":\"Durasi kepanjangan\",\"scheduledStartAt\":\"$START_AT\",
       \"scheduledEndAt\":\"$END_AT\",\"durationMinutes\":600,
       \"classroomIds\":[\"$CLASS_ID\"],\"questions\":[]}")
check "durasi melebihi jadwal ditolak" "$BADTIME" '.error.code == "UNPROCESSABLE"'

PUB=$(curl -sS "${AUTH_GURU[@]}" -X POST "$BASE/api/quizzes/$QUIZ_ID/publish")
check "POST publish" "$PUB" '.data.status == "SCHEDULED"'
JOIN_CODE=$(curl -sS "${AUTH_GURU[@]}" "$BASE/api/quizzes/$QUIZ_ID" | jq -r '.data.joinCode')

CLASH=$(curl -sS "${AUTH_GURU[@]}" -X POST "$BASE/api/quizzes" \
  -H 'Content-Type: application/json' \
  -d "{\"title\":\"Bentrok\",\"scheduledStartAt\":\"$START_AT\",\"scheduledEndAt\":\"$END_AT\",
       \"durationMinutes\":30,\"classroomIds\":[\"$CLASS_ID\"],\"questions\":[]}")
check "validasi bentrok jadwal kelas sama" "$CLASH" '.error.code == "CONFLICT"'

step "Siswa bergabung"
STOKEN=$(curl -sS -X POST "$BASE/api/auth/token" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$STUDENT_EMAIL\",\"password\":\"Siswa#12345\"}")
check "login siswa" "$STOKEN" '.data.tokens.accessToken != null'
SISWA=$(echo "$STOKEN" | jq -r '.data.tokens.accessToken')
AUTH_SISWA=(-H "Authorization: Bearer $SISWA")

JOIN=$(curl -sS "${AUTH_SISWA[@]}" -X POST "$BASE/api/student/quizzes/join" \
  -H 'Content-Type: application/json' -d "{\"joinCode\":\"$JOIN_CODE\"}")
check "siswa join waiting room" "$JOIN" '.data.status == "JOINED"'
PID=$(echo "$JOIN" | jq -r '.data.participantId')

WR=$(curl -sS "${AUTH_GURU[@]}" "$BASE/api/quizzes/$QUIZ_ID/waiting-room")
check "waiting room menampilkan peserta" "$WR" '.data.summary.joined >= 1 and .data.summary.canStart'

step "Mulai quiz dan kerjakan"
STARTED=$(curl -sS "${AUTH_GURU[@]}" -X POST "$BASE/api/quizzes/$QUIZ_ID/start")
check "POST start" "$STARTED" '.data.status == "ONGOING"'

FETCH=$(curl -sS "${AUTH_SISWA[@]}" "$BASE/api/student/participants/$PID/questions")
check "siswa menerima soal" "$FETCH" '(.data.questions | length) > 0'
check "kunci jawaban tidak ikut terkirim" "$FETCH" '[.data.questions[].options[] | has("isCorrect")] | any | not'

ANS=$(echo "$FETCH" | jq -c '{answers: [.data.questions[] | {questionId: .questionId, selectedOptionId: .options[0].id}]}')
SAVE=$(curl -sS "${AUTH_SISWA[@]}" -X POST "$BASE/api/student/participants/$PID/answers" \
  -H 'Content-Type: application/json' -d "$ANS")
check "autosave jawaban" "$SAVE" '.data.saved > 0'

HB=$(curl -sS "${AUTH_SISWA[@]}" -X POST "$BASE/api/student/participants/$PID/heartbeat" \
  -H 'Content-Type: application/json' -d '{"currentQuestionIndex":0}')
check "heartbeat sinkron sisa waktu" "$HB" '.data.active and .data.remainingSeconds > 0'

step "Pelanggaran dan monitoring"
V1=$(curl -sS "${AUTH_SISWA[@]}" -X POST "$BASE/api/student/participants/$PID/violations" \
  -H 'Content-Type: application/json' -d '{"type":"TAB_SWITCH","durationMs":3000}')
check "rekam pelanggaran tunggal" "$V1" '.data.totalViolations == 1'

V2=$(curl -sS "${AUTH_SISWA[@]}" -X POST "$BASE/api/student/participants/$PID/violations" \
  -H 'Content-Type: application/json' \
  -d '{"violations":[{"type":"PASTE_ATTEMPT"},{"type":"MULTIPLE_FACES"}]}')
check "rekam pelanggaran batch" "$V2" '.data.totalViolations == 3'
check "diskualifikasi otomatis di batas maks" "$V2" '.data.disqualified'

MON=$(curl -sS "${AUTH_GURU[@]}" "$BASE/api/quizzes/$QUIZ_ID/monitor")
check "monitor menampilkan total alert" "$MON" '.data.summary.totalAlerts == 3'
check "monitor merinci kategori pelanggaran" "$MON" \
  '[.data.participants[] | select(.participantId == "'"$PID"'")][0].violationCategories | length >= 2'

DETAIL=$(curl -sS "${AUTH_GURU[@]}" "$BASE/api/quizzes/$QUIZ_ID/participants/$PID")
check "detail peserta memuat linimasa" "$DETAIL" '(.data.violations.timeline | length) == 3'

BLOCKED=$(curl -sS "${AUTH_SISWA[@]}" -X POST "$BASE/api/student/participants/$PID/answers" \
  -H 'Content-Type: application/json' -d "$ANS")
check "peserta terdiskualifikasi tidak bisa menjawab" "$BLOCKED" '.success == false'

step "Akhiri dan ambil hasil"
ENDED=$(curl -sS "${AUTH_GURU[@]}" -X POST "$BASE/api/quizzes/$QUIZ_ID/end")
check "POST end" "$ENDED" '.data.status == "COMPLETED"'

RES=$(curl -sS "${AUTH_GURU[@]}" "$BASE/api/quizzes/$QUIZ_ID/results")
check "leaderboard terbentuk" "$RES" '(.data.leaderboard | length) > 0'
check "statistik terhitung" "$RES" '.data.statistics.totalAlerts == 3'

CODE=$(curl -sS -o /dev/null -w '%{http_code}' "${AUTH_GURU[@]}" \
  "$BASE/api/quizzes/$QUIZ_ID/export?format=xlsx")
[ "$CODE" = "200" ] && ok "export xlsx" || bad "export xlsx (HTTP $CODE)"

step "Kontrol akses"
FORBID=$(curl -sS "${AUTH_SISWA[@]}" "$BASE/api/quizzes/$QUIZ_ID/monitor")
check "siswa tidak bisa membuka monitoring" "$FORBID" '.error.code == "FORBIDDEN"'

ANON=$(curl -sS "$BASE/api/users")
check "request anonim ditolak" "$ANON" '.error.code == "UNAUTHORIZED"'

printf '\n\033[1mHasil: %d lulus, %d gagal\033[0m\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
