import { createHmac, timingSafeEqual } from 'crypto';
import { AttendanceRecordStatus } from '@prisma/client';
import {
  AttendancePolicyConfig,
  DEFAULT_ATTENDANCE_POLICY,
  DEFAULT_SHIFT_SCHEDULE,
  ShiftScheduleConfig,
} from './attendance-config';

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * Formats a Date into YYYY-MM-DD in the given IANA timezone (default Asia/Manila).
 */
export function getWorkDateKey(
  date: Date,
  timezone = DEFAULT_ATTENDANCE_POLICY.timezone,
): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Converts a YYYY-MM-DD key into a UTC-midnight Date suitable for Prisma `@db.Date`.
 */
export function workDateKeyToDate(workDateKey: string): Date {
  return new Date(`${workDateKey}T00:00:00.000Z`);
}

/**
 * Computes the timezone offset in ms (local - UTC) for a given instant and IANA timezone.
 */
export function getTimezoneOffsetMs(date: Date, timezone: string): number {
  if (timezone === 'Asia/Manila') {
    return MANILA_OFFSET_MS;
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? '0');
  const localAsUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') === 24 ? 0 : get('hour'),
    get('minute'),
    get('second'),
  );
  return localAsUtc - date.getTime();
}

/**
 * Builds a UTC Date from a YYYY-MM-DD date key and HH:mm local clock time in `timezone`.
 */
export function buildZonedTimestamp(
  workDateKey: string,
  hhmm: string,
  timezone = DEFAULT_ATTENDANCE_POLICY.timezone,
  addDays = 0,
): Date {
  const [year, month, day] = workDateKey.split('-').map(Number);
  const [hour, minute] = hhmm.split(':').map(Number);
  const approxUtc = new Date(
    Date.UTC(year, month - 1, day + addDays, hour, minute, 0, 0),
  );
  const offsetMs = getTimezoneOffsetMs(approxUtc, timezone);
  return new Date(approxUtc.getTime() - offsetMs);
}

export interface ShiftWindow {
  shiftStart: Date;
  shiftEnd: Date;
  scheduledGrossMinutes: number;
  scheduledWorkMinutes: number;
}

/**
 * Resolves the concrete UTC start and end timestamps for an employee's shift on `workDateKey`.
 */
export function resolveShiftWindow(
  workDateKey: string,
  schedule: ShiftScheduleConfig = DEFAULT_SHIFT_SCHEDULE,
  timezone = DEFAULT_ATTENDANCE_POLICY.timezone,
): ShiftWindow {
  const shiftStart = buildZonedTimestamp(
    workDateKey,
    schedule.startTime,
    timezone,
    0,
  );
  const [startH, startM] = schedule.startTime.split(':').map(Number);
  const [endH, endM] = schedule.endTime.split(':').map(Number);
  const crossesMidnight =
    schedule.isOvernight || endH * 60 + endM <= startH * 60 + startM;

  const shiftEnd = buildZonedTimestamp(
    workDateKey,
    schedule.endTime,
    timezone,
    crossesMidnight ? 1 : 0,
  );

  const scheduledGrossMinutes = Math.max(
    0,
    Math.round((shiftEnd.getTime() - shiftStart.getTime()) / 60_000),
  );
  const scheduledWorkMinutes = Math.max(
    0,
    scheduledGrossMinutes - Math.max(0, schedule.mealBreakMinutes),
  );

  return {
    shiftStart,
    shiftEnd,
    scheduledGrossMinutes,
    scheduledWorkMinutes,
  };
}

/**
 * Computes overlap in minutes between [start, end] and the PH Labor Code Night Shift
 * Differential window (22:00 - 06:00 local time).
 */
export function computeNightDiffMinutes(
  start: Date,
  end: Date,
  timezone = DEFAULT_ATTENDANCE_POLICY.timezone,
): number {
  if (end.getTime() <= start.getTime()) return 0;

  let totalMs = 0;
  // Check night windows starting on the day before `start` through the day of `end`
  const startKey = getWorkDateKey(
    new Date(start.getTime() - 24 * 60 * 60 * 1000),
    timezone,
  );
  const endKey = getWorkDateKey(end, timezone);

  let cursor = workDateKeyToDate(startKey);
  const limit = workDateKeyToDate(endKey);

  while (cursor.getTime() <= limit.getTime()) {
    const key = cursor.toISOString().slice(0, 10);
    const nightStart = buildZonedTimestamp(key, '22:00', timezone, 0);
    const nightEnd = buildZonedTimestamp(key, '06:00', timezone, 1);

    const overlapStart = Math.max(start.getTime(), nightStart.getTime());
    const overlapEnd = Math.min(end.getTime(), nightEnd.getTime());
    if (overlapEnd > overlapStart) {
      totalMs += overlapEnd - overlapStart;
    }

    cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
  }

  return Math.round(totalMs / 60_000);
}

export interface EvaluateAttendanceInput {
  workDateKey: string;
  timeIn: Date;
  timeOut: Date | null;
  schedule?: ShiftScheduleConfig | null;
  policy?: Partial<AttendancePolicyConfig>;
  approvedOvertimeMinutes?: number;
  isAutoClosed?: boolean;
}

export interface AttendanceEvaluationResult {
  regularMinutes: number;
  lateMinutes: number;
  undertimeMinutes: number;
  overtimeMinutes: number;
  rawOvertimeMinutes: number;
  nightDiffMinutes: number;
  workedMinutes: number;
  isEarlyOut: boolean;
  isShortShift: boolean;
  isLongShift: boolean;
  exceptionFlags: string[];
  status: AttendanceRecordStatus;
}

/**
 * Pure shift-based attendance validation engine.
 * - Computes late (with grace period), undertime, approved-only OT, and night diff.
 * - Flags early outs (> earlyOutThresholdMinutes before shift end) as NEEDS_REVIEW.
 * - Flags very short / very long shifts for the exception report.
 * - Marks auto-closed records as INCOMPLETE_NEEDS_APPROVAL until supervisor approval.
 */
export function evaluateAttendance(
  input: EvaluateAttendanceInput,
): AttendanceEvaluationResult {
  const policy: AttendancePolicyConfig = {
    ...DEFAULT_ATTENDANCE_POLICY,
    ...(input.policy ?? {}),
  };
  const schedule = input.schedule ?? DEFAULT_SHIFT_SCHEDULE;
  const { shiftStart, shiftEnd, scheduledGrossMinutes, scheduledWorkMinutes } =
    resolveShiftWindow(input.workDateKey, schedule, policy.timezone);

  const arrivalDiffMinutes = Math.max(
    0,
    Math.floor((input.timeIn.getTime() - shiftStart.getTime()) / 60_000),
  );
  const lateMinutes =
    arrivalDiffMinutes > policy.lateGraceMinutes ? arrivalDiffMinutes : 0;

  if (!input.timeOut) {
    return {
      regularMinutes: 0,
      lateMinutes,
      undertimeMinutes: 0,
      overtimeMinutes: 0,
      rawOvertimeMinutes: 0,
      nightDiffMinutes: 0,
      workedMinutes: 0,
      isEarlyOut: false,
      isShortShift: false,
      isLongShift: false,
      exceptionFlags: lateMinutes > 0 ? ['LATE'] : [],
      status: AttendanceRecordStatus.INCOMPLETE,
    };
  }

  const grossWorkedMinutes = Math.max(
    0,
    Math.round((input.timeOut.getTime() - input.timeIn.getTime()) / 60_000),
  );

  // Deduct meal break only if worked duration exceeds half the scheduled gross shift
  const mealDeduction =
    schedule.mealBreakMinutes > 0 &&
    grossWorkedMinutes > Math.floor(scheduledGrossMinutes / 2)
      ? schedule.mealBreakMinutes
      : 0;

  const workedMinutes = Math.max(0, grossWorkedMinutes - mealDeduction);

  // Undertime: leaving before scheduled shift end
  const earlyOutMinutes = Math.max(
    0,
    Math.floor((shiftEnd.getTime() - input.timeOut.getTime()) / 60_000),
  );
  const undertimeMinutes = Math.min(scheduledWorkMinutes, earlyOutMinutes);

  // Regular minutes: worked time within shift boundaries, capped at scheduledWorkMinutes
  const effectiveRegularStart = new Date(
    Math.max(input.timeIn.getTime(), shiftStart.getTime()),
  );
  const effectiveRegularEnd = new Date(
    Math.min(input.timeOut.getTime(), shiftEnd.getTime()),
  );
  const rawRegularSpan = Math.max(
    0,
    Math.round(
      (effectiveRegularEnd.getTime() - effectiveRegularStart.getTime()) / 60_000,
    ),
  );
  const regularMealDeduction =
    schedule.mealBreakMinutes > 0 &&
    rawRegularSpan > Math.floor(scheduledGrossMinutes / 2)
      ? schedule.mealBreakMinutes
      : 0;
  const regularMinutes = Math.min(
    scheduledWorkMinutes,
    Math.max(0, rawRegularSpan - regularMealDeduction),
  );

  // Overtime: ONLY counted if approved
  const rawOvertimeMinutes = Math.max(
    0,
    Math.floor((input.timeOut.getTime() - shiftEnd.getTime()) / 60_000),
  );
  const approvedOtCap = Math.max(0, input.approvedOvertimeMinutes ?? 0);
  const overtimeMinutes = Math.min(rawOvertimeMinutes, approvedOtCap);

  const nightDiffMinutes = computeNightDiffMinutes(
    input.timeIn,
    input.timeOut,
    policy.timezone,
  );

  const isEarlyOut =
    !input.isAutoClosed && earlyOutMinutes > policy.earlyOutThresholdMinutes;
  const isShortShift = workedMinutes < policy.minShiftMinutes;
  const isLongShift = workedMinutes > policy.maxShiftMinutes;

  const exceptionFlags: string[] = [];
  if (lateMinutes > 0) exceptionFlags.push('LATE');
  if (isEarlyOut) exceptionFlags.push('EARLY_OUT_NEEDS_REVIEW');
  if (isShortShift) exceptionFlags.push('VERY_SHORT_SHIFT');
  if (isLongShift) exceptionFlags.push('VERY_LONG_SHIFT');
  if (input.isAutoClosed) exceptionFlags.push('AUTO_CLOSED_MISSING_TIMEOUT');

  let status: AttendanceRecordStatus = AttendanceRecordStatus.COMPLETE;
  if (input.isAutoClosed) {
    status = AttendanceRecordStatus.INCOMPLETE_NEEDS_APPROVAL;
  } else if (isEarlyOut || isShortShift || isLongShift) {
    status = AttendanceRecordStatus.NEEDS_REVIEW;
  }

  return {
    regularMinutes,
    lateMinutes,
    undertimeMinutes,
    overtimeMinutes,
    rawOvertimeMinutes,
    nightDiffMinutes,
    workedMinutes,
    isEarlyOut,
    isShortShift,
    isLongShift,
    exceptionFlags,
    status,
  };
}

/**
 * Computes the auto-close cutoff timestamp and target time-out timestamp for an open shift.
 */
export function computeAutoCloseWindow(
  workDateKey: string,
  schedule: ShiftScheduleConfig = DEFAULT_SHIFT_SCHEDULE,
  policy: Partial<AttendancePolicyConfig> = {},
): { shiftEnd: Date; cutoffAt: Date; autoCloseTimeOut: Date } {
  const merged: AttendancePolicyConfig = {
    ...DEFAULT_ATTENDANCE_POLICY,
    ...policy,
  };
  const { shiftEnd } = resolveShiftWindow(
    workDateKey,
    schedule,
    merged.timezone,
  );
  const cutoffAt = new Date(
    shiftEnd.getTime() + merged.missingTimeoutCutoffMinutes * 60_000,
  );
  const autoCloseTimeOut =
    merged.missingTimeoutClosePolicy === 'CUTOFF_TIME' ? cutoffAt : shiftEnd;

  return { shiftEnd, cutoffAt, autoCloseTimeOut };
}

/**
 * Haversine distance in meters between two WGS84 coordinates.
 */
export function computeDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Signs a rotating attendance QR token using HMAC-SHA256.
 * Payload format: `PAYLO-ATT:<tokenId>:<expiresAtUnixSec>:<hmacHex16>`
 */
export function signAttendanceQrPayload(
  tokenId: string,
  expiresAtMs: number,
  secret: string,
): { qrPayload: string; signature: string; expiresAtSec: number } {
  const expiresAtSec = Math.floor(expiresAtMs / 1000);
  const message = `${tokenId}:${expiresAtSec}`;
  const signature = createHmac('sha256', secret)
    .update(message)
    .digest('hex')
    .slice(0, 24);
  return {
    qrPayload: `PAYLO-ATT:${tokenId}:${expiresAtSec}:${signature}`,
    signature,
    expiresAtSec,
  };
}

export interface ParsedAttendanceQrPayload {
  tokenId: string;
  expiresAtSec: number;
  signature: string;
}

/**
 * Parses and verifies the HMAC signature of an attendance QR payload.
 * Returns null if format or signature is invalid.
 */
export function verifyAttendanceQrPayload(
  rawPayload: string,
  secret: string,
): ParsedAttendanceQrPayload | null {
  const trimmed = rawPayload.trim();
  const parts = trimmed.split(':');
  if (parts.length !== 4 || parts[0].toUpperCase() !== 'PAYLO-ATT') {
    return null;
  }

  const [, tokenId, expiresAtSecStr, providedSig] = parts;
  const expiresAtSec = Number(expiresAtSecStr);
  if (!tokenId || !Number.isFinite(expiresAtSec) || !providedSig) {
    return null;
  }

  const expectedSig = createHmac('sha256', secret)
    .update(`${tokenId}:${expiresAtSec}`)
    .digest('hex')
    .slice(0, 24);

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  return { tokenId, expiresAtSec, signature: providedSig };
}

/**
 * Counts scheduled workdays without an approved/complete attendance record or approved leave.
 */
export function countAbsentWorkdays(params: {
  startDate: Date;
  endDate: Date;
  schedule?: ShiftScheduleConfig | null;
  workedDateKeys: Set<string>;
  approvedLeaveDateKeys: Set<string>;
  holidayDateKeys: Set<string>;
}): number {
  const restDays = new Set(
    (params.schedule ?? DEFAULT_SHIFT_SCHEDULE).restDays,
  );
  let absent = 0;
  let cursor = new Date(
    Date.UTC(
      params.startDate.getUTCFullYear(),
      params.startDate.getUTCMonth(),
      params.startDate.getUTCDate(),
    ),
  );
  const endUtc = new Date(
    Date.UTC(
      params.endDate.getUTCFullYear(),
      params.endDate.getUTCMonth(),
      params.endDate.getUTCDate(),
    ),
  );

  while (cursor.getTime() <= endUtc.getTime()) {
    const key = cursor.toISOString().slice(0, 10);
    const weekday = cursor.getUTCDay();
    if (
      !restDays.has(weekday) &&
      !params.holidayDateKeys.has(key) &&
      !params.approvedLeaveDateKeys.has(key) &&
      !params.workedDateKeys.has(key)
    ) {
      absent += 1;
    }
    cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
  }

  return absent;
}
