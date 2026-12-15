import { describe, expect, it } from 'vitest';
import { QrChallengeService } from './qr-challenge.service';

describe('QrChallengeService (Website-Generated QR Login)', () => {
  it('creates a pending challenge, approves it once, and consumes it on poll', () => {
    const service = new QrChallengeService();
    const now = 1_765_764_000_000;

    const created = service.create(true, 60_000, now);
    expect(created.challengeId).toHaveLength(32);
    expect(created.qrPayload).toContain(created.challengeId);

    expect(service.poll(created.challengeId, now + 5_000).status).toBe(
      'PENDING',
    );

    service.approve(
      created.challengeId,
      { accessToken: 'jwt-token', user: { id: 'u1' } },
      now + 10_000,
    );

    const approved = service.poll(created.challengeId, now + 12_000);
    expect(approved.status).toBe('APPROVED');
    expect((approved as { accessToken?: string }).accessToken).toBe(
      'jwt-token',
    );

    // Second poll must NOT replay the session token
    expect(service.poll(created.challengeId, now + 13_000).status).toBe(
      'EXPIRED',
    );
  });

  it('expires challenges after TTL', () => {
    const service = new QrChallengeService();
    const now = 1_765_764_000_000;

    const created = service.create(true, 60_000, now);
    expect(service.poll(created.challengeId, now + 60_001).status).toBe(
      'EXPIRED',
    );
    expect(() =>
      service.approve(created.challengeId, {}, now + 60_001),
    ).toThrow(/expired/i);
  });
});
