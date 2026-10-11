import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import { env } from './env';

const ISSUER = 'exam-monitoring-api';
const AUDIENCE = 'exam-monitoring-client';

/**
 * `sub` selalu string berisi id integer user (standar JWT mengharuskan string).
 * `role` membawa nama role dari tabel roles ("admin" | "guru" | "siswa").
 */
export interface AccessTokenClaims extends JWTPayload {
  sub: string;
  role: string;
  username: string;
  name: string;
  /** Penanda jalur auth, agar bisa dibedakan dari session cookie saat audit. */
  typ: 'access';
  /**
   * id baris AuthSession penerbit token. Dipakai untuk heartbeat sesi siswa
   * dan pencabutan seketika (reset/sesi ganda). Token lama tanpa `sid` tetap
   * diterima sampai kedaluwarsa.
   */
  sid?: number;
}

export interface RefreshTokenClaims extends JWTPayload {
  sub: string;
  /** id baris AuthSession di database, untuk rotasi & pencabutan. */
  jti: string;
  typ: 'refresh';
}

function secret(value: string) {
  return new TextEncoder().encode(value);
}

export async function signAccessToken(payload: {
  userId: number;
  role: string;
  username: string;
  name: string;
  sessionId?: number;
}): Promise<string> {
  return new SignJWT({
    role: payload.role,
    username: payload.username,
    name: payload.name,
    typ: 'access',
    ...(payload.sessionId ? { sid: payload.sessionId } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(payload.userId))
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.accessTtlMinutes}m`)
    .sign(secret(env.accessSecret));
}

export async function signRefreshToken(payload: { userId: number; tokenId: string }): Promise<string> {
  return new SignJWT({ typ: 'refresh' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(payload.userId))
    .setJti(payload.tokenId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.refreshTtlDays}d`)
    .sign(secret(env.refreshSecret));
}

export async function verifyAccessToken(token: string): Promise<AccessTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secret(env.accessSecret), {
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (payload.typ !== 'access') return null;
    return payload as AccessTokenClaims;
  } catch {
    return null;
  }
}

export async function verifyRefreshToken(token: string): Promise<RefreshTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secret(env.refreshSecret), {
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (payload.typ !== 'refresh' || !payload.jti) return null;
    return payload as RefreshTokenClaims;
  } catch {
    return null;
  }
}
