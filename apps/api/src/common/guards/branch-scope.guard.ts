import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Role } from '../enums/role.enum';
import { AuthenticatedUser } from './roles.guard';

interface BranchScopedRequest {
  user?: AuthenticatedUser;
  params?: Record<string, string | undefined>;
  query?: Record<string, string | undefined>;
  body?: Record<string, unknown>;
}

/**
 * Enforces multi-branch isolation for BRANCH_MANAGER:
 * A Branch Manager may only access resources belonging to their own homeBranchId.
 */
@Injectable()
export class BranchScopeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<BranchScopedRequest>();
    const user = request.user;

    if (!user) {
      return false;
    }

    if (user.role !== Role.BRANCH_MANAGER) {
      return true;
    }

    if (!user.homeBranchId) {
      throw new ForbiddenException(
        'Branch Manager account is not assigned to a home branch.',
      );
    }

    const targetBranchId =
      request.params?.branchId ??
      request.query?.branchId ??
      (typeof request.body?.branchId === 'string'
        ? request.body.branchId
        : undefined);

    if (targetBranchId && targetBranchId !== user.homeBranchId) {
      throw new ForbiddenException(
        'Branch Managers are strictly scoped to their assigned home branch.',
      );
    }

    return true;
  }
}
