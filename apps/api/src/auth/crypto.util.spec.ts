import { describe, expect, it } from 'vitest';
import {
  hashSecret,
  isValidClockPin,
  signJwt,
  verifyJwt,
  verifySecret,
} from './crypto.util';

describe('Auth Crypto & PIN Security Utilities', () => {
  it('hashes and verifies passwords and 4-6 digit clock-in PINs', async () => {
    const pinHash = await hashSecret('482910');
    expect(pinHash).not.toBe('482910');
    expect(await verifySecret('482910', pinHash)).toBe(true);
    expect(await verifySecret('000000', pinHash)).toBe(false);

    const pwdHash = await hashSecret('S3cureP@ssword!');
    expect(await verifySecret('S3cureP@ssword!', pwdHash)).toBe(true);
    expect(await verifySecret('wrong-password', pwdHash)).toBe(false);
  });

  it('validates 4-6 digit numeric PINs only', () => {
    expect(isValidClockPin('1234')).toBe(true);
    expect(isValidClockPin('123456')).toBe(true);
    expect(isValidClockPin('123')).toBe(false);
    expect(isValidClockPin('1234567')).toBe(false);
    expect(isValidClockPin('12ab')).toBe(false);
  });

  it('signs and verifies HS256 JWTs and rejects tampered or expired tokens', () => {
    const secret = 'unit-test-secret';
    const token = signJwt(
      {
        sub: 'user-1',
        email: 'owner@company.ph',
        role: 'OWNER',
        homeBranchId: 'branch-1',
      },
      secret,
      3600,
    );

    const decoded = verifyJwt(token, secret);
    expect(decoded.sub).toBe('user-1');
    expect(decoded.role).toBe('OWNER');
    expect(decoded.homeBranchId).toBe('branch-1');

    expect(() => verifyJwt(token, 'wrong-secret')).toThrow(/Invalid JWT/);

    const expired = signJwt(
      {
        sub: 'user-1',
        email: 'owner@company.ph',
        role: 'OWNER',
        homeBranchId: null,
      },
      secret,
      -10,
    );
    expect(() => verifyJwt(expired, secret)).toThrow(/expired/);
  });
});
