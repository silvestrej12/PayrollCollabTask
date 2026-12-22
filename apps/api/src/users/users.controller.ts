import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { BranchScopeGuard } from '../common/guards/branch-scope.guard';
import { AuthenticatedUser, RolesGuard } from '../common/guards/roles.guard';
import { CreateStaffAccountDto } from './dto/users.dto';
import { UsersService } from './users.service';

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard, BranchScopeGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  private requireUser(req: AuthenticatedRequest): AuthenticatedUser {
    if (!req.user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return req.user;
  }

  @Post()
  @Roles(Role.OWNER)
  createStaffAccount(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateStaffAccountDto,
  ) {
    return this.usersService.createStaffAccount(this.requireUser(req), dto);
  }

  @Get()
  @Roles(
    Role.OWNER,
    Role.ACCOUNTANT,
    Role.PAYROLL_OFFICER,
    Role.BRANCH_MANAGER,
  )
  listStaffAccounts(@Req() req: AuthenticatedRequest) {
    return this.usersService.listStaffAccounts(this.requireUser(req));
  }

  @Post(':id/approve-registration')
  @Roles(Role.OWNER, Role.BRANCH_MANAGER, Role.PAYROLL_OFFICER)
  approveRegistration(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body?: { remarks?: string },
  ) {
    return this.usersService.approveRegistration(
      this.requireUser(req),
      id,
      body?.remarks,
    );
  }

  @Post(':id/reject-registration')
  @Roles(Role.OWNER, Role.BRANCH_MANAGER, Role.PAYROLL_OFFICER)
  rejectRegistration(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body?: { remarks?: string },
  ) {
    return this.usersService.rejectRegistration(
      this.requireUser(req),
      id,
      body?.remarks,
    );
  }

  @Delete(':id')
  @Roles(Role.OWNER, Role.PAYROLL_OFFICER)
  deleteAccount(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.usersService.deleteAccount(this.requireUser(req), id);
  }

  @Patch(':id/deactivate')
  @Roles(Role.OWNER)
  deactivateAccount(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.usersService.deactivateAccount(this.requireUser(req), id);
  }
}
