import {
  Body,
  Controller,
  Get,
  Param,
  Post,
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
  ClockActionDto,
  CreateAttendanceCorrectionDto,
  QuickClockDto,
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
   * Fast shared-device / kiosk punch-in & punch-out using employeeCode + PIN or Password.
   */
  @Post('quick-clock')
  quickClock(@Req() req: Request, @Body() dto: QuickClockDto) {
    return this.attendanceService.quickClock(dto, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Post('clock-in')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(...ALL_STAFF_ROLES)
  clockIn(@Req() req: AuthenticatedRequest, @Body() dto: ClockActionDto) {
    const user = this.requireUser(req);
    return this.attendanceService.clockIn(user.id, dto, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Post('clock-out')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(...ALL_STAFF_ROLES)
  clockOut(@Req() req: AuthenticatedRequest, @Body() dto: ClockActionDto) {
    const user = this.requireUser(req);
    return this.attendanceService.clockOut(user.id, dto, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Get('me')
  @UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
  @Roles(...ALL_STAFF_ROLES)
  getMyAttendance(@Req() req: AuthenticatedRequest) {
    const user = this.requireUser(req);
    return this.attendanceService.getMyAttendance(user.id);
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
}
