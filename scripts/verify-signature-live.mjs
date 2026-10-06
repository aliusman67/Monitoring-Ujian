// Verifikasi runtime signature terhadap API yang SEDANG BERJALAN (bukan unit test).
//   node scripts/verify-signature-live.mjs <BASE_URL> <SECRET>
// Prasyarat server: SIGNATURE_ENFORCE=jwt + API_SIGNATURE_SECRET sama.
import { createHmac, createHash, randomBytes } from 'node:crypto';

const BASE = process.argv[2] ?? 'http://localhost:3000';
const SECRET = process.argv[3];
if (!SECRET) { console.error('pakai: node verify-signature-live.mjs <base> <secret>'); process.exit(2); }

function canonical(method, url, ts, nonce, keyId, body) {
  const u = new URL(url);
  const q = [...u.searchParams.entries()]
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .sort().join('&');
  const bodyHash = createHash('sha256').update(body ?? '', 'utf8').digest('hex');
  return ['v1', method.toUpperCase(), u.pathname, q, ts, nonce, keyId, bodyHash].join('\n');
}
function headers(secret, method, url, body, keyId = 'live-test') {
  const ts = String(Date.now());
  const nonce = randomBytes(18).toString('base64url');
  return signWith(secret, method, url, body, ts, nonce, keyId);
}
function signWith(secret, method, url, body, ts, nonce, keyId = 'live-test') {
  const sig = createHmac('sha256', secret).update(canonical(method, url, ts, nonce, keyId, body)).digest('base64url');
  return { 'x-signature': sig, 'x-signature-timestamp': ts, 'x-signature-nonce': nonce, 'x-signature-key-id': keyId };
}

let pass = 0, fail = 0;
const check = (name, ok, extra) => { ok ? (pass++, console.log(`  OK    ${name}`)) : (fail++, console.log(`  GAGAL ${name}`, extra ?? '')); };

const LOGIN = { email: 'siswa20251000@smpn5.sch.id', password: 'Siswa#12345', deviceId: 'live-test' };
const tokenRes = await fetch(`${BASE}/api/auth/token`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(LOGIN),
});
const tokenJson = await tokenRes.json();
if (!tokenJson.success) { console.error('login siswa gagal:', JSON.stringify(tokenJson).slice(0, 200)); process.exit(2); }
const token = tokenJson.data.tokens.accessToken;
const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

// Endpoint tanpa efek samping: joinCode fiktif -> server harus menjawab "kode tidak ditemukan"
const JOIN_URL = `${BASE}/api/student/quizzes/join`;
const JOIN_BODY = JSON.stringify({ joinCode: 'QQQQQQ' });

// 1. Bearer TANPA signature -> 401 SIGNATURE_INVALID (mode jwt mewajibkan Bearer)
let r = await fetch(JOIN_URL, { method: 'POST', headers: auth, body: JOIN_BODY });
let j = await r.json();
check('bearer tanpa signature ditolak', r.status === 401 && j.error?.code === 'SIGNATURE_INVALID', `${r.status} ${JSON.stringify(j).slice(0, 120)}`);

// 2. Signature SAH -> lolos gerbang signature, sampai bisnis logic (404 kode tidak ditemukan)
r = await fetch(JOIN_URL, { method: 'POST', headers: { ...auth, ...headers(SECRET, 'POST', JOIN_URL, JOIN_BODY) }, body: JOIN_BODY });
j = await r.json();
check('signature sah lolos ke logika bisnis', j.error?.code !== 'SIGNATURE_INVALID' && (j.error?.code === 'NOT_FOUND' || r.status === 200), `${r.status} ${JSON.stringify(j).slice(0, 120)}`);

// 3. TAMPER: header ditandatangani untuk body A, dikirim body B
const good = headers(SECRET, 'POST', JOIN_URL, JOIN_BODY);
r = await fetch(JOIN_URL, { method: 'POST', headers: { ...auth, ...good }, body: JSON.stringify({ joinCode: 'AAAAAA' }) });
j = await r.json();
check('body yang diubah setelah signing ditolak', r.status === 401 && j.error?.code === 'SIGNATURE_INVALID', `${r.status} ${JSON.stringify(j).slice(0, 120)}`);

// 4. SECRET SALAH -> ditolak
r = await fetch(JOIN_URL, { method: 'POST', headers: { ...auth, ...headers('wrong-secret', 'POST', JOIN_URL, JOIN_BODY) }, body: JOIN_BODY });
j = await r.json();
check('signature dengan secret salah ditolak', r.status === 401 && j.error?.code === 'SIGNATURE_INVALID', `${r.status}`);

// 5. REPLAY: nonce yang sama dua kali -> yang kedua ditolak
const ts = String(Date.now()), nonce = randomBytes(18).toString('base64url');
const once = signWith(SECRET, 'POST', JOIN_URL, JOIN_BODY, ts, nonce);
r = await fetch(JOIN_URL, { method: 'POST', headers: { ...auth, ...once }, body: JOIN_BODY });
const first = await r.json();
r = await fetch(JOIN_URL, { method: 'POST', headers: { ...auth, ...once }, body: JOIN_BODY });
const second = await r.json();
check('replay nonce sama ditolak', first.error?.code !== 'SIGNATURE_INVALID' && r.status === 401 && second.error?.code === 'SIGNATURE_INVALID', `${r.status} ${JSON.stringify(second).slice(0, 120)}`);

console.log(`\nHasil live: ${pass} lulus, ${fail} gagal`);
process.exit(fail === 0 ? 0 : 1);
