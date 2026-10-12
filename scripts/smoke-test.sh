#!/usr/bin/env bash
# Smoke test e2e alur ujian pada skema baru (id integer, snapshot, status lowercase).
# Prasyarat: server dev berjalan di http://localhost:3000 dan DB sudah di-seed.
# Jalankan: ./scripts/smoke-test.sh
set -uo pipefail

BASE="${BASE:-http://localhost:3000}"
JAR_G="$(mktemp)"; JAR_S1="$(mktemp)"; JAR_S2="$(mktemp)"; JAR_S3="$(mktemp)"; JAR_M="$(mktemp)"
trap 'rm -f "$JAR_G" "$JAR_S1" "$JAR_S2" "$JAR_S3" "$JAR_M"' EXIT

PASS=0; FAIL=0
check() { # check <nama> <actual> <expected>
  if [ "$2" == "$3" ]; then PASS=$((PASS+1)); echo "  OK   $1";
  else FAIL=$((FAIL+1)); echo "  GAGAL $1 (actual=$2 expected=$3)"; fi
}
check_contains() { # check_contains <nama> <haystack> <needle>
  if [[ "$2" == *"$3"* ]]; then PASS=$((PASS+1)); echo "  OK   $1";
  else FAIL=$((FAIL+1)); echo "  GAGAL $1 (tidak memuat '$3' dalam: ${2:0:200})"; fi
}

csrf_of() { grep -E "exam_csrf\s" "$1" | awk '{print $7}' | tail -1; }

api() { # api <jar> <method> <path> [json-body] [extra-curl-args...]
  local jar="$1" method="$2" path="$3" body="${4:-}"
  shift 4 2>/dev/null || shift $#
  local args=(-s -b "$jar" -c "$jar" -X "$method" "$BASE$path")
  local token; token="$(csrf_of "$jar")"
  [ -n "$token" ] && args+=(-H "x-csrf-token: $token")
  [ -n "$body" ] && args+=(-H 'content-type: application/json' -d "$body")
  args+=("$@")
  curl "${args[@]}"
}

login() { # login <jar> <identifier> <password>
  curl -s -c "$1" -X POST "$BASE/api/auth/login" -H 'content-type: application/json' \
    -d "{\"identifier\":\"$2\",\"password\":\"$3\"}"
}

echo "== auth =="
LOGIN_G="$(login "$JAR_G" admin 'Admin#12345')"
check "login admin" "$(jq -r '.data.user.role' <<<"$LOGIN_G")" "admin"

# Satu sesi aktif per siswa: bersihkan sesi siswa uji dari putaran sebelumnya.
for NIS in 20251010 20251011 20251012 20251013; do
  UID_SISWA="$(api "$JAR_G" GET "/api/users?role=siswa&search=$NIS" | jq -r '.data[0].id')"
  api "$JAR_G" POST "/api/users/$UID_SISWA/reset-session" '{}' >/dev/null
done

LOGIN_S1="$(login "$JAR_S1" 20251010 'Siswa#12345')"
check "login siswa1" "$(jq -r '.data.user.role' <<<"$LOGIN_S1")" "siswa"
login "$JAR_S2" 20251011 'Siswa#12345' >/dev/null
login "$JAR_S3" 20251012 'Siswa#12345' >/dev/null

ME="$(api "$JAR_G" GET /api/auth/me)"
check "me role admin" "$(jq -r '.data.role' <<<"$ME")" "admin"

# CSRF wajib: mutasi tanpa header harus 403 (pakai endpoint tanpa side effect)
NOCSRF="$(curl -s -b "$JAR_G" -X POST "$BASE/api/academic-years" -H 'content-type: application/json' -d '{"name":"2099/2100"}')"
check "mutasi tanpa csrf ditolak" "$(jq -r '.error.code' <<<"$NOCSRF")" "FORBIDDEN"

echo "== jalur mobile: token + refresh + reuse detection =="
# siswa1 masih aktif lewat cookie web -> login kedua (perangkat lain) ditolak.
DUP="$(curl -s -X POST "$BASE/api/auth/token" -H 'content-type: application/json' \
  -d '{"identifier":"20251010","password":"Siswa#12345","deviceId":"smoke-device"}')"
check "login kedua siswa ditolak (sesi aktif)" "$(jq -r '.error.code' <<<"$DUP")" "SESSION_ACTIVE"
TOKEN_RESP="$(curl -s -X POST "$BASE/api/auth/token" -H 'content-type: application/json' \
  -d '{"identifier":"20251013","password":"Siswa#12345","deviceId":"smoke-device"}')"
ACCESS="$(jq -r '.data.tokens.accessToken' <<<"$TOKEN_RESP")"
REFRESH1="$(jq -r '.data.tokens.refreshToken' <<<"$TOKEN_RESP")"
check "token issued" "$([ -n "$ACCESS" ] && [ "$ACCESS" != null ] && echo yes)" "yes"
ME_BEARER="$(curl -s -H "Authorization: Bearer $ACCESS" "$BASE/api/auth/me")"
check "bearer me role siswa" "$(jq -r '.data.role' <<<"$ME_BEARER")" "siswa"
REFRESH_RESP="$(curl -s -X POST "$BASE/api/auth/refresh" -H 'content-type: application/json' -d "{\"refreshToken\":\"$REFRESH1\"}")"
REFRESH2="$(jq -r '.data.tokens.refreshToken' <<<"$REFRESH_RESP")"
check "refresh rotasi" "$([ -n "$REFRESH2" ] && [ "$REFRESH2" != null ] && echo yes)" "yes"
REUSE="$(curl -s -X POST "$BASE/api/auth/refresh" -H 'content-type: application/json' -d "{\"refreshToken\":\"$REFRESH1\"}")"
check "reuse token lama ditolak" "$(jq -r '.error.code' <<<"$REUSE")" "UNAUTHORIZED"
REUSE_AFTER="$(curl -s -X POST "$BASE/api/auth/refresh" -H 'content-type: application/json' -d "{\"refreshToken\":\"$REFRESH2\"}")"
check "family ikut dicabut" "$(jq -r '.error.code' <<<"$REUSE_AFTER")" "UNAUTHORIZED"

echo "== guru: buat quiz + publish =="
NOW_MS=$(date +%s000)
START_MS=$((NOW_MS - 60000))
END_MS=$((NOW_MS + 7200000))
CREATE="$(api "$JAR_G" POST /api/quizzes "{\"title\":\"Smoke Quiz $(date +%s)\",\"scheduledStartAt\":$(($START_MS)),\"scheduledEndAt\":$(($END_MS)),\"maxViolations\":3,\"passingScore\":60,\"targets\":[{\"classId\":2}],\"questions\":[{\"sourceQuestionId\":1},{\"sourceQuestionId\":2},{\"sourceQuestionId\":6}]}")"
QUIZ_ID="$(jq -r '.data.id' <<<"$CREATE")"
check "quiz dibuat" "$([ "$QUIZ_ID" != null ] && [ -n "$QUIZ_ID" ] && echo yes)" "yes"

PUBLISH="$(api "$JAR_G" POST "/api/quizzes/$QUIZ_ID/publish")"
check "publish 10 peserta" "$(jq -r '.data.participantCount' <<<"$PUBLISH")" "10"

echo "== siswa1: join -> start -> jawab =="
LIST1="$(api "$JAR_S1" GET /api/student/quizzes)"
PID1="$(jq -r --argjson q "$QUIZ_ID" '.data[] | select(.quiz.id == $q) | .participantId' <<<"$LIST1" | head -1)"
check "peserta siswa1 ada" "$([ -n "$PID1" ] && [ "$PID1" != null ] && echo yes)" "yes"
JOIN1="$(api "$JAR_S1" POST "/api/student/participants/$PID1/join" '{}')"
check "join -> joined" "$(jq -r '.data.status' <<<"$JOIN1")" "joined"

START_G="$(api "$JAR_G" POST "/api/quizzes/$QUIZ_ID/start")"
check "guru start" "$(jq -r '.data.message' <<<"$START_G")" "Ujian dimulai"

START1="$(api "$JAR_S1" POST "/api/student/participants/$PID1/start" '{}')"
check "siswa1 start in_progress" "$(jq -r '.data.participant.status' <<<"$START1")" "in_progress"

Q1="$(api "$JAR_S1" GET "/api/student/participants/$PID1/questions")"
ITEMS="$(jq -c '.data.items' <<<"$Q1")"
check "3 soal snapshot" "$(jq 'length' <<<"$ITEMS")" "3"
QQ1="$(jq -r '.[0].quizQuestionId' <<<"$ITEMS")"
OPT1="$(jq -r '.[0].options[0].id' <<<"$ITEMS")"
QQ2="$(jq -r '.[1].quizQuestionId' <<<"$ITEMS")"
QQ3="$(jq -r '.[2].quizQuestionId' <<<"$ITEMS")"
check "payload tanpa isCorrect" "$(jq '[.[].options[] | has("isCorrect")] | any' <<<"$ITEMS")" "false"

SAVE1="$(api "$JAR_S1" POST "/api/student/participants/$PID1/answers" "{\"answers\":[{\"quizQuestionId\":$QQ1,\"selectedOptionId\":$OPT1},{\"quizQuestionId\":$QQ3,\"answerText\":\"Jawaban esai smoke test\"}]}")"
check "autosave 2 jawaban" "$(jq -r '.data.saved' <<<"$SAVE1")" "2"

HB="$(api "$JAR_S1" POST "/api/student/participants/$PID1/heartbeat" '{}')"
check "heartbeat in_progress" "$(jq -r '.data.status' <<<"$HB")" "in_progress"

echo "== violations: idempotensi + auto-terminate =="
V1="$(api "$JAR_S1" POST "/api/student/participants/$PID1/violations" '{"violations":[{"typeCode":"TAB_SWITCH","clientEventId":"smoke-a1"}]}')"
check "violation tercatat" "$(jq -r '.data.recorded' <<<"$V1")" "1"
V1DUP="$(api "$JAR_S1" POST "/api/student/participants/$PID1/violations" '{"violations":[{"typeCode":"TAB_SWITCH","clientEventId":"smoke-a1"}]}')"
check "duplikat clientEventId diabaikan" "$(jq -r '.data.recorded' <<<"$V1DUP")" "0"
V2="$(api "$JAR_S1" POST "/api/student/participants/$PID1/violations" '{"violations":[{"typeCode":"WINDOW_BLUR","clientEventId":"smoke-a2"}]}')"
V3="$(api "$JAR_S1" POST "/api/student/participants/$PID1/violations" '{"violations":[{"typeCode":"FULLSCREEN_EXIT","clientEventId":"smoke-a3"}]}')"
check "terminate pada batas" "$(jq -r '.data.terminated' <<<"$V3")" "true"
SAVE_AFTER="$(api "$JAR_S1" POST "/api/student/participants/$PID1/answers" "{\"answers\":[{\"quizQuestionId\":$QQ2,\"selectedOptionId\":$OPT1}]}")"
check "jawab setelah terminate ditolak" "$(jq -r '.error.code' <<<"$SAVE_AFTER")" "CONFLICT"

echo "== siswa2: submit normal =="
LIST2="$(api "$JAR_S2" GET /api/student/quizzes)"
PID2="$(jq -r --argjson q "$QUIZ_ID" '.data[] | select(.quiz.id == $q) | .participantId' <<<"$LIST2" | head -1)"
api "$JAR_S2" POST "/api/student/participants/$PID2/join" '{}' >/dev/null
api "$JAR_S2" POST "/api/student/participants/$PID2/start" '{}' >/dev/null
Q2="$(api "$JAR_S2" GET "/api/student/participants/$PID2/questions")"
SQQ1="$(jq -r '.data.items[0].quizQuestionId' <<<"$Q2")"
SQQ3="$(jq -r '.data.items[2].quizQuestionId' <<<"$Q2")"
SOPT_CORRECT="$(jq -r '.data.items[0].options[0].id' <<<"$Q2")"
api "$JAR_S2" POST "/api/student/participants/$PID2/answers" "{\"answers\":[{\"quizQuestionId\":$SQQ1,\"selectedOptionId\":$SOPT_CORRECT},{\"quizQuestionId\":$SQQ3,\"answerText\":\"Esai siswa dua untuk grading\"}]}" >/dev/null
SUBMIT2="$(api "$JAR_S2" POST "/api/student/participants/$PID2/submit" '{}')"
check "submit siswa2" "$(jq -r '.data.status' <<<"$SUBMIT2")" "submitted"

echo "== guru: end, hasil, grading, export =="
END="$(api "$JAR_G" POST "/api/quizzes/$QUIZ_ID/end")"
check "end quiz" "$(jq -r '.data.message' <<<"$END")" "Ujian diakhiri"
RESULTS="$(api "$JAR_G" GET "/api/quizzes/$QUIZ_ID/results")"
check "siswa3 absent" "$(jq -r '.data.participants | map(select(.status == "absent")) | length >= 1' <<<"$RESULTS")" "true"
check "siswa1 terminated" "$(jq -r '.data.participants | map(select(.status == "terminated")) | length' <<<"$RESULTS")" "1"

GRADING="$(api "$JAR_G" GET "/api/quizzes/$QUIZ_ID/grading")"
GPID="$(jq -r --argjson p "$PID2" '.data[] | select(.participantId == $p) | .participantId' <<<"$GRADING")"
check "antrean grading siswa2" "$GPID" "$PID2"
SHEET="$(api "$JAR_G" GET "/api/quizzes/$QUIZ_ID/grading/$PID2")"
ANSWER_ID="$(jq -r '.data.items[] | select(.type == "essay") | .answerId' <<<"$SHEET")"
GRADE="$(api "$JAR_G" PATCH "/api/quizzes/$QUIZ_ID/grading/answers/$ANSWER_ID" '{"pointsAwarded":1.5}')"
check "grading esai disimpan" "$(jq -r '.data.message' <<<"$GRADE")" "Penilaian disimpan"
SHEET2="$(api "$JAR_G" GET "/api/quizzes/$QUIZ_ID/grading/$PID2")"
check "nilai esai tersimpan" "$(jq -r --arg a "$ANSWER_ID" '.data.items[] | select(.answerId == $a) | .pointsAwarded' <<<"$SHEET2")" "1.5"

EXPORT="$(api "$JAR_G" GET "/api/quizzes/$QUIZ_ID/export?format=csv" '' -o /dev/null -w '%{http_code}')"
check "export csv 200" "$EXPORT" "200"

echo "== monitoring & waiting room =="
WR="$(api "$JAR_G" GET "/api/quizzes/$QUIZ_ID/waiting-room")"
check "waiting-room total 10" "$(jq -r '.data.counts.total' <<<"$WR")" "10"
MON="$(api "$JAR_G" GET "/api/quizzes/$QUIZ_ID/monitor")"
check_contains "monitor memuat violationTotals" "$MON" "violationTotals"

echo
echo "HASIL: $PASS lolos, $FAIL gagal"
[ "$FAIL" -eq 0 ] || exit 1
