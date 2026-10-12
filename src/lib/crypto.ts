import bcrypt from 'bcryptjs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const BCRYPT_ROUNDS = 12;

/**
 * Hash dummy dengan biaya setara hash asli. Dipakai saat email tidak
 * terdaftar supaya waktu respons login tidak membocorkan akun mana yang
 * ada (user enumeration lewat side-channel waktu).
 */
const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString('hex'), BCRYPT_ROUNDS);

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export async function verifyPassword(plain: string, hash: string | undefined): Promise<boolean> {
  // Tanpa user, tetap jalankan bcrypt memakai hash dummy agar durasi request
  // seragam; hasil selalu false karena hash dummy tak cocok dengan apa pun.
  return bcrypt.compare(plain, hash ?? DUMMY_HASH);
}

/** Token opaque untuk session cookie, refresh token, dan reset password. */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * Token disimpan sebagai SHA-256, bukan bcrypt: nilainya sudah 256-bit acak
 * sehingga tidak rentan brute-force, dan lookup bisa lewat index unik.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Kode join quiz: 6 karakter, tanpa karakter ambigu (0/O/1/I). */
const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateJoinCode(length = 6): string {
  const bytes = randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += JOIN_CODE_ALPHABET[bytes[i]! % JOIN_CODE_ALPHABET.length];
  }
  return code;
}

/**
 * Password sementara buatan admin: 12 karakter tanpa karakter ambigu, dijamin
 * memuat huruf dan angka (memenuhi passwordSchema). Nilai plaintext-nya hanya
 * ada sesaat di memori pemanggil — yang disimpan tetap hash bcrypt, sehingga
 * tidak ada jalur untuk "membaca ulang" password siapa pun.
 */
const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const TEMP_PASSWORD_DIGITS = '23456789';

export function generateTemporaryPassword(length = 12): string {
  const bytes = randomBytes(length);
  const chars: string[] = [];
  for (let i = 0; i < length - 2; i += 1) {
    chars.push(TEMP_PASSWORD_ALPHABET[bytes[i]! % TEMP_PASSWORD_ALPHABET.length]!);
  }
  // Dua posisi terakhir menjamin adanya angka; pengocokan menyebarnya.
  chars.push(TEMP_PASSWORD_DIGITS[bytes[length - 2]! % TEMP_PASSWORD_DIGITS.length]!);
  chars.push(TEMP_PASSWORD_DIGITS[bytes[length - 1]! % TEMP_PASSWORD_DIGITS.length]!);
  const shuffle = randomBytes(length);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = shuffle[i]! % (i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join('');
}
