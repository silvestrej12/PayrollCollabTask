import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PayrollStatus, Prisma } from '@prisma/client';
import {
  AccountingService,
  JournalEntryLineInput,
} from '../accounting/accounting.service';
import { AuditService } from '../audit/audit.service';
import { Role } from '../common/enums/role.enum';
import { AuthenticatedUser } from '../common/guards/roles.guard';
import { roundCentavos, toDecimal } from '../common/money/money.util';
import { PrismaService } from '../prisma/prisma.service';
import { getActiveRate } from '../rates/rate-lookup.util';

@Injectable()
export class PayrollRunsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountingService: AccountingService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Lists payroll runs visible to the authenticated user's role & branch.
   */
  async listRuns(actor: AuthenticatedUser) {
    const where: Prisma.PayrollPeriodWhereInput =
      actor.role === Role.BRANCH_MANAGER && actor.homeBranchId
        ? { OR: [{ branchId: actor.homeBranchId }, { branchId: null }] }
        : {};

    return this.prisma.payrollPeriod.findMany({
      where,
      orderBy: { payDate: 'desc' },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        preparedBy: { select: { id: true, email: true } },
        approvedBy: { select: { id: true, email: true } },
      },
      take: 25,
    });
  }

  /**
   * GET /api/payroll-runs/:runId
   * Strictly filters payroll lines server-side by JWT role and homeBranchId
   * (never returns all branches to a Branch Manager or other staff to an Employee).
   */
  async getRunById(
    actor: AuthenticatedUser,
    runId: string,
    requestedBranchId?: string,
  ) {
    const period = await this.prisma.payrollPeriod.findUnique({
      where: { id: runId },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        preparedBy: { select: { id: true, email: true } },
        approvedBy: { select: { id: true, email: true } },
      },
    });

    if (!period) {
      throw new NotFoundException('Payroll run not found.');
    }

    if (
      actor.role === Role.BRANCH_MANAGER &&
      period.branchId &&
      period.branchId !== actor.homeBranchId
    ) {
      throw new ForbiddenException(
        'Branch Managers cannot access payroll runs for other branches.',
      );
    }

    const lineWhere: Prisma.PayrollWhereInput = {
      payrollPeriodId: period.id,
      status: { notIn: [PayrollStatus.VOIDED, PayrollStatus.REVERSED] },
    };

    if (actor.role === Role.EMPLOYEE) {
      lineWhere.employee = { userId: actor.id };
    } else if (actor.role === Role.BRANCH_MANAGER) {
      if (!actor.homeBranchId) {
        throw new ForbiddenException(
          'Branch Manager is not assigned to a home branch.',
        );
      }
      lineWhere.employee = { homeBranchId: actor.homeBranchId };
    } else if (requestedBranchId) {
      lineWhere.employee = { homeBranchId: requestedBranchId };
    }

    const lines = await this.prisma.payroll.findMany({
      where: lineWhere,
      orderBy: { employee: { employeeCode: 'asc' } },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            homeBranch: {
              select: {
                id: true,
                code: true,
                name: true,
                region: true,
                geographicalClass: true,
              },
            },
          },
        },
        items: true,
        deductions: true,
      },
    });

    const formattedLines = lines.map((line) => ({
      id: line.id,
      employeeId: line.employeeId,
      employeeCode: line.employee.employeeCode,
      employeeName: `${line.employee.firstName} ${line.employee.lastName}`,
      branch: line.employee.homeBranch,
      grossPay: line.grossPay.toString(),
      totalDeductions: line.totalDeductions.toString(),
      totalEmployerContrib: line.totalEmployerContrib.toString(),
      netPay: line.netPay.toString(),
      status: line.status,
      warnings: Array.isArray(line.warnings) ? (line.warnings as string[]) : [],
      items: line.items.map((item) => ({
        code: item.code,
        description: item.description,
        amount: item.amount.toString(),
        isTaxable: item.isTaxable,
      })),
      deductions: line.deductions.map((d) => ({
        code: d.code,
        description: d.description,
        employeeAmount: d.employeeAmount.toString(),
        employerAmount: d.employerAmount.toString(),
      })),
    }));

    return {
      run: {
        id: period.id,
        code: period.code,
        frequency: period.frequency,
        startDate: period.startDate,
        endDate: period.endDate,
        payDate: period.payDate,
        status: period.status,
        branch: period.branch,
        preparedBy: period.preparedBy,
        approvedBy: period.approvedBy,
        approvedAt: period.approvedAt,
      },
      lines: formattedLines,
    };
  }

  /**
   * Evaluates a staff member's effective daily rate against versioned DOLE regional
   * minimum wage tables (e.g., Region VII Wage Order ROVII-27) as of targetDate.
   */
  private async evaluateWageAndNetWarnings(
    employeeId: string,
    region: string,
    geoClass: string,
    netPay: Prisma.Decimal,
    targetDate: Date,
  ): Promise<string[]> {
    const warnings: string[] = [];

    const [salary, wageRates] = await Promise.all([
      this.prisma.salaryHistory.findFirst({
        where: {
          employeeId,
          effectiveDate: { lte: targetDate },
          OR: [{ endDate: null }, { endDate: { gte: targetDate } }],
        },
        orderBy: { effectiveDate: 'desc' },
      }),
      this.prisma.minimumWageRate.findMany({
        where: {
          geographicalClass: geoClass,
          wageOrder: { region },
        },
        include: { wageOrder: { select: { reference: true, region: true } } },
      }),
    ]);

    if (salary && wageRates.length > 0) {
      try {
        const activeRate = getActiveRate(
          wageRates.map((r) => ({
            type: 'MIN_WAGE',
            region: r.wageOrder.region,
            effectiveDate: r.effectiveDate,
            dailyMinimumWage: r.dailyMinimumWage,
            wageOrderRef: r.wageOrder.reference,
          })),
          'MIN_WAGE',
          region,
          targetDate,
        );

        const dailyRate =
          salary.salaryType === 'DAILY'
            ? toDecimal(salary.rate.toString())
            : salary.salaryType === 'HOURLY'
              ? toDecimal(salary.rate.toString()).times(8)
              : toDecimal(salary.rate.toString()).dividedBy(22);

        const minWage = toDecimal(activeRate.dailyMinimumWage.toString());
        if (dailyRate.lessThan(minWage)) {
          warnings.push(
            `BELOW_MINIMUM_WAGE: Effective daily rate (₱${roundCentavos(dailyRate).toFixed(2)}) is below ${activeRate.wageOrderRef} (${region} ${geoClass}: ₱${minWage.toFixed(2)}/day).`,
          );
        }
      } catch {
        // No active wage rate for this date; skip warning
      }
    }

    if (toDecimal(netPay.toString()).lessThan(0)) {
      warnings.push(
        `NEGATIVE_NET_PAY: Computed net pay (₱${roundCentavos(netPay.toString()).toFixed(2)}) is below zero.`,
      );
    }

    return warnings;
  }

  /**
   * POST /api/payroll-runs/:runId/submit
   * Transitions DRAFT -> PENDING_APPROVAL, evaluates server-side DOLE regional
   * wage warnings on every line, snapshots inputs, and records preparedById.
   */
  async submitRun(actor: AuthenticatedUser, runId: string) {
    const period = await this.prisma.payrollPeriod.findUnique({
      where: { id: runId },
      include: {
        payrolls: {
          where: {
            status: { notIn: [PayrollStatus.VOIDED, PayrollStatus.REVERSED] },
          },
          include: {
            employee: {
              include: { homeBranch: true },
            },
          },
        },
      },
    });

    if (!period) {
      throw new NotFoundException('Payroll run not found.');
    }

    if (period.status !== PayrollStatus.DRAFT) {
      throw new ConflictException(
        `Cannot submit payroll run in status "${period.status}". Only DRAFT runs can be submitted.`,
      );
    }

    if (period.payrolls.length === 0) {
      throw new BadRequestException(
        'Cannot submit an empty payroll run with zero employee lines.',
      );
    }

    const lineWarnings = new Map<string, string[]>();
    for (const line of period.payrolls) {
      const warnings = await this.evaluateWageAndNetWarnings(
        line.employeeId,
        line.employee.homeBranch.region,
        line.employee.homeBranch.geographicalClass,
        line.netPay,
        period.payDate,
      );
      lineWarnings.set(line.id, warnings);
    }

    const updatedPeriod = await this.prisma.$transaction(async (tx) => {
      for (const [payrollId, warnings] of lineWarnings.entries()) {
        await tx.payroll.update({
          where: { id: payrollId },
          data: {
            status: PayrollStatus.PENDING_APPROVAL,
            warnings,
          },
        });
      }

      return tx.payrollPeriod.update({
        where: { id: period.id },
        data: {
          status: PayrollStatus.PENDING_APPROVAL,
          preparedById: actor.id,
        },
      });
    });

    await this.auditService.log({
      userId: actor.id,
      action: 'PAYROLL_RUN_SUBMITTED',
      entityType: 'PayrollPeriod',
      entityId: period.id,
      oldValue: { status: PayrollStatus.DRAFT },
      newValue: {
        status: PayrollStatus.PENDING_APPROVAL,
        preparedById: actor.id,
        lineCount: period.payrolls.length,
      },
    });

    return {
      runId: updatedPeriod.id,
      status: updatedPeriod.status,
      preparedById: updatedPeriod.preparedById,
      lineCount: period.payrolls.length,
      warningsCount: Array.from(lineWarnings.values()).reduce(
        (acc, w) => acc + w.length,
        0,
      ),
    };
  }

  /**
   * POST /api/payroll-runs/:runId/approve
   * Enforces:
   * - Admin (OWNER) or Accountant role (2-role small business mode allows Admin directly)
   * - Maker-Checker separation when approved by an ACCOUNTANT
   * - Locks run + lines inside an ACID transaction
   * - Posts balanced double-entry Journal Entries (rolls back if debits !== credits)
   * - Generates immutable Payslip records
   */
  async approveRun(actor: AuthenticatedUser, runId: string) {
    if (actor.role !== Role.OWNER && actor.role !== Role.ACCOUNTANT) {
      throw new ForbiddenException(
        'Only an Admin may approve and lock a payroll run.',
      );
    }

    const period = await this.prisma.payrollPeriod.findUnique({
      where: { id: runId },
      include: {
        payrolls: {
          where: {
            status: { notIn: [PayrollStatus.VOIDED, PayrollStatus.REVERSED] },
          },
          include: {
            employee: {
              select: {
                id: true,
                employeeCode: true,
                firstName: true,
                lastName: true,
              },
            },
            items: true,
            deductions: true,
          },
        },
      },
    });

    if (!period) {
      throw new NotFoundException('Payroll run not found.');
    }

    const canApproveDirectly =
      actor.role === Role.OWNER && period.status === PayrollStatus.DRAFT;

    if (
      period.status !== PayrollStatus.PENDING_APPROVAL &&
      !canApproveDirectly
    ) {
      throw new ConflictException(
        `Payroll run must be PENDING_APPROVAL before approval (current status: "${period.status}").`,
      );
    }

    if (
      actor.role === Role.ACCOUNTANT &&
      period.preparedById &&
      period.preparedById === actor.id
    ) {
      throw new ForbiddenException(
        'Maker-checker violation: you cannot approve a payroll run that you prepared.',
      );
    }

    const approvedAt = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      const journalResults = [];

      for (const line of period.payrolls) {
        const sssDed = line.deductions.find((d) => d.code === 'SSS');
        const phDed = line.deductions.find((d) => d.code === 'PHILHEALTH');
        const pagIbigDed = line.deductions.find((d) => d.code === 'PAGIBIG');
        const taxDed = line.deductions.find((d) => d.code === 'WITHHOLDING_TAX');
        const otherDeds = line.deductions.filter(
          (d) =>
            !['SSS', 'PHILHEALTH', 'PAGIBIG', 'WITHHOLDING_TAX'].includes(
              d.code,
            ),
        );

        const otherTotal = otherDeds.reduce(
          (sum, d) => sum.plus(toDecimal(d.employeeAmount.toString())),
          toDecimal(0),
        );

        const journalLines: JournalEntryLineInput[] = [
          {
            accountCode: '5010',
            accountName: 'Salaries Expense',
            debit: line.grossPay.toString(),
            credit: '0',
          },
          {
            accountCode: '5050',
            accountName: 'Employer Contributions Expense',
            debit: line.totalEmployerContrib.toString(),
            credit: '0',
          },
          {
            accountCode: '2020',
            accountName: 'SSS Payable',
            debit: '0',
            credit: sssDed
              ? toDecimal(sssDed.employeeAmount.toString())
                  .plus(sssDed.employerAmount.toString())
                  .toFixed(2)
              : '0',
          },
          {
            accountCode: '2030',
            accountName: 'PhilHealth Payable',
            debit: '0',
            credit: phDed
              ? toDecimal(phDed.employeeAmount.toString())
                  .plus(phDed.employerAmount.toString())
                  .toFixed(2)
              : '0',
          },
          {
            accountCode: '2040',
            accountName: 'Pag-IBIG Payable',
            debit: '0',
            credit: pagIbigDed
              ? toDecimal(pagIbigDed.employeeAmount.toString())
                  .plus(pagIbigDed.employerAmount.toString())
                  .toFixed(2)
              : '0',
          },
          {
            accountCode: '2050',
            accountName: 'Withholding Tax Payable',
            debit: '0',
            credit: taxDed ? taxDed.employeeAmount.toString() : '0',
          },
          {
            accountCode: '2060',
            accountName: 'Other Deductions Payable',
            debit: '0',
            credit: otherTotal.toFixed(2),
          },
          {
            accountCode: '2010',
            accountName: 'Salaries Payable',
            debit: '0',
            credit: line.netPay.toString(),
          },
        ];

        const postedJournal =
          await this.accountingService.postBalancedPayrollJournalEntry(tx, {
            payrollId: line.id,
            referenceNo: `JE-${period.code}-${line.employee.employeeCode}`,
            entryDate: period.payDate,
            description: `Payroll accrual for ${line.employee.employeeCode} (${period.code})`,
            lines: journalLines,
          });
        journalResults.push(postedJournal);

        await tx.payroll.update({
          where: { id: line.id },
          data: {
            status: PayrollStatus.APPROVED,
            finalizedAt: approvedAt,
          },
        });

        await tx.payslip.upsert({
          where: { payrollId: line.id },
          update: {},
          create: {
            payrollId: line.id,
            referenceNo: `PS-${period.code}-${line.employee.employeeCode}`,
            payloadJson: {
              periodCode: period.code,
              payDate: period.payDate.toISOString(),
              employeeCode: line.employee.employeeCode,
              employeeName: `${line.employee.firstName} ${line.employee.lastName}`,
              grossPay: line.grossPay.toString(),
              totalDeductions: line.totalDeductions.toString(),
              netPay: line.netPay.toString(),
              items: line.items.map((i) => ({
                code: i.code,
                description: i.description,
                amount: i.amount.toString(),
              })),
              deductions: line.deductions.map((d) => ({
                code: d.code,
                description: d.description,
                employeeAmount: d.employeeAmount.toString(),
              })),
            },
          },
        });
      }

      const lockedPeriod = await tx.payrollPeriod.update({
        where: { id: period.id },
        data: {
          status: PayrollStatus.APPROVED,
          approvedById: actor.id,
          approvedAt,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: 'PAYROLL_RUN_APPROVED_AND_LOCKED',
          entityType: 'PayrollPeriod',
          entityId: period.id,
          oldValue: { status: PayrollStatus.PENDING_APPROVAL },
          newValue: {
            status: PayrollStatus.APPROVED,
            approvedById: actor.id,
            journalEntriesPosted: journalResults.length,
          },
        },
      });

      return { lockedPeriod, journalCount: journalResults.length };
    });

    return {
      runId: result.lockedPeriod.id,
      status: result.lockedPeriod.status,
      approvedById: result.lockedPeriod.approvedById,
      approvedAt: result.lockedPeriod.approvedAt,
      journalEntriesPosted: result.journalCount,
    };
  }
}
