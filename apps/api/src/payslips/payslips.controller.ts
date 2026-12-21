import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { ALL_STAFF_ROLES } from '../common/enums/role.enum';
import { AuthenticatedUser, RolesGuard } from '../common/guards/roles.guard';
import { PayslipsService } from './payslips.service';

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@Controller('employees/me/payslips')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PayslipsController {
  constructor(private readonly payslipsService: PayslipsService) {}

  private requireUser(req: AuthenticatedRequest): AuthenticatedUser {
    if (!req.user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return req.user;
  }

  @Get()
  @Roles(...ALL_STAFF_ROLES)
  getMyPayslips(@Req() req: AuthenticatedRequest) {
    return this.payslipsService.getMyPayslips(this.requireUser(req).id);
  }

  @Get(':payslipId/download')
  @Roles(...ALL_STAFF_ROLES)
  downloadMyPayslip(
    @Req() req: AuthenticatedRequest,
    @Param('payslipId') payslipId: string,
    @Query('expires') expires: string,
    @Query('sig') sig: string,
  ) {
    return this.payslipsService.downloadMyPayslip(
      this.requireUser(req).id,
      payslipId,
      expires,
      sig,
    );
  }
}
