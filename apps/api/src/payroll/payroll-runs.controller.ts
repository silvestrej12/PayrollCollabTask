import {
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
import { PayrollRunsService } from './payroll-runs.service';

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@Controller('payroll-runs')
@UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
export class PayrollRunsController {
  constructor(private readonly payrollRunsService: PayrollRunsService) {}

  private requireUser(req: AuthenticatedRequest): AuthenticatedUser {
    if (!req.user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return req.user;
  }

  @Get()
  @Roles(...ALL_STAFF_ROLES)
  listRuns(@Req() req: AuthenticatedRequest) {
    return this.payrollRunsService.listRuns(this.requireUser(req));
  }

  @Get(':runId')
  @Roles(...ALL_STAFF_ROLES)
  getRunById(
    @Req() req: AuthenticatedRequest,
    @Param('runId') runId: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.payrollRunsService.getRunById(
      this.requireUser(req),
      runId,
      branchId,
    );
  }

  @Post(':runId/submit')
  @Roles(Role.PAYROLL_OFFICER, Role.OWNER)
  submitRun(
    @Req() req: AuthenticatedRequest,
    @Param('runId') runId: string,
  ) {
    return this.payrollRunsService.submitRun(this.requireUser(req), runId);
  }

  @Post(':runId/approve')
  @Roles(Role.OWNER, Role.ACCOUNTANT)
  approveRun(
    @Req() req: AuthenticatedRequest,
    @Param('runId') runId: string,
  ) {
    return this.payrollRunsService.approveRun(this.requireUser(req), runId);
  }
}
