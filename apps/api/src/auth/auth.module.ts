import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { QrChallengeService } from './qr-challenge.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, QrChallengeService],
  exports: [AuthService, JwtAuthGuard, QrChallengeService],
})
export class AuthModule {}
