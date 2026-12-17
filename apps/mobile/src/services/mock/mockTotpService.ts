import {
  generateBrowserTotp,
  getSecondsRemainingInWindow,
} from '../../lib/totp.ts';
import {
  ServiceError,
  type TotpCodeSnapshot,
  type TotpSetupResult,
  type TotpVerifyResult,
} from '../../types/payroll.ts';
import type { TotpService } from '../interfaces.ts';
import type { SecureStorageAdapter } from '../storage.ts';
import type { SimulationController } from './simulation.ts';

const TOTP_SECRET_KEY = 'totp_secret';
const TOTP_LABEL_KEY = 'totp_account_label';
const BASE32_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SECONDS = 30;
const ISSUER = 'Paylo Payroll';

function generateRandomBase32Secret(length = 16): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += BASE32_CHARS[bytes[i] % BASE32_CHARS.length];
  }
  return out;
}

export class MockTotpService implements TotpService {
  private readonly secureStorage: SecureStorageAdapter;
  private readonly simulation: SimulationController;

  constructor(
    secureStorage: SecureStorageAdapter,
    simulation: SimulationController,
  ) {
    this.secureStorage = secureStorage;
    this.simulation = simulation;
  }

  async isEnrolled(): Promise<boolean> {
    const secret = await this.secureStorage.getSecret(TOTP_SECRET_KEY);
    return Boolean(secret);
  }

  async setup(accountLabel = 'EMP-001'): Promise<TotpSetupResult> {
    await this.simulation.applySimulation();
    const secret = generateRandomBase32Secret(16);
    await this.secureStorage.setSecret(TOTP_SECRET_KEY, secret);
    await this.secureStorage.setSecret(TOTP_LABEL_KEY, accountLabel);

    const encodedIssuer = encodeURIComponent(ISSUER);
    const encodedLabel = encodeURIComponent(`${ISSUER}:${accountLabel}`);
    const otpauthUrl = `otpauth://totp/${encodedLabel}?secret=${secret}&issuer=${encodedIssuer}&period=${TOTP_PERIOD_SECONDS}`;

    return {
      secret,
      otpauthUrl,
      accountLabel,
      issuer: ISSUER,
    };
  }

  async getCurrentCode(): Promise<TotpCodeSnapshot> {
    const secret = await this.secureStorage.getSecret(TOTP_SECRET_KEY);
    if (!secret) {
      throw new ServiceError(
        'NOT_CONFIGURED',
        'Authenticator is not set up yet. Complete TOTP setup first.',
      );
    }

    // TOTP generation is offline-capable by design (RFC 6238).
    const nowMs = this.simulation.getServerNow().getTime();
    const code = await generateBrowserTotp(secret, nowMs);
    const secondsRemaining = getSecondsRemainingInWindow(nowMs);

    return {
      code,
      secondsRemaining,
      periodSeconds: TOTP_PERIOD_SECONDS,
    };
  }

  async verify(code: string): Promise<TotpVerifyResult> {
    await this.simulation.applySimulation();
    const secret = await this.secureStorage.getSecret(TOTP_SECRET_KEY);
    if (!secret) {
      throw new ServiceError(
        'NOT_CONFIGURED',
        'Authenticator is not set up yet.',
      );
    }

    const normalized = code.replace(/\s+/g, '');
    const serverNow = this.simulation.getServerNow();
    const nowMs = serverNow.getTime();
    const stepMs = TOTP_PERIOD_SECONDS * 1000;

    // Accept current window and +/- 1 step for minor clock skew.
    const candidates = await Promise.all([
      generateBrowserTotp(secret, nowMs - stepMs),
      generateBrowserTotp(secret, nowMs),
      generateBrowserTotp(secret, nowMs + stepMs),
    ]);

    const valid = candidates.includes(normalized);
    if (!valid) {
      return {
        valid: false,
        serverTimestamp: serverNow.toISOString(),
        message: 'Invalid or expired 6-digit code.',
      };
    }

    return {
      valid: true,
      serverTimestamp: serverNow.toISOString(),
      message: 'Code verified by server.',
    };
  }

  async clearEnrollment(): Promise<void> {
    await this.secureStorage.deleteSecret(TOTP_SECRET_KEY);
    await this.secureStorage.deleteSecret(TOTP_LABEL_KEY);
  }
}
