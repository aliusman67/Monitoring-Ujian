import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import type { Role } from '@prisma/client';
import { env } from './env';

const ISSUER = 'exam-monitoring-api';
const AUDIENCE = 'exam-monitoring-client';

export interface AccessTokenClaims extends JWTPayload {
  sub: string;
  role: Role;
  email: string;
  name: string;
  /** Penanda jalur auth, agar bisa dibedakan dari session cookie saat audit. */
  typ: 'access';
}

export interface RefreshTokenClaims extends JWTPayload {
  sub: string;
  /** id baris RefreshToken di database, untuk rotasi & pencabutan. */
  jti: string;
  typ: 'refresh';
}

function secret(value: string) {
  return new TextEncoder().encode(value);
}

export async function signAccessToken(payload: {
  userId: string;
  role: Role;
  email: string;
  name: string;
}): Promise<string> {
  return new SignJWT({
    role: payload.role,
    email: payload.email,
    name: payload.name,
    typ: 'access',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.accessTtlMinutes}m`)
    .sign(secret(env.accessSecret));
}

export async function signRefreshToken(payload: { userId: string; tokenId: string }): Promise<string> {
  return new SignJWT({ typ: 'refresh' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.userId)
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
