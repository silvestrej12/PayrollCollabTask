import Decimal from 'decimal.js';

Decimal.set({
  precision: 20,
  rounding: Decimal.ROUND_HALF_UP,
});

export type MoneyInput = Decimal.Value;

export function toDecimal(value: MoneyInput): Decimal {
  return new Decimal(value);
}

/**
 * Round to 2 decimal places (Philippine centavos) using HALF_UP.
 */
export function roundCentavos(value: MoneyInput): Decimal {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function sumDecimals(values: MoneyInput[]): Decimal {
  return values.reduce<Decimal>(
    (acc, val) => acc.plus(new Decimal(val)),
    new Decimal(0),
  );
}

/**
 * Double-entry invariant: throws if total debits !== total credits.
 * Must be called inside the payroll approval transaction so unbalanced entries roll back.
 */
export function assertJournalBalanced(
  lines: Array<{ debit: MoneyInput; credit: MoneyInput }>,
): { totalDebits: Decimal; totalCredits: Decimal } {
  const totalDebits = roundCentavos(sumDecimals(lines.map((l) => l.debit)));
  const totalCredits = roundCentavos(sumDecimals(lines.map((l) => l.credit)));

  if (!totalDebits.equals(totalCredits)) {
    throw new Error(
      `Unbalanced journal entry: debits (${totalDebits.toFixed(2)}) != credits (${totalCredits.toFixed(2)})`,
    );
  }

  return { totalDebits, totalCredits };
}
