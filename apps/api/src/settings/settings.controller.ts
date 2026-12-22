import {
  Body,
  Controller,
  Get,
  Patch,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { ALL_STAFF_ROLES, Role } from '../common/enums/role.enum';
import { AuthenticatedUser, RolesGuard } from '../common/guards/roles.guard';
import {
  UpdateAttendanceSettingsDto,
  UpdatePayrollSettingsDto,
} from './dto/settings.dto';
import { SettingsService } from './settings.service';

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@Controller('settings')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('attendance')
  @Roles(...ALL_STAFF_ROLES)
  getAttendanceSettings() {
    return this.settingsService.getAttendancePolicy();
  }

  @Patch('attendance')
  @Roles(Role.OWNER, Role.ACCOUNTANT, Role.PAYROLL_OFFICER)
  updateAttendanceSettings(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateAttendanceSettingsDto,
  ) {
    if (!req.user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.settingsService.updateAttendancePolicy(req.user.id, dto);
  }

  @Get('payroll')
  @Roles(...ALL_STAFF_ROLES)
  getPayrollSettings() {
    return this.settingsService.getPayrollSettings();
  }

  @Patch('payroll')
  @Roles(Role.OWNER, Role.ACCOUNTANT, Role.PAYROLL_OFFICER)
  updatePayrollSettings(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdatePayrollSettingsDto,
  ) {
    if (!req.user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.settingsService.updatePayrollSettings(req.user.id, dto);
  }
}
