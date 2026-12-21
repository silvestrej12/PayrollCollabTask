import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { ALL_STAFF_ROLES, Role } from '../common/enums/role.enum';
import { BranchScopeGuard } from '../common/guards/branch-scope.guard';
import { AuthenticatedUser, RolesGuard } from '../common/guards/roles.guard';
import { AttendanceService } from './attendance.service';
import {
  AdminAttendanceRecordsQueryDto,
  AdminOverrideAttendanceDto,
  ApproveAttendanceRecordDto,
  ClockActionDto,
  CreateAttendanceCorrectionDto,
  ExceptionReportQueryDto,
  GenerateAttendanceQrDto,
  QrScanAttendanceDto,
  QuickClockDto,
  RegisterDeviceDto,
  ReopenAttendancePeriodDto,
  ReviewAttendanceCorrectionDto,
} from './dto/attendance.dto';

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  private requireUser(req: AuthenticatedRequest): AuthenticatedUser {
    if (!req.user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return req.user;
  }

  /**
   * Public kiosk endpoint for the landing screen to display a rotating, single-use
   * HMAC-signed Attendance QR (`PAYLO-ATT:...`). Scanning still requires mobile JWT auth.
   */
  @Post('kiosk-qr')
  generateKioskQr(@Body() dto: GenerateAttendanceQrDto) {
    return this.attendanceService.generateAttendanceQrToken(dto);
  }

  /**
   * Lightweight status poll so the landing screen rotates immediately after a scan.
   */
  @Get('kiosk-qr/:tokenId')
  getKioskQrStatus(@Param('tokenId') tokenId: string) {
    return this.attendanceService.getAttendanceQrTokenStatus(tokenId);
  }

  /**
   * Generate a short-lived rotating signed QR code for explicit Time In / Time Out.
   */
  @Post('qr-token')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(...ALL_STAFF_ROLES)
  generateQrToken(
    @Req() req: AuthenticatedRequest,
    @Body() dto: GenerateAttendanceQrDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.generateAttendanceQrToken(dto, user);
  }

  /**
   * Explicit QR Time In / Time Out endpoint.
   * First valid scan of the day = TIME IN; next valid scan = TIME OUT.
   */
  @Post('qr-scan')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(...ALL_STAFF_ROLES)
  scanQr(
    @Req() req: AuthenticatedRequest,
    @Body() dto: QrScanAttendanceDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.scanAttendanceQr(user.id, dto, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  /**
   * Register the current staff member's device for optional device-binding validation.
   */
  @Post('devices')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ALL_STAFF_ROLES)
  registerDevice(
    @Req() req: AuthenticatedRequest,
    @Body() dto: RegisterDeviceDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.registerDevice(user.id, dto);
  }

  /**
   * Trigger missing time-out auto-close job (for scheduled cron or HR manual run).
   */
  @Post('auto-close-missing')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.OWNER, Role.PAYROLL_OFFICER, Role.BRANCH_MANAGER)
  autoCloseMissing() {
    return this.attendanceService.autoCloseMissingTimeOuts();
  }

  /**
   * Deprecated non-QR endpoints — blocked so time in/out happen exclusively via QR scan.
   */
  @Post('quick-clock')
  quickClock(@Body() _dto: QuickClockDto) {
    return this.attendanceService.rejectNonQrPunch();
  }

  @Post('clock-in')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(...ALL_STAFF_ROLES)
  clockIn(@Body() _dto: ClockActionDto) {
    return this.attendanceService.rejectNonQrPunch();
  }

  @Post('clock-out')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(...ALL_STAFF_ROLES)
  clockOut(@Body() _dto: ClockActionDto) {
    return this.attendanceService.rejectNonQrPunch();
  }

  @Get('me')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(...ALL_STAFF_ROLES)
  getMyAttendance(@Req() req: AuthenticatedRequest) {
    const user = this.requireUser(req);
    return this.attendanceService.getMyAttendance(user.id);
  }

  @Get('notifications')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ALL_STAFF_ROLES)
  getMyNotifications(@Req() req: AuthenticatedRequest) {
    const user = this.requireUser(req);
    return this.attendanceService.getMyNotifications(user.id);
  }

  @Post('notifications/:id/read')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ALL_STAFF_ROLES)
  markNotificationRead(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.markNotificationRead(user.id, id);
  }

  @Post('corrections')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(...ALL_STAFF_ROLES)
  submitCorrection(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateAttendanceCorrectionDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.submitCorrectionRequest(user.id, dto);
  }

  @Post('corrections/:id/review')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(Role.OWNER, Role.BRANCH_MANAGER)
  reviewCorrection(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: ReviewAttendanceCorrectionDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.reviewCorrectionRequest(user, id, dto);
  }

  @Post('records/:id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(Role.OWNER, Role.BRANCH_MANAGER)
  approveRecord(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: ApproveAttendanceRecordDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.approveAttendanceRecord(user, id, dto);
  }

  /**
   * Admin: list active staff and their live today Time In / Time Out status.
   */
  @Get('admin/active-staff')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(Role.OWNER, Role.PAYROLL_OFFICER, Role.BRANCH_MANAGER, Role.ACCOUNTANT)
  getAdminActiveStaff(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId?: string,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.getAdminActiveStaff(user, branchId);
  }

  /**
   * Admin: inspect Time In / Time Out records across staff.
   */
  @Get('admin/records')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(Role.OWNER, Role.PAYROLL_OFFICER, Role.BRANCH_MANAGER, Role.ACCOUNTANT)
  getAdminRecords(
    @Req() req: AuthenticatedRequest,
    @Query() query: AdminAttendanceRecordsQueryDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.getAdminAttendanceRecords(user, query);
  }

  /**
   * Admin: list correction requests for review.
   */
  @Get('admin/corrections')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(Role.OWNER, Role.PAYROLL_OFFICER, Role.BRANCH_MANAGER, Role.ACCOUNTANT)
  getAdminCorrections(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: string,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.getAdminCorrections(user, status);
  }

  /**
   * Admin: list payroll periods and their attendance lock state.
   */
  @Get('admin/periods')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.OWNER, Role.PAYROLL_OFFICER, Role.BRANCH_MANAGER, Role.ACCOUNTANT)
  getAdminPeriods(@Req() req: AuthenticatedRequest) {
    const user = this.requireUser(req);
    return this.attendanceService.getAdminPayrollPeriods(user);
  }

  /**
   * Admin: manipulate/override a specific staff member's Time In / Time Out for testing or adjustments.
   */
  @Post('admin/records/override')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(Role.OWNER, Role.PAYROLL_OFFICER, Role.BRANCH_MANAGER)
  adminOverrideAttendance(
    @Req() req: AuthenticatedRequest,
    @Body() dto: AdminOverrideAttendanceDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.adminOverrideAttendanceTime(user, dto);
  }

  /**
   * Daily / Weekly Attendance Exception Report for HR & Supervisors.
   */
  @Get('exceptions')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(Role.OWNER, Role.PAYROLL_OFFICER, Role.BRANCH_MANAGER, Role.ACCOUNTANT)
  getExceptionReport(
    @Req() req: AuthenticatedRequest,
    @Query() query: ExceptionReportQueryDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.getExceptionReport(user, query);
  }

  /**
   * Lock attendance totals at payroll cutoff.
   */
  @Post('periods/:periodId/lock')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.OWNER, Role.PAYROLL_OFFICER, Role.ACCOUNTANT)
  lockPeriod(
    @Req() req: AuthenticatedRequest,
    @Param('periodId') periodId: string,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.lockAttendancePeriod(user, periodId);
  }

  /**
   * Reopen a locked attendance period with an audit log entry.
   */
  @Post('periods/:periodId/reopen')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.OWNER, Role.PAYROLL_OFFICER)
  reopenPeriod(
    @Req() req: AuthenticatedRequest,
    @Param('periodId') periodId: string,
    @Body() dto: ReopenAttendancePeriodDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.reopenAttendancePeriod(user, periodId, dto);
  }
}
