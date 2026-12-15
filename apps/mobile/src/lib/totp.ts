const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

function base32ToBytes(input: string): Uint8Array {
  const normalized = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (const char of normalized) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return new Uint8Array(output);
}

export function getSecondsRemainingInWindow(nowMs = Date.now()): number {
  const elapsed = Math.floor(nowMs / 1000) % TOTP_STEP_SECONDS;
  return TOTP_STEP_SECONDS - elapsed;
}

/**
 * Pure Web Crypto RFC 6238 TOTP generator.
 * Matches apps/api/src/auth/totp.util.ts identically every 30 seconds with zero network calls.
 */
export async function generateBrowserTotp(
  base32Secret: string,
  nowMs = Date.now(),
): Promise<string> {
  const keyBytes = base32ToBytes(base32Secret);
  const step = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);

  const counter = new ArrayBuffer(8);
  const view = new DataView(counter);
  view.setUint32(0, Math.floor(step / 0x100000000), false);
  view.setUint32(4, step >>> 0, false);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );

  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', cryptoKey, counter),
  );
  const offset = signature[signature.length - 1] & 0x0f;
  const binary =
    ((signature[offset] & 0x7f) << 24) |
    ((signature[offset + 1] & 0xff) << 16) |
    ((signature[offset + 2] & 0xff) << 8) |
    (signature[offset + 3] & 0xff);

  return (binary % 10 ** TOTP_DIGITS).toString().padStart(TOTP_DIGITS, '0');
}
