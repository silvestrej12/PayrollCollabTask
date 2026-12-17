import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ServiceError } from '../../types/payroll.ts';
import { createMockServiceBundle } from '../index.ts';
import type { SecureStorageAdapter, StorageAdapter } from '../storage.ts';
import { createTestQrPayload } from './mockData.ts';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createMemorySecureStorage(): SecureStorageAdapter {
  const map = new Map<string, string>();
  return {
    getSecret: async (key) => map.get(key) ?? null,
    setSecret: async (key, value) => {
      map.set(key, value);
    },
    deleteSecret: async (key) => {
      map.delete(key);
    },
  };
}

describe('Mobile Phase 0 mock services', () => {
  it('enrolls TOTP, generates 6-digit codes offline, and verifies online', async () => {
    const fixedNow = new Date('2026-12-17T09:00:00.000Z');
    const bundle = createMockServiceBundle({
      storage: createMemoryStorage(),
      secureStorage: createMemorySecureStorage(),
      loadingDelayMs: 0,
      nowProvider: () => fixedNow,
    });

    assert.equal(await bundle.services.totp.isEnrolled(), false);

    const setup = await bundle.services.totp.setup('EMP-001');
    assert.match(setup.secret, /^[A-Z2-7]{16}$/);
    assert.equal(await bundle.services.totp.isEnrolled(), true);

    // TOTP code generation must keep working when offline
    bundle.simulation.setConfig({ offline: true });
    const snapshot = await bundle.services.totp.getCurrentCode();
    assert.match(snapshot.code, /^\d{6}$/);

    // Server verification must fail when offline
    await assert.rejects(
      () => bundle.services.totp.verify(snapshot.code),
      (err: unknown) => err instanceof ServiceError && err.code === 'OFFLINE',
    );

    bundle.simulation.setConfig({ offline: false });
    const verified = await bundle.services.totp.verify(snapshot.code);
    assert.equal(verified.valid, true);
    assert.equal(verified.serverTimestamp, fixedNow.toISOString());

    const invalid = await bundle.services.totp.verify('000000');
    assert.equal(invalid.valid, false);
  });

  it('records clock-in and clock-out via server timestamp and rejects expired QR', async () => {
    let current = new Date('2026-12-17T01:00:00.000Z');
    const storage = createMemoryStorage();
    const bundle = createMockServiceBundle({
      storage,
      secureStorage: createMemorySecureStorage(),
      loadingDelayMs: 0,
      nowProvider: () => current,
    });

    const expiredQr = createTestQrPayload({ expired: true, now: current });
    await assert.rejects(
      () => bundle.services.attendance.scanQr(expiredQr),
      (err: unknown) =>
        err instanceof ServiceError && err.code === 'EXPIRED_QR',
    );

    const validQr = createTestQrPayload({ expired: false, now: current });
    const clockIn = await bundle.services.attendance.scanQr(validQr);
    assert.equal(clockIn.action, 'clock_in');
    assert.equal(clockIn.record.timeIn, current.toISOString());
    assert.equal(clockIn.record.timeOut, null);

    current = new Date('2026-12-17T09:30:00.000Z');
    const validQrOut = createTestQrPayload({ expired: false, now: current });
    const clockOut = await bundle.services.attendance.scanQr(validQrOut);
    assert.equal(clockOut.action, 'clock_out');
    assert.equal(clockOut.record.timeOut, current.toISOString());

    // Persists across simulated app restart
    const restarted = createMockServiceBundle({
      storage,
      secureStorage: createMemorySecureStorage(),
      loadingDelayMs: 0,
      nowProvider: () => current,
    });
    const today = await restarted.services.attendance.getTodayStatus();
    assert.equal(today.record?.timeOut, current.toISOString());
  });

  it('returns realistic monthly records with present, absent, weekends, and holidays', async () => {
    const fixedNow = new Date('2026-12-31T08:00:00+08:00');
    const bundle = createMockServiceBundle({
      storage: createMemoryStorage(),
      secureStorage: createMemorySecureStorage(),
      loadingDelayMs: 0,
      nowProvider: () => fixedNow,
    });

    const month = await bundle.services.records.getMonthlyAttendance('2026-12');
    const hasPresent = month.records.some((r) => r.status === 'present');
    const hasAbsent = month.records.some((r) => r.status === 'absent');
    const hasHoliday = month.holidays.some((h) => h.date === '2026-12-25');

    assert.equal(hasPresent, true);
    assert.equal(hasAbsent, true);
    assert.equal(hasHoliday, true);

    // No weekend days in workday records
    for (const rec of month.records) {
      const dow = new Date(`${rec.date}T00:00:00`).getDay();
      assert.notEqual(dow, 0);
      assert.notEqual(dow, 6);
    }

    // Empty and error simulation modes
    bundle.simulation.setConfig({ mode: 'empty' });
    const emptyMonth =
      await bundle.services.records.getMonthlyAttendance('2026-12');
    assert.equal(emptyMonth.records.length, 0);

    bundle.simulation.setConfig({ mode: 'error' });
    await assert.rejects(
      () => bundle.services.records.getMonthlyAttendance('2026-12'),
      (err: unknown) =>
        err instanceof ServiceError && err.code === 'NETWORK_ERROR',
    );
  });
});
