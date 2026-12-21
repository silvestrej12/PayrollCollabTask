import {
  ApprovalStatus,
  AttendanceCorrectionType,
  AttendanceEventType,
  AttendanceRecordStatus,
  AttendanceScanOutcome,
} from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { hashSecret } from '../auth/crypto.util';
import { QrChallengeService } from '../auth/qr-challenge.service';
import { Role } from '../common/enums/role.enum';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { buildZonedTimestamp } from './attendance-calculator.util';
import {
  AttendancePolicyConfig,
  DEFAULT_ATTENDANCE_POLICY,
  DEFAULT_SHIFT_SCHEDULE,
} from './attendance-config';
import { AttendanceService } from './attendance.service';

interface InMemoryState {
  policy: AttendancePolicyConfig;
  tokens: Map<string, any>;
  events: any[];
  records: Map<string, any>;
  adjustments: Map<string, any>;
  approvals: any[];
  scanLogs: any[];
  auditLogs: any[];
  notifications: any[];
  periods: Map<string, any>;
  periodSummaries: Map<string, any>;
  employees: Map<string, any>;
  registeredDevices: any[];
}

function createHarness(policyOverrides: Partial<AttendancePolicyConfig> = {}) {
  const state: InMemoryState = {
    policy: { ...DEFAULT_ATTENDANCE_POLICY, ...policyOverrides },
    tokens: new Map(),
    events: [],
    records: new Map(),
    adjustments: new Map(),
    approvals: [],
    scanLogs: [],
    auditLogs: [],
    notifications: [],
    periods: new Map(),
    periodSummaries: new Map(),
    employees: new Map(),
    registeredDevices: [],
  };

  const emp1 = {
    id: 'emp-1',
    userId: 'user-1',
    employeeCode: 'EMP-001',
    firstName: 'Juan',
    lastName: 'Dela Cruz',
    homeBranchId: 'branch-1',
    employmentStatus: 'ACTIVE',
    workSchedule: DEFAULT_SHIFT_SCHEDULE,
    homeBranch: {
      id: 'branch-1',
      code: 'MAIN',
      name: 'Main Branch',
      latitude: 10.3157,
      longitude: 123.8854,
      allowedIps: ['192.168.1.10'],
    },
  };
  state.employees.set(emp1.id, emp1);

  let idSeq = 1;
  const nextId = (prefix: string) => `${prefix}-${idSeq++}`;
  const recKey = (employeeId: string, workDate: Date) =>
    `${employeeId}:${workDate.toISOString().slice(0, 10)}`;

  const prismaMock: any = {
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(prismaMock),
    employee: {
      findUnique: async ({ where }: any) => {
        if (where.userId) {
          return (
            Array.from(state.employees.values()).find(
              (e) => e.userId === where.userId,
            ) ?? null
          );
        }
        return state.employees.get(where.id) ?? null;
      },
      findMany: async () => Array.from(state.employees.values()),
    },
    attendanceQrToken: {
      deleteMany: async () => ({ count: 0 }),
      create: async ({ data }: any) => {
        const row = { id: nextId('tok'), consumedAt: null, consumedByEmpId: null, ...data };
        state.tokens.set(row.tokenId, row);
        return row;
      },
      findUnique: async ({ where }: any) =>
        state.tokens.get(where.tokenId) ?? null,
      update: async ({ where, data }: any) => {
        const existing = state.tokens.get(where.tokenId);
        const updated = { ...existing, ...data };
        state.tokens.set(where.tokenId, updated);
        return updated;
      },
    },
    attendanceEvent: {
      findFirst: async ({ where }: any) => {
        const list = state.events
          .filter((e) => e.employeeId === where.employeeId)
          .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
        return list[0] ?? null;
      },
      create: async ({ data }: any) => {
        const row = { id: nextId('evt'), ...data };
        state.events.push(row);
        return row;
      },
    },
    attendanceRecord: {
      findUnique: async ({ where }: any) => {
        if (where.id) {
          return (
            Array.from(state.records.values()).find((r) => r.id === where.id) ??
            null
          );
        }
        const key = recKey(
          where.employeeId_workDate.employeeId,
          where.employeeId_workDate.workDate,
        );
        return state.records.get(key) ?? null;
      },
      findFirst: async ({ where }: any) => {
        return (
          Array.from(state.records.values()).find(
            (r) =>
              r.employeeId === where.employeeId &&
              (where.timeIn?.not === null ? r.timeIn != null : true) &&
              (where.timeOut === null ? r.timeOut == null : true),
          ) ?? null
        );
      },
      findMany: async ({ where }: any = {}) => {
        return Array.from(state.records.values())
          .filter((r) => {
            if (where?.employeeId && r.employeeId !== where.employeeId) return false;
            if (where?.timeIn?.not === null && r.timeIn == null) return false;
            if (where?.timeOut === null && r.timeOut != null) return false;
            if (where?.isAutoClosed === false && r.isAutoClosed) return false;
            if (where?.workDate?.lt && r.workDate >= where.workDate.lt) return false;
            if (where?.workDate?.gte && r.workDate < where.workDate.gte) return false;
            if (where?.workDate?.lte && r.workDate > where.workDate.lte) return false;
            return true;
          })
          .map((r) => ({
            ...r,
            employee: state.employees.get(r.employeeId),
          }));
      },
      create: async ({ data }: any) => {
        const row = {
          id: nextId('rec'),
          timeIn: null,
          timeOut: null,
          originalTimeIn: null,
          originalTimeOut: null,
          regularMinutes: 0,
          overtimeMinutes: 0,
          nightDiffMinutes: 0,
          lateMinutes: 0,
          undertimeMinutes: 0,
          isEarlyOut: false,
          isAutoClosed: false,
          autoClosedAt: null,
          exceptionFlags: [],
          ...data,
        };
        state.records.set(recKey(row.employeeId, row.workDate), row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const existing = Array.from(state.records.values()).find(
          (r) => r.id === where.id,
        );
        const updated = { ...existing, ...data };
        state.records.set(recKey(updated.employeeId, updated.workDate), updated);
        return updated;
      },
    },
    attendanceAdjustment: {
      create: async ({ data }: any) => {
        const row = { id: nextId('adj'), ...data };
        state.adjustments.set(row.id, row);
        return row;
      },
      findUnique: async ({ where }: any) => {
        const row = state.adjustments.get(where.id);
        if (!row) return null;
        return { ...row, employee: state.employees.get(row.employeeId) };
      },
      findMany: async ({ where }: any) => {
        return Array.from(state.adjustments.values()).filter(
          (a) =>
            a.employeeId === where.employeeId &&
            a.status === where.status &&
            a.correctionType === where.correctionType &&
            a.workDate.toISOString().slice(0, 10) ===
              where.workDate.toISOString().slice(0, 10),
        );
      },
      update: async ({ where, data }: any) => {
        const existing = state.adjustments.get(where.id);
        const updated = { ...existing, ...data };
        state.adjustments.set(where.id, updated);
        return updated;
      },
    },
    attendanceApproval: {
      create: async ({ data }: any) => {
        const row = { id: nextId('apr'), ...data };
        state.approvals.push(row);
        return row;
      },
    },
    overtimeRequest: {
      findMany: async () => [],
    },
    leaveRequest: {
      findMany: async () => [],
    },
    holidayCalendar: {
      findMany: async () => [],
    },
    attendanceScanLog: {
      create: async ({ data }: any) => {
        const row = { id: nextId('scan'), ...data };
        state.scanLogs.push(row);
        return row;
      },
      findMany: async () => state.scanLogs,
    },
    registeredDevice: {
      findFirst: async ({ where }: any) =>
        state.registeredDevices.find(
          (d) =>
            d.userId === where.userId &&
            d.deviceId === where.deviceId &&
            d.isActive,
        ) ?? null,
    },
    payrollPeriod: {
      findFirst: async ({ where }: any) => {
        return (
          Array.from(state.periods.values()).find((p) => {
            if (where.attendanceLockedAt?.not === null && !p.attendanceLockedAt)
              return false;
            if (where.startDate?.lte && p.startDate > where.startDate.lte)
              return false;
            if (where.endDate?.gte && p.endDate < where.endDate.gte)
              return false;
            return true;
          }) ?? null
        );
      },
      findUnique: async ({ where }: any) => state.periods.get(where.id) ?? null,
      update: async ({ where, data }: any) => {
        const existing = state.periods.get(where.id);
        const updated = { ...existing, ...data };
        state.periods.set(where.id, updated);
        return updated;
      },
    },
    attendancePeriodSummary: {
      upsert: async ({ where, create, update }: any) => {
        const key = `${where.payrollPeriodId_employeeId.payrollPeriodId}:${where.payrollPeriodId_employeeId.employeeId}`;
        const existing = state.periodSummaries.get(key);
        const row = existing
          ? { ...existing, ...update }
          : { id: nextId('sum'), ...create };
        state.periodSummaries.set(key, row);
        return row;
      },
    },
    notification: {
      create: async ({ data }: any) => {
        const row = { id: nextId('notif'), isRead: false, ...data };
        state.notifications.push(row);
        return row;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const row = { id: nextId('audit'), ...data };
        state.auditLogs.push(row);
        return row;
      },
    },
  };

  const settingsService = {
    getAttendancePolicy: async () => state.policy,
  } as unknown as SettingsService;

  const auditService = {
    log: async (entry: any) => {
      state.auditLogs.push({ id: nextId('audit'), ...entry });
    },
  } as unknown as AuditService;

  const attendanceService = new AttendanceService(
    prismaMock as PrismaService,
    settingsService,
    auditService,
  );

  const authService = new AuthService(
    prismaMock as PrismaService,
    auditService,
    {} as QrChallengeService,
  );

  return { state, attendanceService, authService };
}

describe('AttendanceService & Decoupled Auth Flow', () => {
  const workDate = '2026-12-18';
  const tz = 'Asia/Manila';

  it('decouples logout from attendance: never creates CLOCK_OUT and prompts if still timed in', async () => {
    const { state, attendanceService, authService } = createHarness();
    const scanInTime = buildZonedTimestamp(workDate, '08:00', tz);

    const token = await attendanceService.generateAttendanceQrToken(
      {},
      undefined,
      scanInTime,
    );
    await attendanceService.scanAttendanceQr(
      'user-1',
      { qrPayload: token.qrPayload },
      { ip: '192.168.1.10' },
      scanInTime,
    );

    expect(state.events).toHaveLength(1);
    expect(state.events[0].eventType).toBe(AttendanceEventType.CLOCK_IN);

    const logoutRes = await authService.logout('user-1');
    expect(logoutRes.loggedOut).toBe(true);
    expect(logoutRes.autoClockOutApplied).toBe(false);
    expect(logoutRes.stillTimedIn).toBe(true);
    expect(logoutRes.promptMessage).toBe("You haven't timed out. Time out now?");
    // Still only the original CLOCK_IN event — logout did NOT mutate attendance
    expect(state.events).toHaveLength(1);
  });

  it('ignores duplicate scans within cooldown (default 3 min) and logs IGNORED_DUPLICATE', async () => {
    const { state, attendanceService } = createHarness({
      scanCooldownMinutes: 3,
    });
    const t1 = buildZonedTimestamp(workDate, '08:00', tz);
    const t2 = new Date(t1.getTime() + 90_000); // 1.5 minutes later

    const tok1 = await attendanceService.generateAttendanceQrToken({}, undefined, t1);
    const res1 = await attendanceService.scanAttendanceQr(
      'user-1',
      { qrPayload: tok1.qrPayload },
      {},
      t1,
    );
    expect(res1.ignored).toBe(false);
    expect(res1.action).toBe(AttendanceEventType.CLOCK_IN);

    const tok2 = await attendanceService.generateAttendanceQrToken({}, undefined, t2);
    const res2 = await attendanceService.scanAttendanceQr(
      'user-1',
      { qrPayload: tok2.qrPayload },
      {},
      t2,
    );
    expect(res2.ignored).toBe(true);
    expect(res2.reason).toBe('DUPLICATE_WITHIN_COOLDOWN');
    expect(state.events).toHaveLength(1);
    expect(
      state.scanLogs.some((l) => l.outcome === AttendanceScanOutcome.IGNORED_DUPLICATE),
    ).toBe(true);
  });

  it('rejects expired and reused QR tokens', async () => {
    const { state, attendanceService } = createHarness({
      qrTokenTtlSeconds: 60,
    });
    const t0 = buildZonedTimestamp(workDate, '08:00', tz);
    const expiredTok = await attendanceService.generateAttendanceQrToken(
      { ttlSeconds: 30 },
      undefined,
      t0,
    );

    // Expired after 31s
    await expect(
      attendanceService.scanAttendanceQr(
        'user-1',
        { qrPayload: expiredTok.qrPayload },
        {},
        new Date(t0.getTime() + 31_000),
      ),
    ).rejects.toThrow(/expired/i);
    expect(
      state.scanLogs.some((l) => l.outcome === AttendanceScanOutcome.REJECTED_EXPIRED),
    ).toBe(true);

    // Valid scan consumes token; replaying it must fail with REJECTED_REUSED
    const validTok = await attendanceService.generateAttendanceQrToken(
      { ttlSeconds: 60 },
      undefined,
      t0,
    );
    await attendanceService.scanAttendanceQr(
      'user-1',
      { qrPayload: validTok.qrPayload },
      {},
      new Date(t0.getTime() + 5_000),
    );
    await expect(
      attendanceService.scanAttendanceQr(
        'user-1',
        { qrPayload: validTok.qrPayload },
        {},
        new Date(t0.getTime() + 10_000),
      ),
    ).rejects.toThrow(/already been used/i);
    expect(
      state.scanLogs.some((l) => l.outcome === AttendanceScanOutcome.REJECTED_REUSED),
    ).toBe(true);
  });

  it('rejects out-of-geofence scans when geofence enforcement is enabled', async () => {
    const { state, attendanceService } = createHarness({
      requireGeofence: true,
      geofenceRadiusMeters: 100,
    });
    const t0 = buildZonedTimestamp(workDate, '08:00', tz);
    const tok = await attendanceService.generateAttendanceQrToken({}, undefined, t0);

    await expect(
      attendanceService.scanAttendanceQr(
        'user-1',
        { qrPayload: tok.qrPayload, latitude: 10.35, longitude: 123.92 },
        {},
        t0,
      ),
    ).rejects.toThrow(/outside the allowed office geofence/i);

    expect(
      state.scanLogs.some((l) => l.outcome === AttendanceScanOutcome.REJECTED_GEOFENCE),
    ).toBe(true);
  });

  it('auto-closes missing time-out after cutoff (2h after shift end) as INCOMPLETE_NEEDS_APPROVAL', async () => {
    const { state, attendanceService } = createHarness({
      missingTimeoutCutoffMinutes: 120,
      missingTimeoutClosePolicy: 'SHIFT_END',
    });
    const timeIn = buildZonedTimestamp(workDate, '08:00', tz);
    const tok = await attendanceService.generateAttendanceQrToken({}, undefined, timeIn);

    await attendanceService.scanAttendanceQr(
      'user-1',
      { qrPayload: tok.qrPayload },
      {},
      timeIn,
    );

    // At 18:30 (1.5h after 17:00 shift end), should NOT auto-close yet
    const beforeCutoff = await attendanceService.autoCloseMissingTimeOuts(
      buildZonedTimestamp(workDate, '18:30', tz),
    );
    expect(beforeCutoff.closedCount).toBe(0);

    // At 19:05 (2h 05m after 17:00 shift end), MUST auto-close at 17:00 and mark INCOMPLETE_NEEDS_APPROVAL
    const afterCutoff = await attendanceService.autoCloseMissingTimeOuts(
      buildZonedTimestamp(workDate, '19:05', tz),
    );
    expect(afterCutoff.closedCount).toBe(1);

    const rec = Array.from(state.records.values())[0];
    expect(rec.status).toBe(AttendanceRecordStatus.INCOMPLETE_NEEDS_APPROVAL);
    expect(rec.isAutoClosed).toBe(true);
    expect(rec.timeOut.toISOString()).toBe(
      buildZonedTimestamp(workDate, '17:00', tz).toISOString(),
    );
    // Original punch timeOut remains null (never fabricated)
    expect(rec.originalTimeOut).toBeNull();
  });

  it('handles correction approval flow: preserves original punches, notifies employee, and enforces period lock', async () => {
    const { state, attendanceService } = createHarness();
    const tIn = buildZonedTimestamp(workDate, '08:00', tz);
    const tEarlyOut = buildZonedTimestamp(workDate, '15:30', tz);

    const tok1 = await attendanceService.generateAttendanceQrToken({}, undefined, tIn);
    await attendanceService.scanAttendanceQr(
      'user-1',
      { qrPayload: tok1.qrPayload },
      {},
      tIn,
    );

    const tok2 = await attendanceService.generateAttendanceQrToken({}, undefined, tEarlyOut);
    const outRes = await attendanceService.scanAttendanceQr(
      'user-1',
      { qrPayload: tok2.qrPayload },
      {},
      tEarlyOut,
    );
    expect(outRes.record?.isEarlyOut).toBe(true);
    expect(outRes.record?.status).toBe(AttendanceRecordStatus.NEEDS_REVIEW);

    // Submit WRONG_PUNCH correction with reason & attachment
    const correctedOut = buildZonedTimestamp(workDate, '17:00', tz);
    const adjustment = await attendanceService.submitCorrectionRequest('user-1', {
      correctionType: AttendanceCorrectionType.WRONG_PUNCH,
      workDate,
      requestedTimeOut: correctedOut.toISOString(),
      reason: 'Scanned accidentally during afternoon break; worked until 5 PM.',
      attachmentUrl: 'https://files.paylo.ph/proof-123.png',
    });

    // Self-approval must be blocked
    await expect(
      attendanceService.reviewCorrectionRequest(
        { id: 'user-1', email: 'emp@paylo.ph', role: Role.OWNER, homeBranchId: 'branch-1' },
        adjustment.id,
        { decision: ApprovalStatus.APPROVED },
      ),
    ).rejects.toThrow(/self-approval is prohibited/i);

    // Supervisor approves
    const reviewRes = await attendanceService.reviewCorrectionRequest(
      { id: 'manager-1', email: 'mgr@paylo.ph', role: Role.BRANCH_MANAGER, homeBranchId: 'branch-1' },
      adjustment.id,
      { decision: ApprovalStatus.APPROVED, remarks: 'Verified via store CCTV.' },
    );

    expect(reviewRes.record?.status).toBe(AttendanceRecordStatus.APPROVED);
    expect(reviewRes.record?.timeOut?.toISOString()).toBe(correctedOut.toISOString());
    // Original QR punch is NEVER overwritten
    expect(reviewRes.record?.originalTimeOut?.toISOString()).toBe(tEarlyOut.toISOString());
    // Employee was notified
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0].userId).toBe('user-1');

    // Lock payroll period and verify edits are blocked until HR reopens with reason
    state.periods.set('period-1', {
      id: 'period-1',
      code: '2026-12-B',
      branchId: null,
      startDate: new Date('2026-12-11T00:00:00.000Z'),
      endDate: new Date('2026-12-25T00:00:00.000Z'),
      attendanceLockedAt: null,
      attendanceLockedById: null,
    });

    const lockRes = await attendanceService.lockAttendancePeriod(
      { id: 'hr-1', email: 'hr@paylo.ph', role: Role.PAYROLL_OFFICER, homeBranchId: null },
      'period-1',
    );
    expect(lockRes.summaries).toHaveLength(1);
    expect(lockRes.summaries[0].regularMinutes).toBe(480);

    // Submitting a correction in a locked period must fail
    await expect(
      attendanceService.submitCorrectionRequest('user-1', {
        correctionType: AttendanceCorrectionType.OVERTIME,
        workDate,
        requestedOtMinutes: 60,
        reason: 'Late OT filing',
      }),
    ).rejects.toThrow(/locked/i);

    // Reopen with audit reason, then submission succeeds
    await attendanceService.reopenAttendancePeriod(
      { id: 'hr-1', email: 'hr@paylo.ph', role: Role.PAYROLL_OFFICER, homeBranchId: null },
      'period-1',
      { reason: 'Late approved OT adjustment requested by branch manager.' },
    );
    expect(
      state.auditLogs.some((a) => a.action === 'ATTENDANCE_PERIOD_REOPENED'),
    ).toBe(true);

    const postReopen = await attendanceService.submitCorrectionRequest('user-1', {
      correctionType: AttendanceCorrectionType.OVERTIME,
      workDate,
      requestedOtMinutes: 60,
      reason: 'Late OT filing after HR reopen',
    });
    expect(postReopen.status).toBe(ApprovalStatus.PENDING);
  });

  it('authenticates ADM-001 with PIN 102030 and lists active staff & records for Admin Console', async () => {
    const { state, attendanceService } = createHarness();
    const adminPinHash = await hashSecret('102030');
    const adminUser = {
      id: 'admin-user-1',
      email: 'admin@paylo.ph',
      isActive: true,
      passwordHash: 'unused',
      clockPinHash: adminPinHash,
      failedPinAttempts: 0,
      pinLockedUntil: null,
      homeBranchId: 'branch-1',
      role: { code: 'OWNER', name: 'Owner' },
    };

    const adminEmp = {
      id: 'emp-admin',
      userId: adminUser.id,
      employeeCode: 'ADM-001',
      firstName: 'System',
      lastName: 'Administrator',
      homeBranchId: 'branch-1',
      employmentStatus: 'ACTIVE',
      workSchedule: DEFAULT_SHIFT_SCHEDULE,
      homeBranch: { id: 'branch-1', code: 'MAIN', name: 'Main Branch', latitude: 10.3157, longitude: 123.8854, allowedIps: [] },
      user: adminUser,
    };
    state.employees.set(adminEmp.id, adminEmp);

    const authPrismaMock: any = {
      employee: {
        findUnique: async ({ where }: any) =>
          Array.from(state.employees.values()).find(
            (e) => e.employeeCode === where.employeeCode,
          ) ?? null,
      },
      user: {
        findUnique: async ({ where }: any) =>
          where.id === adminUser.id ? adminUser : null,
        update: async () => adminUser,
      },
      attendanceRecord: {
        findFirst: async () => null,
      },
    };

    const adminAuth = new AuthService(
      authPrismaMock as PrismaService,
      { log: async () => undefined } as unknown as AuditService,
      {} as QrChallengeService,
    );

    const loginRes = await adminAuth.adminPinLogin({
      adminCode: 'ADM-001',
      pin: '102030',
    });
    expect(loginRes.accessToken).toBeTruthy();
    expect(loginRes.user.role).toBe('OWNER');
    expect(loginRes.user.employee?.employeeCode).toBe('ADM-001');
    expect(loginRes.attendance.autoClockInApplied).toBe(false);

    // Wrong PIN must be rejected
    await expect(
      adminAuth.adminPinLogin({ adminCode: 'ADM-001', pin: '999999' }),
    ).rejects.toThrow(/invalid clock-in pin/i);

    // Scan in emp-1 and verify Admin Active Staff + Records endpoints reflect it
    const now = new Date();
    const tok = await attendanceService.generateAttendanceQrToken({}, undefined, now);
    await attendanceService.scanAttendanceQr(
      'user-1',
      { qrPayload: tok.qrPayload },
      {},
      now,
    );

    const adminRequester = {
      id: adminUser.id,
      email: adminUser.email,
      role: Role.OWNER,
      homeBranchId: 'branch-1',
    };
    const activeRes = await attendanceService.getAdminActiveStaff(adminRequester);
    expect(activeRes.summary.totalStaff).toBe(2);
    expect(activeRes.summary.timedInCount).toBe(1);

    const recordsRes = await attendanceService.getAdminAttendanceRecords(
      adminRequester,
      {},
    );
    expect(recordsRes.count).toBe(1);
    expect(recordsRes.records[0].employee.employeeCode).toBe('EMP-001');

    // Admin overrides emp-1 time to full 8h shift (08:00 - 17:00) -> turns green on calendar
    const overrideRes = await attendanceService.adminOverrideAttendanceTime(
      adminRequester,
      {
        employeeId: 'emp-1',
        workDate: '2026-12-16',
        timeIn: '08:00',
        timeOut: '17:00',
        reason: 'Verify 8h calendar green state',
      },
    );
    expect(overrideRes.record.regularMinutes).toBe(480);
    expect(overrideRes.record.status).toBe(AttendanceRecordStatus.COMPLETE);
    expect(overrideRes.calendarPreview.turnsGreen).toBe(true);
  });
});
