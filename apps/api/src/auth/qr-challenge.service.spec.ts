import { Prisma, QrChallengeStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { PrismaService } from '../prisma/prisma.service';
import { QrChallengeService } from './qr-challenge.service';

interface MockRow {
  challengeId: string;
  qrPayload: string;
  autoClockIn: boolean;
  status: QrChallengeStatus;
  approvedById: string | null;
  approvedPayload: unknown;
  expiresAt: Date;
}

function createMockPrisma() {
  const rows = new Map<string, MockRow>();

  return {
    qrLoginChallenge: {
      deleteMany: async ({ where }: { where: { expiresAt: { lt: Date } } }) => {
        let count = 0;
        for (const [id, row] of rows.entries()) {
          if (row.expiresAt < where.expiresAt.lt) {
            rows.delete(id);
            count++;
          }
        }
        return { count };
      },
      create: async ({ data }: { data: Omit<MockRow, 'approvedById' | 'approvedPayload'> }) => {
        const row: MockRow = {
          ...data,
          approvedById: null,
          approvedPayload: null,
        };
        rows.set(data.challengeId, row);
        return row;
      },
      findUnique: async ({ where }: { where: { challengeId: string } }) => {
        return rows.get(where.challengeId) ?? null;
      },
      update: async ({
        where,
        data,
      }: {
        where: { challengeId: string };
        data: Partial<MockRow>;
      }) => {
        const existing = rows.get(where.challengeId);
        if (!existing) throw new Error('Not found');
        const updated: MockRow = {
          ...existing,
          ...data,
          approvedPayload:
            data.approvedPayload === Prisma.JsonNull
              ? null
              : (data.approvedPayload ?? existing.approvedPayload),
        };
        rows.set(where.challengeId, updated);
        return updated;
      },
    },
  } as unknown as PrismaService;
}

describe('QrChallengeService (Supabase PostgreSQL via Prisma)', () => {
  it('persists a pending challenge, approves it once, and consumes it on poll', async () => {
    const service = new QrChallengeService(createMockPrisma());
    const now = 1_765_764_000_000;

    const created = await service.create(true, 60_000, now);
    expect(created.challengeId).toHaveLength(32);
    expect(created.qrPayload).toContain(created.challengeId);

    const pending = await service.poll(created.challengeId, now + 5_000);
    expect(pending.status).toBe('PENDING');

    await service.approve(
      created.challengeId,
      'user-1',
      { accessToken: 'jwt-token', user: { id: 'user-1' } },
      now + 10_000,
    );

    const approved = await service.poll(created.challengeId, now + 12_000);
    expect(approved.status).toBe('APPROVED');
    expect((approved as { accessToken?: string }).accessToken).toBe(
      'jwt-token',
    );

    // Second poll must NOT replay the session token
    const secondPoll = await service.poll(created.challengeId, now + 13_000);
    expect(secondPoll.status).toBe('EXPIRED');
  });

  it('expires challenges after TTL', async () => {
    const service = new QrChallengeService(createMockPrisma());
    const now = 1_765_764_000_000;

    const created = await service.create(true, 60_000, now);
    const expired = await service.poll(created.challengeId, now + 60_001);
    expect(expired.status).toBe('EXPIRED');

    await expect(
      service.approve(created.challengeId, 'user-1', {}, now + 60_001),
    ).rejects.toThrow(/expired/i);
  });

  it('accepts PAYLO:-prefixed challenge IDs when approving and polling', async () => {
    const service = new QrChallengeService(createMockPrisma());
    const now = 1_765_764_000_000;

    const created = await service.create(true, 60_000, now);
    await service.approve(
      `PAYLO:${created.challengeId}`,
      'user-1',
      { accessToken: 'jwt-token', user: { id: 'user-1' } },
      now + 5_000,
    );

    const approved = await service.poll(
      `PAYLO:${created.challengeId}`,
      now + 6_000,
    );
    expect(approved.status).toBe('APPROVED');
  });
});
