import { describe, expect, it } from 'vitest';
import {
  buildOtpAuthUri,
  generateTotpCode,
  generateTotpSecret,
  parseMobileQrPayload,
  verifyTotpCode,
} from './totp.util';

describe('Mobile Authenticator TOTP & QR Utilities (RFC 6238)', () => {
  it('generates valid 6-digit refreshing codes and prevents replay of the same step', () => {
    const secret = generateTotpSecret();
    const fixedTimeMs = 1_765_764_000_000;

    const code = generateTotpCode(secret, fixedTimeMs);
    expect(code).toMatch(/^\d{6}$/);

    const matchedStep = verifyTotpCode(secret, code, { nowMs: fixedTimeMs });
    expect(matchedStep).not.toBeNull();

    // Replaying the exact same 30-second code must fail
    const replayed = verifyTotpCode(secret, code, {
      nowMs: fixedTimeMs,
      lastUsedStep: matchedStep,
    });
    expect(replayed).toBeNull();

    // Next 30-second step succeeds
    const nextTimeMs = fixedTimeMs + 30_000;
    const nextCode = generateTotpCode(secret, nextTimeMs);
    const nextStep = verifyTotpCode(secret, nextCode, {
      nowMs: nextTimeMs,
      lastUsedStep: matchedStep,
    });
    expect(nextStep).toBe((matchedStep as number) + 1);
  });

  it('builds a standard otpauth:// pairing URI', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const uri = buildOtpAuthUri(secret, 'staff@company.ph');
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain('period=30');
    expect(uri).toContain('digits=6');
  });

  it('parses both compact and JSON mobile QR payloads', () => {
    expect(parseMobileQrPayload('EMP-001:482910')).toEqual({
      employeeCode: 'EMP-001',
      totpCode: '482910',
    });

    expect(
      parseMobileQrPayload(
        JSON.stringify({ employeeCode: 'EMP-002', totpCode: '910283' }),
      ),
    ).toEqual({
      employeeCode: 'EMP-002',
      email: undefined,
      totpCode: '910283',
    });

    expect(() => parseMobileQrPayload('INVALID')).toThrow(/Invalid QR/);
  });
});
