import { ApprovalStatus, EmploymentStatus, RoleCode } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { QrChallengeService } from '../auth/qr-challenge.service';
import { Role } from '../common/enums/role.enum';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

function createRegistrationHarness() {
  const users = new Map<string, any>();
  const employees = new Map<string, any>();
  const notifications: any[] = [];
  const auditLogs: any[] = [];
  let seq = 1;

  const prismaMock: any = {
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(prismaMock),
    role: {
      findUnique: async ({ where }: any) =>
        where.code === RoleCode.EMPLOYEE
          ? { id: 'role-emp', code: RoleCode.EMPLOYEE, name: 'Employee' }
          : null,
    },
    branch: {
      findFirst: async () => ({ id: 'branch-1', code: 'MAIN', name: 'Main Branch' }),
    },
    user: {
      findUnique: async ({ where }: any) => {
        if (where.email) {
          const u = Array.from(users.values()).find((x) => x.email === where.email);
          if (!u) return null;
          return {
            ...u,
            role: { code: RoleCode.EMPLOYEE },
            employee: Array.from(employees.values()).find((e) => e.userId === u.id) ?? null,
          };
        }
        const u = users.get(where.id);
        if (!u) return null;
        const emp = Array.from(employees.values()).find((e) => e.userId === u.id) ?? null;
        return {
          ...u,
          role: { code: RoleCode.EMPLOYEE },
          employee: emp
            ? { ...emp, _count: { payrolls: 0, paymentRecords: 0 } }
            : null,
        };
      },
      create: async ({ data }: any) => {
        const row = { id: `user-${seq++}`, createdAt: new Date(), ...data };
        users.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const existing = users.get(where.id);
        const updated = { ...existing, ...data };
        users.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: any) => {
        const existing = users.get(where.id);
        users.delete(where.id);
        return existing;
      },
    },
    employee: {
      findUnique: async ({ where }: any) => {
        if (where.employeeCode) {
          return (
            Array.from(employees.values()).find(
              (e) => e.employeeCode === where.employeeCode,
            ) ?? null
          );
        }
        return employees.get(where.id) ?? null;
      },
      create: async ({ data }: any) => {
        const row = { id: `emp-${seq++}`, ...data };
        employees.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const existing = employees.get(where.id);
        const updated = { ...existing, ...data };
        employees.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: any) => {
        const existing = employees.get(where.id);
        employees.delete(where.id);
        return existing;
      },
    },
    attendanceRecord: {
      findFirst: async () => null,
    },
    notification: {
      create: async ({ data }: any) => {
        notifications.push(data);
        return data;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        auditLogs.push(data);
        return data;
      },
      updateMany: async () => ({ count: 0 }),
    },
    qrLoginChallenge: { updateMany: async () => ({ count: 0 }) },
    payrollPeriod: { updateMany: async () => ({ count: 0 }) },
    attendanceApproval: { deleteMany: async () => ({ count: 0 }) },
  };

  const auditService = {
    log: async (entry: any) => {
      auditLogs.push(entry);
    },
  } as unknown as AuditService;

  const authService = new AuthService(
    prismaMock as PrismaService,
    auditService,
    {} as QrChallengeService,
  );
  const usersService = new UsersService(
    prismaMock as PrismaService,
    auditService,
  );

  return { users, employees, notifications, auditLogs, authService, usersService };
}

describe('Mobile Registration, Admin Approve/Reject, and Account Deletion', () => {
  const adminActor = {
    id: 'admin-1',
    email: 'admin@paylo.ph',
    role: Role.OWNER,
    homeBranchId: 'branch-1',
  };

  it('registers a mobile account as PENDING, blocks login until approved, and allows login after approval', async () => {
    const { authService, usersService, notifications } =
      createRegistrationHarness();

    const reg = await authService.registerMobileAccount({
      email: 'newstaff@paylo.ph',
      password: 'Password123!',
      firstName: 'Ana',
      lastName: 'Santos',
      employeeCode: 'EMP-900',
    });

    expect(reg.registered).toBe(true);
    expect(reg.registrationStatus).toBe(ApprovalStatus.PENDING);
    expect(reg.user.employeeCode).toBe('EMP-900');

    // Login while PENDING must be blocked
    await expect(
      authService.login({
        email: 'newstaff@paylo.ph',
        password: 'Password123!',
      }),
    ).rejects.toThrow(/pending admin approval/i);

    // Admin approves registration
    const approved = await usersService.approveRegistration(
      adminActor,
      reg.user.id,
    );
    expect(approved.registrationStatus).toBe(ApprovalStatus.APPROVED);
    expect(approved.isActive).toBe(true);
    expect(notifications).toHaveLength(1);

    // Now login succeeds
    const loginRes = await authService.login({
      email: 'newstaff@paylo.ph',
      password: 'Password123!',
    });
    expect(loginRes.accessToken).toBeTruthy();
  });

  it('rejects registration and permanently deletes existing accounts (blocking self-delete)', async () => {
    const { authService, usersService, users, employees, auditLogs } =
      createRegistrationHarness();

    const reg = await authService.registerMobileAccount({
      email: 'temp@paylo.ph',
      password: 'Password123!',
      firstName: 'Temp',
      lastName: 'User',
    });

    // Reject registration
    const rejected = await usersService.rejectRegistration(
      adminActor,
      reg.user.id,
      'Duplicate applicant',
    );
    expect(rejected.registrationStatus).toBe(ApprovalStatus.REJECTED);
    expect(rejected.isActive).toBe(false);

    await expect(
      authService.login({ email: 'temp@paylo.ph', password: 'Password123!' }),
    ).rejects.toThrow(/rejected/i);

    // Cannot delete own admin account
    await expect(
      usersService.deleteAccount(adminActor, adminActor.id),
    ).rejects.toThrow(/cannot delete your own/i);

    // Delete the staff account
    const deleted = await usersService.deleteAccount(adminActor, reg.user.id);
    expect(deleted.deleted).toBe(true);
    expect(users.size).toBe(0);
    expect(employees.size).toBe(0);
    expect(
      auditLogs.some((a) => a.action === 'STAFF_ACCOUNT_DELETED'),
    ).toBe(true);
    expect(EmploymentStatus.INACTIVE).toBe('INACTIVE');
  });
});
