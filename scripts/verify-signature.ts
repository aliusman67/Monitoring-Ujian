/**
 * Verifikasi logika tanda tangan HMAC tanpa database: menjalankan
 * assertSignedRequest() terhadap Request nyata untuk kasus sah, tamper,
 * replay, dan kedaluwarsa. Jalankan: npx tsx scripts/verify-signature.ts
 */

process.env.SIGNATURE_ENFORCE = 'all';
process.env.API_SIGNATURE_SECRET = 'test-secret-verification-only';
process.env.JWT_ACCESS_SECRET = 'x'.repeat(48);
process.env.JWT_REFRESH_SECRET = 'y'.repeat(48);
process.env.SIGNATURE_MAX_SKEW_SECONDS = '300';

import { randomBytes } from 'node:crypto';

async function main() {
  const { assertSignedRequest, signRequestParts } = await import('../src/lib/signature');

  const secret = process.env.API_SIGNATURE_SECRET!;
  const authJwt = {
    strategy: 'jwt' as const,
    user: { id: 1, username: 'u-1', name: 'T', role: 'siswa' as const, avatarUrl: null },
  };
  const authSession = {
    strategy: 'session' as const,
    user: { id: 2, username: 'u-2', name: 'T', role: 'siswa' as const, avatarUrl: null },
  };

  let pass = 0;
  let fail = 0;
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) {
      pass += 1;
      console.log(`  OK   ${name}`);
    } else {
      fail += 1;
      console.log(`  GAGAL ${name}`, detail ?? '');
    }
  };

  const url = new URL('http://localhost:3000/api/student/participants/9c0e2f5a-1111-4bfd-8a1f-2c3d4e5f6a7b/answers?verbose=1&page=2');
  const body = JSON.stringify({ answers: [{ questionId: 'q1', selectedOptionId: 'o1' }] });

  const signedRequest = (b: string, opts?: { timestamp?: string; nonce?: string }) => {
    const headers = signRequestParts({
      secret,
      method: 'POST',
      url,
      bodyBytes: new TextEncoder().encode(b),
      ...opts,
    });
    return new Request(url.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: b,
    });
  };

  // 1. Request sah -> diterima
  try {
    await assertSignedRequest(signedRequest(body), authJwt);
    check('request sah lolos verifikasi', true);
  } catch (error) {
    check('request sah lolos verifikasi', false, error);
  }

  // 2. Body diubah setelah ditandatangani (TAMPER) -> ditolak
  try {
    const req = signedRequest(body);
    const tampered = new Request(url.toString(), {
      method: 'POST',
      headers: req.headers,
      body: JSON.stringify({ answers: [{ questionId: 'q1', selectedOptionId: 'o999' }] }),
    });
    await assertSignedRequest(tampered, authJwt);
    check('body yang diubah setelah signing ditolak', false, 'seharusnya throw');
  } catch (error) {
    const code = (error as { code?: string }).code;
    check('body yang diubah setelah signing ditolak', code === 'SIGNATURE_INVALID', error);
  }

  // 3. Replay: nonce yang sama dua kali -> percobaan kedua ditolak
  const nonce = randomBytes(18).toString('base64url');
  try {
    await assertSignedRequest(signedRequest(body, { nonce }), authJwt);
    check('nonce baru diterima', true);
  } catch (error) {
    check('nonce baru diterima', false, error);
  }
  try {
    await assertSignedRequest(signedRequest(body, { nonce }), authJwt);
    check('replay nonce yang sama ditolak', false, 'seharusnya throw');
  } catch (error) {
    const code = (error as { code?: string }).code;
    check('replay nonce yang sama ditolak', code === 'SIGNATURE_INVALID', error);
  }

  // 4. Timestamp lama di luar window -> ditolak
  try {
    const old = String(Date.now() - 10 * 60 * 1000);
    await assertSignedRequest(signedRequest(body, { timestamp: old }), authJwt);
    check('timestamp kedaluwarsa ditolak', false, 'seharusnya throw');
  } catch (error) {
    const code = (error as { code?: string }).code;
    check('timestamp kedaluwarsa ditolak', code === 'SIGNATURE_INVALID', error);
  }

  // 5. Tanpa header signature pada mode all -> ditolak
  try {
    await assertSignedRequest(
      new Request(url.toString(), { method: 'POST', body }),
      authJwt,
    );
    check('request tanpa tanda tangan (mode all) ditolak', false, 'seharusnya throw');
  } catch (error) {
    const code = (error as { code?: string }).code;
    check('request tanpa tanda tangan (mode all) ditolak', code === 'SIGNATURE_INVALID', error);
  }

  // 6. Secret salah -> ditolak
  try {
    const headers = signRequestParts({
      secret: 'wrong-secret',
      method: 'POST',
      url,
      bodyBytes: new TextEncoder().encode(body),
    });
    await assertSignedRequest(
      new Request(url.toString(), { method: 'POST', headers, body }),
      authJwt,
    );
    check('signature dengan secret salah ditolak', false, 'seharusnya throw');
  } catch (error) {
    const code = (error as { code?: string }).code;
    check('signature dengan secret salah ditolak', code === 'SIGNATURE_INVALID', error);
  }

  // 7. Mode jwt membebaskan jalur session
  process.env.SIGNATURE_ENFORCE = 'jwt';
  try {
    await assertSignedRequest(
      new Request(url.toString(), { method: 'POST', body }),
      authSession,
    );
    check('mode jwt: jalur cookie tanpa signature dibebaskan', true);
  } catch (error) {
    check('mode jwt: jalur cookie tanpa signature dibebaskan', false, error);
  }
  try {
    await assertSignedRequest(
      new Request(url.toString(), { method: 'POST', body }),
      authJwt,
    );
    check('mode jwt: Bearer tanpa signature ditolak', false, 'seharusnya throw');
  } catch (error) {
    const code = (error as { code?: string }).code;
    check('mode jwt: Bearer tanpa signature ditolak', code === 'SIGNATURE_INVALID', error);
  }

  console.log(`\nHasil: ${pass} lulus, ${fail} gagal`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
