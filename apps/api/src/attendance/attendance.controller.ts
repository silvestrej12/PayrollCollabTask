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
import { Roles } from '../common/decorators/roles.decorator';
import { ALL_STAFF_ROLES, Role } from '../common/enums/role.enum';
import { BranchScopeGuard } from '../common/guards/branch-scope.guard';
import { AuthenticatedUser, RolesGuard } from '../common/guards/roles.guard';
import { AttendanceService } from './attendance.service';
import {
  ClockActionDto,
  CreateAttendanceCorrectionDto,
  ReviewAttendanceCorrectionDto,
} from './dto/attendance.dto';

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@Controller('attendance')
@UseGuards(RolesGuard, BranchScopeGuard)
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  private requireUser(req: AuthenticatedRequest): AuthenticatedUser {
    if (!req.user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return req.user;
  }

  @Post('clock-in')
  @Roles(...ALL_STAFF_ROLES)
  clockIn(@Req() req: AuthenticatedRequest, @Body() dto: ClockActionDto) {
    const user = this.requireUser(req);
    return this.attendanceService.clockIn(user.id, dto, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Post('clock-out')
  @Roles(...ALL_STAFF_ROLES)
  clockOut(@Req() req: AuthenticatedRequest, @Body() dto: ClockActionDto) {
    const user = this.requireUser(req);
    return this.attendanceService.clockOut(user.id, dto, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Get('me')
  @Roles(...ALL_STAFF_ROLES)
  getMyAttendance(@Req() req: AuthenticatedRequest) {
    const user = this.requireUser(req);
    return this.attendanceService.getMyAttendance(user.id);
  }

  @Post('corrections')
  @Roles(...ALL_STAFF_ROLES)
  submitCorrection(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateAttendanceCorrectionDto,
  ) {
    const user = this.requireUser(req);
    return this.attendanceService.submitCorrectionRequest(user.id, dto);
  }

  @Post('corrections/:id/review')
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
