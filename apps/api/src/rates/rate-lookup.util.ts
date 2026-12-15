export interface EffectiveDatedRate {
  type: string;
  region?: string | null;
  effectiveDate: Date;
  endDate?: Date | null;
}

/**
 * Canonical effective-dated rate lookup (ADR-005).
 * Returns the latest active rate whose effectiveDate <= targetDate
 * (and endDate is null or >= targetDate), preferring an exact region match
 * over a nationwide (region = null) fallback.
 */
export function getActiveRate<T extends EffectiveDatedRate>(
  rates: readonly T[],
  type: string,
  region: string | null,
  targetDate: Date,
): T {
  const targetMs = targetDate.getTime();

  const matching = rates.filter((rate) => {
    if (rate.type !== type) return false;
    const regionMatches =
      rate.region === region || rate.region === null || rate.region === undefined;
    if (!regionMatches) return false;

    const startsOnOrBefore = rate.effectiveDate.getTime() <= targetMs;
    const endsOnOrAfter =
      !rate.endDate || rate.endDate.getTime() >= targetMs;

    return startsOnOrBefore && endsOnOrAfter;
  });

  if (matching.length === 0) {
    throw new Error(
      `No active rate found for type="${type}", region="${region ?? 'NATIONWIDE'}", targetDate="${targetDate.toISOString()}"`,
    );
  }

  matching.sort((a, b) => {
    const aExact = region !== null && a.region === region ? 1 : 0;
    const bExact = region !== null && b.region === region ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    return b.effectiveDate.getTime() - a.effectiveDate.getTime();
  });

  return matching[0];
}
