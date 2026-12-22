import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, QrChallengeStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

const DEFAULT_TTL_MS = 60_000; // 60 seconds

/**
 * Supabase PostgreSQL-backed store for short-lived Website QR Login Challenges.
 * Shared across apps/web and apps/mobile; challenges auto-expire after 60s
 * and are consumed once on poll so tokens can never be replayed.
 */
@Injectable()
export class QrChallengeService {
  constructor(private readonly prisma: PrismaService) {}

  private normalizeChallengeId(raw: string): string {
    return raw.trim().replace(/^PAYLO:/i, '').trim();
  }

  async create(autoClockIn = true, ttlMs = DEFAULT_TTL_MS, nowMs = Date.now()) {
    const now = new Date(nowMs);
    const expiresAt = new Date(nowMs + ttlMs);
    const challengeId = randomBytes(16).toString('hex');

    // Clean up old expired rows opportunistically
    await this.prisma.qrLoginChallenge.deleteMany({
      where: {
        expiresAt: { lt: now },
      },
    });

    const qrPayload = `PAYLO:${challengeId}`;

    await this.prisma.qrLoginChallenge.create({
      data: {
        challengeId,
        qrPayload,
        autoClockIn,
        status: QrChallengeStatus.PENDING,
        expiresAt,
      },
    });

    return {
      challengeId,
      autoClockIn,
      qrPayload,
      expiresAt: expiresAt.toISOString(),
      ttlSeconds: Math.floor(ttlMs / 1000),
    };
  }

  async getPending(rawChallengeId: string, nowMs = Date.now()) {
    const challengeId = this.normalizeChallengeId(rawChallengeId);
    const record = await this.prisma.qrLoginChallenge.findUnique({
      where: { challengeId },
    });

    if (!record || record.expiresAt.getTime() <= nowMs) {
      throw new NotFoundException('QR login challenge not found or expired.');
    }

    if (record.status !== QrChallengeStatus.PENDING) {
      throw new NotFoundException('QR login challenge has already been used.');
    }

    return record;
  }

  async approve(
    rawChallengeId: string,
    approvedById: string,
    approvedPayload: Prisma.InputJsonValue,
    nowMs = Date.now(),
  ) {
    const challengeId = this.normalizeChallengeId(rawChallengeId);
    await this.getPending(challengeId, nowMs);

    return this.prisma.qrLoginChallenge.update({
      where: { challengeId },
      data: {
        status: QrChallengeStatus.APPROVED,
        approvedById,
        approvedPayload,
      },
    });
  }

  /**
   * Polls a QR challenge. If APPROVED, atomically marks it CONSUMED,
   * clears the stored token payload, and returns it once to the website.
   */
  async poll(rawChallengeId: string, nowMs = Date.now()) {
    const challengeId = this.normalizeChallengeId(rawChallengeId);
    const record = await this.prisma.qrLoginChallenge.findUnique({
      where: { challengeId },
    });

    if (!record || record.expiresAt.getTime() <= nowMs) {
      return { status: 'EXPIRED' as const };
    }

    if (
      record.status === QrChallengeStatus.APPROVED &&
      record.approvedPayload &&
      typeof record.approvedPayload === 'object'
    ) {
      const payload = record.approvedPayload as Record<string, unknown>;

      await this.prisma.qrLoginChallenge.update({
        where: { challengeId },
        data: {
          status: QrChallengeStatus.CONSUMED,
          approvedPayload: Prisma.JsonNull,
        },
      });

      return {
        status: 'APPROVED' as const,
        ...payload,
      };
    }

    if (record.status === QrChallengeStatus.CONSUMED) {
      return { status: 'EXPIRED' as const };
    }

    return {
      status: 'PENDING' as const,
      expiresAt: record.expiresAt.toISOString(),
    };
  }
}
