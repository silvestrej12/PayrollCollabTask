import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';

export type QrChallengeStatus = 'PENDING' | 'APPROVED' | 'EXPIRED';

export interface QrChallengeRecord {
  challengeId: string;
  autoClockIn: boolean;
  status: QrChallengeStatus;
  createdAt: number;
  expiresAt: number;
  approvedPayload?: Record<string, unknown>;
}

const DEFAULT_TTL_MS = 60_000; // 60 seconds

/**
 * Lightweight, zero-DB-write store for short-lived Website QR login challenges.
 * Challenges auto-expire after 60 seconds and are single-use once consumed.
 */
@Injectable()
export class QrChallengeService {
  private readonly challenges = new Map<string, QrChallengeRecord>();

  private pruneExpired(nowMs = Date.now()) {
    for (const [id, record] of this.challenges.entries()) {
      if (record.expiresAt <= nowMs) {
        this.challenges.delete(id);
      }
    }
  }

  create(autoClockIn = true, ttlMs = DEFAULT_TTL_MS, nowMs = Date.now()) {
    this.pruneExpired(nowMs);

    const challengeId = randomBytes(16).toString('hex');
    const expiresAt = nowMs + ttlMs;

    const record: QrChallengeRecord = {
      challengeId,
      autoClockIn,
      status: 'PENDING',
      createdAt: nowMs,
      expiresAt,
    };

    this.challenges.set(challengeId, record);

    return {
      challengeId,
      autoClockIn,
      qrPayload: JSON.stringify({
        type: 'PAYROLL_WEB_LOGIN',
        challengeId,
        expiresAt,
      }),
      expiresAt: new Date(expiresAt).toISOString(),
      ttlSeconds: Math.floor(ttlMs / 1000),
    };
  }

  getPending(challengeId: string, nowMs = Date.now()): QrChallengeRecord {
    const record = this.challenges.get(challengeId);
    if (!record || record.expiresAt <= nowMs) {
      this.challenges.delete(challengeId);
      throw new NotFoundException('QR login challenge not found or expired.');
    }
    if (record.status !== 'PENDING') {
      throw new NotFoundException('QR login challenge has already been used.');
    }
    return record;
  }

  approve(
    challengeId: string,
    approvedPayload: Record<string, unknown>,
    nowMs = Date.now(),
  ) {
    const record = this.getPending(challengeId, nowMs);
    record.status = 'APPROVED';
    record.approvedPayload = approvedPayload;
    return record;
  }

  /**
   * Polls a QR challenge. If APPROVED, returns the session payload and deletes
   * the challenge immediately so it can never be replayed.
   */
  poll(challengeId: string, nowMs = Date.now()) {
    const record = this.challenges.get(challengeId);
    if (!record || record.expiresAt <= nowMs) {
      this.challenges.delete(challengeId);
      return { status: 'EXPIRED' as const };
    }

    if (record.status === 'APPROVED' && record.approvedPayload) {
      const payload = record.approvedPayload;
      this.challenges.delete(challengeId);
      return {
        status: 'APPROVED' as const,
        ...payload,
      };
    }

    return {
      status: 'PENDING' as const,
      expiresAt: new Date(record.expiresAt).toISOString(),
    };
  }
}
