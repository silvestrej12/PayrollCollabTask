import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PayrollStatus } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

const SIGNED_URL_TTL_SECONDS = 15 * 60; // 15 minutes

@Injectable()
export class PayslipsService {
  constructor(private readonly prisma: PrismaService) {}

  private getSigningSecret(): string {
    return process.env.JWT_SECRET ?? 'dev-only-change-jwt-secret';
  }

  private signDownloadParams(
    payslipId: string,
    userId: string,
    expiresEpochSec: number,
  ): string {
    return createHmac('sha256', this.getSigningSecret())
      .update(`${payslipId}:${userId}:${expiresEpochSec}`)
      .digest('hex');
  }

  /**
   * GET /api/employees/me/payslips
   * Returns ONLY APPROVED / FINALIZED payslips belonging to the authenticated staff member,
   * each paired with a short-lived HMAC-signed download URL.
   */
  async getMyPayslips(userId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { userId },
      select: { id: true, employeeCode: true, firstName: true, lastName: true },
    });

    if (!employee) {
      throw new NotFoundException(
        'No linked employee profile found for this account.',
      );
    }

    const payslips = await this.prisma.payslip.findMany({
      where: {
        payroll: {
          employeeId: employee.id,
          status: { in: [PayrollStatus.APPROVED, PayrollStatus.FINALIZED] },
        },
      },
      orderBy: { generatedAt: 'desc' },
      include: {
        payroll: {
          include: {
            payrollPeriod: {
              select: {
                id: true,
                code: true,
                startDate: true,
                endDate: true,
                payDate: true,
                status: true,
              },
            },
          },
        },
      },
    });

    const expires = Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS;

    return {
      employee: {
        employeeCode: employee.employeeCode,
        name: `${employee.firstName} ${employee.lastName}`,
      },
      payslips: payslips.map((ps) => {
        const sig = this.signDownloadParams(ps.id, userId, expires);
        return {
          id: ps.id,
          referenceNo: ps.referenceNo,
          generatedAt: ps.generatedAt,
          period: ps.payroll.payrollPeriod,
          grossPay: ps.payroll.grossPay.toString(),
          totalDeductions: ps.payroll.totalDeductions.toString(),
          netPay: ps.payroll.netPay.toString(),
          status: ps.payroll.status,
          downloadUrl: `/api/employees/me/payslips/${ps.id}/download?expires=${expires}&sig=${sig}`,
          downloadExpiresAt: new Date(expires * 1000).toISOString(),
        };
      }),
    };
  }

  /**
   * Verifies the HMAC-signed download URL and ownership before returning the payslip document payload.
   */
  async downloadMyPayslip(
    userId: string,
    payslipId: string,
    expiresStr: string,
    sig: string,
  ) {
    const expires = Number(expiresStr);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(expires) || expires < nowSec) {
      throw new UnauthorizedException('Signed payslip URL has expired.');
    }

    const expectedSig = this.signDownloadParams(payslipId, userId, expires);
    const providedBuf = Buffer.from(sig ?? '');
    const expectedBuf = Buffer.from(expectedSig);
    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new ForbiddenException('Invalid signed payslip URL signature.');
    }

    const payslip = await this.prisma.payslip.findUnique({
      where: { id: payslipId },
      include: {
        payroll: {
          include: {
            employee: { select: { userId: true } },
          },
        },
      },
    });

    if (!payslip) {
      throw new NotFoundException('Payslip not found.');
    }

    if (payslip.payroll.employee.userId !== userId) {
      throw new ForbiddenException('You can only download your own payslips.');
    }

    if (
      payslip.payroll.status !== PayrollStatus.APPROVED &&
      payslip.payroll.status !== PayrollStatus.FINALIZED
    ) {
      throw new ForbiddenException(
        'Only approved or finalized payslips may be downloaded.',
      );
    }

    return {
      referenceNo: payslip.referenceNo,
      generatedAt: payslip.generatedAt,
      document: payslip.payloadJson,
    };
  }
}
