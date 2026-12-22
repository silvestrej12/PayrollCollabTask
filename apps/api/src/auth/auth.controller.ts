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
import { AuthenticatedUser } from '../common/guards/roles.guard';
import { AuthService } from './auth.service';
import {
  AdminPinLoginDto,
  ConfirmTotpDto,
  CreateQrChallengeDto,
  LoginDto,
  PinLoginDto,
  RegisterMobileAccountDto,
  SetClockPinDto,
} from './dto/auth.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private requireUser(req: AuthenticatedRequest): AuthenticatedUser {
    if (!req.user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return req.user;
  }

  /**
   * Mobile Self-Registration: creates a PENDING staff account that requires Admin approval.
   */
  @Post('register')
  register(@Body() dto: RegisterMobileAccountDto) {
    return this.authService.registerMobileAccount(dto);
  }

  /**
   * Sign-In (authentication only — decoupled from attendance).
   * Accepts Mobile Authenticator QR payload or Email + Password (+ optional 6-digit TOTP).
   */
  @Post('login')
  login(@Req() req: Request, @Body() dto: LoginDto) {
    return this.authService.login(dto, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  /**
   * Passwordless Web Sign-In with Employee Code + 6-digit Refreshing PIN (authentication only).
   */
  @Post('pin-login')
  pinLogin(@Req() req: Request, @Body() dto: PinLoginDto) {
    return this.authService.pinLogin(dto, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  /**
   * Web Admin Console Sign-In using Admin Code (e.g., ADM-001) + static 6-digit PIN (e.g., 102030).
   * Restricted to administrative / supervisor roles; decoupled from attendance.
   */
  @Post('admin-pin-login')
  adminPinLogin(@Body() dto: AdminPinLoginDto) {
    return this.authService.adminPinLogin(dto);
  }

  /**
   * Website creates a 60-second random QR login challenge to display on screen.
   */
  @Post('qr-challenge')
  createQrChallenge(@Body() dto: CreateQrChallengeDto) {
    return this.authService.createQrChallenge(dto);
  }

  /**
   * Website polls this endpoint until the mobile app scans & approves the QR.
   */
  @Get('qr-challenge/:challengeId')
  pollQrChallenge(@Param('challengeId') challengeId: string) {
    return this.authService.pollQrChallenge(challengeId);
  }

  /**
   * Signed-in Mobile App scans the Website Login QR and approves authentication only.
   */
  @Post('qr-challenge/:challengeId/approve')
  @UseGuards(JwtAuthGuard)
  approveQrChallenge(
    @Req() req: AuthenticatedRequest,
    @Param('challengeId') challengeId: string,
  ) {
    return this.authService.approveQrChallenge(
      this.requireUser(req).id,
      challengeId,
      {
        ip: req.ip,
        userAgent: req.get('user-agent'),
      },
    );
  }

  /**
   * Log-Out (decoupled from attendance — never creates or modifies attendance records).
   */
  @Post('logout')
  @UseGuards(JwtAuthGuard)
  logout(@Req() req: AuthenticatedRequest) {
    const user = this.requireUser(req);
    return this.authService.logout(user.id, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getMe(@Req() req: AuthenticatedRequest) {
    return this.authService.getMe(this.requireUser(req).id);
  }

  /**
   * Mobile Companion App fetches the signed-in account's unique per-account TOTP secret
   * so its 6-digit refreshing OTP always matches what the website verifies.
   */
  @Get('mobile-profile')
  @UseGuards(JwtAuthGuard)
  getMobileProfile(@Req() req: AuthenticatedRequest) {
    return this.authService.getMobileProfile(this.requireUser(req).id);
  }

  @Post('totp/enroll')
  @UseGuards(JwtAuthGuard)
  enrollTotp(@Req() req: AuthenticatedRequest) {
    return this.authService.enrollTotp(this.requireUser(req).id);
  }

  @Post('totp/confirm')
  @UseGuards(JwtAuthGuard)
  confirmTotp(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ConfirmTotpDto,
  ) {
    return this.authService.confirmTotp(this.requireUser(req).id, dto);
  }

  @Post('pin')
  @UseGuards(JwtAuthGuard)
  setClockPin(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SetClockPinDto,
  ) {
    return this.authService.setClockPin(this.requireUser(req).id, dto);
  }
}
