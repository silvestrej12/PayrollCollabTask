import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { Role } from '../../common/enums/role.enum';
import { AuthenticatedUser } from '../../common/guards/roles.guard';
import { verifyJwt } from '../crypto.util';

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing Bearer authorization token.');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const secret = process.env.JWT_SECRET ?? 'dev-only-change-jwt-secret';

    try {
      const payload = verifyJwt(token, secret);
      request.user = {
        id: payload.sub,
        email: payload.email,
        role: payload.role as Role,
        homeBranchId: payload.homeBranchId,
        employeeId: payload.employeeId,
      };
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired session token.');
    }
  }
}
