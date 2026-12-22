import { AttendanceRecordStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  buildZonedTimestamp,
  computeAutoCloseWindow,
  computeDistanceMeters,
  countAbsentWorkdays,
  evaluateAttendance,
  signAttendanceQrPayload,
  verifyAttendanceQrPayload,
} from './attendance-calculator.util';
import { DEFAULT_SHIFT_SCHEDULE } from './attendance-config';

describe('Attendance Shift-Based Validation & QR Utilities', () => {
  const workDateKey = '2026-12-18';
  const tz = 'Asia/Manila';

  it('computes late with grace period: within grace = 0, beyond grace = late minutes', () => {
    const withinGraceIn = buildZonedTimestamp(workDateKey, '08:10', tz);
    const onTimeOut = buildZonedTimestamp(workDateKey, '17:00', tz);
    const withinGrace = evaluateAttendance({
      workDateKey,
      timeIn: withinGraceIn,
      timeOut: onTimeOut,
      schedule: DEFAULT_SHIFT_SCHEDULE,
      policy: { lateGraceMinutes: 10 },
    });
    expect(withinGrace.lateMinutes).toBe(0);
    expect(withinGrace.status).toBe(AttendanceRecordStatus.COMPLETE);

    const lateIn = buildZonedTimestamp(workDateKey, '08:25', tz);
    const lateEval = evaluateAttendance({
      workDateKey,
      timeIn: lateIn,
      timeOut: onTimeOut,
      schedule: DEFAULT_SHIFT_SCHEDULE,
      policy: { lateGraceMinutes: 10 },
    });
    expect(lateEval.lateMinutes).toBe(25);
    expect(lateEval.exceptionFlags).toContain('LATE');
  });

  it('computes undertime and flags early out (> 30 min before shift end) as NEEDS_REVIEW', () => {
    const timeIn = buildZonedTimestamp(workDateKey, '08:00', tz);
    const earlyOut = buildZonedTimestamp(workDateKey, '16:15', tz); // 45 min before 17:00

    const result = evaluateAttendance({
      workDateKey,
      timeIn,
      timeOut: earlyOut,
      schedule: DEFAULT_SHIFT_SCHEDULE,
      policy: { earlyOutThresholdMinutes: 30 },
    });

    expect(result.undertimeMinutes).toBe(45);
    expect(result.isEarlyOut).toBe(true);
    expect(result.exceptionFlags).toContain('EARLY_OUT_NEEDS_REVIEW');
    expect(result.status).toBe(AttendanceRecordStatus.NEEDS_REVIEW);
  });

  it('does not flag early out when within threshold (<= 30 min before shift end)', () => {
    const timeIn = buildZonedTimestamp(workDateKey, '08:00', tz);
    const timeOut = buildZonedTimestamp(workDateKey, '16:40', tz); // 20 min before 17:00

    const result = evaluateAttendance({
      workDateKey,
      timeIn,
      timeOut,
      schedule: DEFAULT_SHIFT_SCHEDULE,
      policy: { earlyOutThresholdMinutes: 30 },
    });

    expect(result.undertimeMinutes).toBe(20);
    expect(result.isEarlyOut).toBe(false);
    expect(result.status).toBe(AttendanceRecordStatus.COMPLETE);
  });

  it('counts overtime ONLY when approved and caps at approved OT minutes', () => {
    const timeIn = buildZonedTimestamp(workDateKey, '08:00', tz);
    const timeOut = buildZonedTimestamp(workDateKey, '19:30', tz); // 150 min past 17:00

    const unapproved = evaluateAttendance({
      workDateKey,
      timeIn,
      timeOut,
      schedule: DEFAULT_SHIFT_SCHEDULE,
      approvedOvertimeMinutes: 0,
    });
    expect(unapproved.rawOvertimeMinutes).toBe(150);
    expect(unapproved.overtimeMinutes).toBe(0);
    expect(unapproved.regularMinutes).toBe(480);

    const approved = evaluateAttendance({
      workDateKey,
      timeIn,
      timeOut,
      schedule: DEFAULT_SHIFT_SCHEDULE,
      approvedOvertimeMinutes: 120,
    });
    expect(approved.overtimeMinutes).toBe(120);
  });

  it('computes night differential (22:00-06:00) for overnight shifts', () => {
    const overnightSchedule = {
      startTime: '22:00',
      endTime: '07:00',
      mealBreakMinutes: 60,
      restDays: [0, 6],
      isOvernight: true,
    };
    const timeIn = buildZonedTimestamp(workDateKey, '22:00', tz, 0);
    const timeOut = buildZonedTimestamp(workDateKey, '07:00', tz, 1);

    const result = evaluateAttendance({
      workDateKey,
      timeIn,
      timeOut,
      schedule: overnightSchedule,
    });

    expect(result.regularMinutes).toBe(480);
    expect(result.nightDiffMinutes).toBe(480); // 22:00 -> 06:00 = 8h = 480m
  });

  it('computes auto-close window (default 2h after shift end, closing at shift end)', () => {
    const { shiftEnd, cutoffAt, autoCloseTimeOut } = computeAutoCloseWindow(
      workDateKey,
      DEFAULT_SHIFT_SCHEDULE,
      { missingTimeoutCutoffMinutes: 120, missingTimeoutClosePolicy: 'SHIFT_END' },
    );

    expect(shiftEnd.toISOString()).toBe(
      buildZonedTimestamp(workDateKey, '17:00', tz).toISOString(),
    );
    expect(cutoffAt.toISOString()).toBe(
      buildZonedTimestamp(workDateKey, '19:00', tz).toISOString(),
    );
    expect(autoCloseTimeOut.toISOString()).toBe(shiftEnd.toISOString());
  });

  it('signs and verifies rotating attendance QR payloads and rejects tampered tokens', () => {
    const secret = 'test-qr-secret';
    const expiresAtMs = Date.UTC(2026, 11, 18, 1, 0, 0);
    const { qrPayload } = signAttendanceQrPayload('abc123token', expiresAtMs, secret);

    const verified = verifyAttendanceQrPayload(qrPayload, secret);
    expect(verified).not.toBeNull();
    expect(verified?.tokenId).toBe('abc123token');

    const tampered = `${qrPayload.slice(0, -2)}ff`;
    expect(verifyAttendanceQrPayload(tampered, secret)).toBeNull();
  });

  it('computes geofence distance accurately and counts absences excluding leaves/holidays/rest days', () => {
    const samePoint = computeDistanceMeters(10.3157, 123.8854, 10.3157, 123.8854);
    expect(samePoint).toBe(0);

    const farPoint = computeDistanceMeters(10.3157, 123.8854, 10.3257, 123.8854);
    expect(farPoint).toBeGreaterThan(1000);

    const absents = countAbsentWorkdays({
      startDate: new Date('2026-12-14T00:00:00.000Z'), // Mon
      endDate: new Date('2026-12-20T00:00:00.000Z'), // Sun
      schedule: DEFAULT_SHIFT_SCHEDULE, // Sun & Sat rest days -> 5 workdays
      workedDateKeys: new Set(['2026-12-14', '2026-12-15']),
      approvedLeaveDateKeys: new Set(['2026-12-16']),
      holidayDateKeys: new Set(['2026-12-17']),
    });
    expect(absents).toBe(1); // Only 2026-12-18 (Fri) is absent
  });
});
