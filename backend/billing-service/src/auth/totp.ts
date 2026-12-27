import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** RFC 6238, as the authenticator applications do it: SHA-1, 6 digits, 30 s. */
const PERIOD_SECONDS = 30;
const DIGITS = 6;
/** The previous and the next code too: a phone is a few seconds late or early. */
const TOLERANCE = 1;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function createTotpSecret(): string {
  return toBase32(randomBytes(20));
}

export function toBase32(bytes: Uint8Array): string {
  const bits = Array.from(bytes, (byte) =>
    byte.toString(2).padStart(8, '0'),
  ).join('');

  return Array.from(
    bits.match(/.{1,5}/g) ?? [],
    (group: string) => ALPHABET[parseInt(group.padEnd(5, '0'), 2)],
  ).join('');
}

function fromBase32(text: string): Buffer {
  const bits = Array.from(text, (character) =>
    ALPHABET.indexOf(character).toString(2).padStart(5, '0'),
  ).join('');

  return Buffer.from(
    Array.from(bits.match(/.{8}/g) ?? [], (group: string) =>
      parseInt(group, 2),
    ),
  );
}

export function totpStep(time = Date.now()): number {
  return Math.floor(time / 1000 / PERIOD_SECONDS);
}

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', fromBase32(secret))
    .update(counter)
    .digest();
  const offset = digest[digest.length - 1] & 0xf;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;

  return String(value % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** The period of the code, or null when it is wrong. */
export function findTotpStep(
  secret: string,
  code: string,
  time = Date.now(),
): number | null {
  if (!/^\d{6}$/.test(code)) {
    return null;
  }

  const now = totpStep(time);

  for (let step = now - TOLERANCE; step <= now + TOLERANCE; step += 1) {
    if (
      timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code))
    ) {
      return step;
    }
  }

  return null;
}

/** What the QR code contains. */
export function totpUrl(secret: string, email: string): string {
  const issuer = 'RevenueOps';

  return `otpauth://totp/${issuer}:${encodeURIComponent(email)}?${new URLSearchParams(
    { secret, issuer },
  ).toString()}`;
}
