import { PayrollStatus, Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { AccountingService } from '../accounting/accounting.service';
import { AuditService } from '../audit/audit.service';
import { Role } from '../common/enums/role.enum';
import { PrismaService } from '../prisma/prisma.service';
import { PayrollRunsService } from './payroll-runs.service';

describe('PayrollRunsService (RBAC, Region VII Wage Warnings, Maker-Checker & ACID Journal)', () => {
  it('filters GET /payroll-runs/:runId strictly by homeBranchId for BRANCH_MANAGER and userId for EMPLOYEE', async () => {
    const findManyMock = vi.fn().mockResolvedValue([]);
    const prisma = {
      payrollPeriod: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'run-1',
          code: '2026-12-A',
          branchId: null,
          frequency: 'SEMI_MONTHLY',
          startDate: new Date('2026-12-01'),
          endDate: new Date('2026-12-15'),
          payDate: new Date('2026-12-20'),
          status: PayrollStatus.DRAFT,
          branch: null,
          preparedBy: null,
          approvedBy: null,
          approvedAt: null,
        }),
      },
      payroll: { findMany: findManyMock },
    } as unknown as PrismaService;

    const service = new PayrollRunsService(
      prisma,
      new AccountingService(),
      { log: vi.fn() } as unknown as AuditService,
    );

    await service.getRunById(
      {
        id: 'mgr-1',
        email: 'mgr@paylo.ph',
        role: Role.BRANCH_MANAGER,
        homeBranchId: 'br-main',
      },
      'run-1',
      'br-other-ignored',
    );

    expect(findManyMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          employee: { homeBranchId: 'br-main' },
        }),
      }),
    );

    await service.getRunById(
      {
        id: 'emp-user-1',
        email: 'emp@paylo.ph',
        role: Role.EMPLOYEE,
        homeBranchId: 'br-main',
      },
      'run-1',
    );

    expect(findManyMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          employee: { userId: 'emp-user-1' },
        }),
      }),
    );
  });

  it('flags Region VII DOLE minimum wage warning on submit and transitions DRAFT -> PENDING_APPROVAL', async () => {
    const payrollUpdate = vi.fn().mockResolvedValue({});
    const periodUpdate = vi.fn().mockResolvedValue({
      id: 'run-1',
      status: PayrollStatus.PENDING_APPROVAL,
      preparedById: 'po-1',
    });
    const auditLog = vi.fn().mockResolvedValue({});

    const prisma = {
      payrollPeriod: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'run-1',
          code: '2026-12-A',
          status: PayrollStatus.DRAFT,
          payDate: new Date('2026-12-20'),
          payrolls: [
            {
              id: 'pr-1',
              employeeId: 'emp-1',
              netPay: new Prisma.Decimal('4500.00'),
              employee: {
                homeBranch: {
                  region: 'Region VII - Central Visayas',
                  geographicalClass: 'Class A',
                },
              },
            },
          ],
        }),
      },
      salaryHistory: {
        findFirst: vi.fn().mockResolvedValue({
          salaryType: 'DAILY',
          rate: new Prisma.Decimal('500.00'),
        }),
      },
      minimumWageRate: {
        findMany: vi.fn().mockResolvedValue([
          {
            effectiveDate: new Date('2026-10-14'),
            dailyMinimumWage: new Prisma.Decimal('582.00'),
            wageOrder: {
              reference: 'ROVII-27',
              region: 'Region VII - Central Visayas',
            },
          },
        ]),
      },
      $transaction: vi.fn(async (fn) =>
        fn({
          payroll: { update: payrollUpdate },
          payrollPeriod: { update: periodUpdate },
        }),
      ),
    } as unknown as PrismaService;

    const service = new PayrollRunsService(
      prisma,
      new AccountingService(),
      { log: auditLog } as unknown as AuditService,
    );

    const res = await service.submitRun(
      { id: 'po-1', email: 'po@paylo.ph', role: Role.PAYROLL_OFFICER },
      'run-1',
    );

    expect(res.status).toBe(PayrollStatus.PENDING_APPROVAL);
    expect(res.preparedById).toBe('po-1');
    expect(res.warningsCount).toBe(1);
    expect(payrollUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pr-1' },
        data: expect.objectContaining({
          status: PayrollStatus.PENDING_APPROVAL,
          warnings: [expect.stringContaining('BELOW_MINIMUM_WAGE')],
        }),
      }),
    );
  });

  it('enforces Maker-Checker on approve (blocks non-Accountant and blocks approver === preparer)', async () => {
    const prisma = {
      payrollPeriod: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'run-1',
          code: '2026-12-A',
          status: PayrollStatus.PENDING_APPROVAL,
          preparedById: 'acct-1',
          payDate: new Date('2026-12-20'),
          payrolls: [],
        }),
      },
    } as unknown as PrismaService;

    const service = new PayrollRunsService(
      prisma,
      new AccountingService(),
      { log: vi.fn() } as unknown as AuditService,
    );

    await expect(
      service.approveRun(
        { id: 'owner-1', email: 'owner@paylo.ph', role: Role.OWNER },
        'run-1',
      ),
    ).rejects.toThrow(/Only an Accountant/);

    await expect(
      service.approveRun(
        { id: 'acct-1', email: 'acct@paylo.ph', role: Role.ACCOUNTANT },
        'run-1',
      ),
    ).rejects.toThrow(/Maker-checker violation/);
  });

  it('approves, locks, generates payslip, and posts balanced Journal Entry inside an ACID transaction', async () => {
    const postJournalSpy = vi
      .spyOn(AccountingService.prototype, 'postBalancedPayrollJournalEntry')
      .mockResolvedValue({
        entry: { id: 'je-1', lines: [] } as never,
        totalDebits: '11365.00',
        totalCredits: '11365.00',
      });

    const prisma = {
      payrollPeriod: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'run-1',
          code: '2026-12-A',
          status: PayrollStatus.PENDING_APPROVAL,
          preparedById: 'po-1',
          payDate: new Date('2026-12-20'),
          payrolls: [
            {
              id: 'pr-1',
              grossPay: new Prisma.Decimal('10000.00'),
              totalDeductions: new Prisma.Decimal('850.00'),
              totalEmployerContrib: new Prisma.Decimal('1365.00'),
              netPay: new Prisma.Decimal('9150.00'),
              employee: {
                id: 'emp-1',
                employeeCode: 'EMP-TEST',
                firstName: 'Juan',
                lastName: 'Dela Cruz',
              },
              items: [],
              deductions: [
                {
                  code: 'SSS',
                  description: 'SSS',
                  employeeAmount: new Prisma.Decimal('500.00'),
                  employerAmount: new Prisma.Decimal('1015.00'),
                },
                {
                  code: 'PHILHEALTH',
                  description: 'PhilHealth',
                  employeeAmount: new Prisma.Decimal('250.00'),
                  employerAmount: new Prisma.Decimal('250.00'),
                },
                {
                  code: 'PAGIBIG',
                  description: 'Pag-IBIG',
                  employeeAmount: new Prisma.Decimal('100.00'),
                  employerAmount: new Prisma.Decimal('100.00'),
                },
              ],
            },
          ],
        }),
      },
      $transaction: vi.fn(async (fn) =>
        fn({
          payroll: { update: vi.fn().mockResolvedValue({}) },
          payslip: { upsert: vi.fn().mockResolvedValue({}) },
          payrollPeriod: {
            update: vi.fn().mockResolvedValue({
              id: 'run-1',
              status: PayrollStatus.APPROVED,
              approvedById: 'acct-2',
              approvedAt: new Date(),
            }),
          },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        }),
      ),
    } as unknown as PrismaService;

    const service = new PayrollRunsService(
      prisma,
      new AccountingService(),
      { log: vi.fn() } as unknown as AuditService,
    );

    const res = await service.approveRun(
      { id: 'acct-2', email: 'acct2@paylo.ph', role: Role.ACCOUNTANT },
      'run-1',
    );

    expect(res.status).toBe(PayrollStatus.APPROVED);
    expect(res.approvedById).toBe('acct-2');
    expect(res.journalEntriesPosted).toBe(1);
    expect(postJournalSpy).toHaveBeenCalledTimes(1);
    postJournalSpy.mockRestore();
  });
});
