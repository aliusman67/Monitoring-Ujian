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
 * memuat huruf besar, huruf kecil, angka, dan karakter spesial (memenuhi
 * passwordSchema — penting karena flag mustChangePw memaksa user membuat
 * password baru yang juga harus lolos policy yang sama). Nilai plaintext-nya
 * hanya ada sesaat di memori pemanggil — yang disimpan tetap hash bcrypt,
 * sehingga tidak ada jalur untuk "membaca ulang" password siapa pun.
 */
const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const TEMP_PASSWORD_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const TEMP_PASSWORD_LOWER = 'abcdefghijkmnopqrstuvwxyz';
const TEMP_PASSWORD_DIGITS = '23456789';
/** Spesial yang tetap aman dibaca/diketik; hindari karakter shell ambigu. */
const TEMP_PASSWORD_SPECIAL = '@#$%&*!?';
/** Empat posisi cadangan yang menjamin setiap kelas karakter muncul sekali. */
const TEMP_PASSWORD_GUARANTEED = 4;

export function generateTemporaryPassword(length = 12): string {
  const size = Math.max(length, TEMP_PASSWORD_GUARANTEED + 4); // selalu ≥ 8 agar lolos passwordSchema
  const bytes = randomBytes(size);
  const chars: string[] = [];
  for (let i = 0; i < size - TEMP_PASSWORD_GUARANTEED; i += 1) {
    chars.push(TEMP_PASSWORD_ALPHABET[bytes[i]! % TEMP_PASSWORD_ALPHABET.length]!);
  }
  // Empat posisi terakhir menjamin huruf besar, huruf kecil, angka, dan
  // spesial; pengocokan menyebarnya ke seluruh password.
  chars.push(TEMP_PASSWORD_UPPER[bytes[size - 4]! % TEMP_PASSWORD_UPPER.length]!);
  chars.push(TEMP_PASSWORD_LOWER[bytes[size - 3]! % TEMP_PASSWORD_LOWER.length]!);
  chars.push(TEMP_PASSWORD_DIGITS[bytes[size - 2]! % TEMP_PASSWORD_DIGITS.length]!);
  chars.push(TEMP_PASSWORD_SPECIAL[bytes[size - 1]! % TEMP_PASSWORD_SPECIAL.length]!);
  const shuffle = randomBytes(size);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = shuffle[i]! % (i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join('');
}
