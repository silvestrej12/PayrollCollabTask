import Decimal from 'decimal.js';
import {
  assertJournalBalanced,
  MoneyInput,
  roundCentavos,
  toDecimal,
} from '../../common/money/money.util';

export type DayCategory =
  | 'ORDINARY'
  | 'REST_DAY'
  | 'SPECIAL_NON_WORKING'
  | 'SPECIAL_NON_WORKING_REST_DAY'
  | 'REGULAR_HOLIDAY'
  | 'REGULAR_HOLIDAY_REST_DAY';

export interface LaborMultiplierConfig {
  regularMultipliers: Record<DayCategory, MoneyInput>;
  overtimeAddOnMultiplier: Record<DayCategory, MoneyInput>;
  nightShiftDifferentialRate: MoneyInput; // e.g. 0.10 (10%)
  standardHoursPerDay: MoneyInput; // e.g. 8
}

export interface DailyPayInput {
  dailyRate: MoneyInput;
  dayCategory: DayCategory;
  regularHours: MoneyInput;
  overtimeHours?: MoneyInput;
  nightRegularHours?: MoneyInput;
  nightOvertimeHours?: MoneyInput;
}

export interface DailyPayResult {
  hourlyRate: Decimal;
  regularPay: Decimal;
  overtimePay: Decimal;
  nightDiffPay: Decimal;
  nightOvertimePay: Decimal;
  totalPay: Decimal;
}

/**
 * Pure Decimal daily pay computation (ADR-002).
 * Hourly rate retains full precision (e.g., 755 / 8 = 94.375) and is never rounded early.
 * Each pay component is rounded to centavos (2 decimal places, HALF_UP).
 */
export function computeDailyPay(
  input: DailyPayInput,
  config: LaborMultiplierConfig,
): DailyPayResult {
  const dailyRate = toDecimal(input.dailyRate);
  const hoursPerDay = toDecimal(config.standardHoursPerDay);
  const hourlyRate = dailyRate.dividedBy(hoursPerDay);

  const dayMultiplier = toDecimal(config.regularMultipliers[input.dayCategory]);
  const otMultiplier = toDecimal(config.overtimeAddOnMultiplier[input.dayCategory]);
  const nsdRate = toDecimal(config.nightShiftDifferentialRate);

  const regularHours = toDecimal(input.regularHours);
  const overtimeHours = toDecimal(input.overtimeHours ?? 0);
  const nightRegularHours = toDecimal(input.nightRegularHours ?? 0);
  const nightOvertimeHours = toDecimal(input.nightOvertimeHours ?? 0);

  const regularPay = roundCentavos(
    regularHours.times(hourlyRate).times(dayMultiplier),
  );
  const overtimePay = roundCentavos(
    overtimeHours.times(hourlyRate).times(otMultiplier),
  );
  const nightDiffPay = roundCentavos(
    nightRegularHours.times(hourlyRate).times(dayMultiplier).times(nsdRate),
  );
  const nightOvertimePay = roundCentavos(
    nightOvertimeHours.times(hourlyRate).times(otMultiplier).times(nsdRate),
  );

  const totalPay = roundCentavos(
    regularPay.plus(overtimePay).plus(nightDiffPay).plus(nightOvertimePay),
  );

  return {
    hourlyRate,
    regularPay,
    overtimePay,
    nightDiffPay,
    nightOvertimePay,
    totalPay,
  };
}

export interface StatutoryContributionConfig {
  sss: {
    mscFloor: MoneyInput;
    mscCap: MoneyInput;
    employeeRate: MoneyInput;
    employerRate: MoneyInput;
    ecThreshold: MoneyInput;
    ecLow: MoneyInput;
    ecHigh: MoneyInput;
  };
  philHealth: {
    salaryFloor: MoneyInput;
    salaryCeiling: MoneyInput;
    employeeRate: MoneyInput;
    employerRate: MoneyInput;
  };
  pagIbig: {
    salaryCap: MoneyInput;
    employeeRate: MoneyInput;
    employerRate: MoneyInput;
  };
}

export type ContributionSplitMode = 'SPLIT_50_50' | 'END_OF_MONTH_FULL';

export interface StatutoryContributionBreakdown {
  sssEmployee: Decimal;
  sssEmployer: Decimal;
  philHealthEmployee: Decimal;
  philHealthEmployer: Decimal;
  pagIbigEmployee: Decimal;
  pagIbigEmployer: Decimal;
  totalEmployee: Decimal;
  totalEmployer: Decimal;
}

function clamp(value: Decimal, min: Decimal, max: Decimal): Decimal {
  if (value.lessThan(min)) return min;
  if (value.greaterThan(max)) return max;
  return value;
}

/**
 * Pure Decimal statutory contribution calculator respecting official salary floors/caps
 * (e.g., SSS ₱35,000 MSC cap -> ₱1,750/mo EE -> ₱875/payday on 50/50 split).
 */
export function computeStatutoryContributions(
  monthlySalary: MoneyInput,
  config: StatutoryContributionConfig,
  splitMode: ContributionSplitMode = 'SPLIT_50_50',
): StatutoryContributionBreakdown {
  const monthly = toDecimal(monthlySalary);
  const divisor = splitMode === 'SPLIT_50_50' ? new Decimal(2) : new Decimal(1);

  // SSS
  const msc = clamp(
    monthly,
    toDecimal(config.sss.mscFloor),
    toDecimal(config.sss.mscCap),
  );
  const sssEcMonthly = msc.greaterThanOrEqualTo(toDecimal(config.sss.ecThreshold))
    ? toDecimal(config.sss.ecHigh)
    : toDecimal(config.sss.ecLow);

  const sssEmployee = roundCentavos(
    msc.times(toDecimal(config.sss.employeeRate)).dividedBy(divisor),
  );
  const sssEmployer = roundCentavos(
    msc
      .times(toDecimal(config.sss.employerRate))
      .plus(sssEcMonthly)
      .dividedBy(divisor),
  );

  // PhilHealth
  const phBase = clamp(
    monthly,
    toDecimal(config.philHealth.salaryFloor),
    toDecimal(config.philHealth.salaryCeiling),
  );
  const philHealthEmployee = roundCentavos(
    phBase.times(toDecimal(config.philHealth.employeeRate)).dividedBy(divisor),
  );
  const philHealthEmployer = roundCentavos(
    phBase.times(toDecimal(config.philHealth.employerRate)).dividedBy(divisor),
  );

  // Pag-IBIG
  const pagIbigBase = Decimal.min(monthly, toDecimal(config.pagIbig.salaryCap));
  const pagIbigEmployee = roundCentavos(
    pagIbigBase.times(toDecimal(config.pagIbig.employeeRate)).dividedBy(divisor),
  );
  const pagIbigEmployer = roundCentavos(
    pagIbigBase.times(toDecimal(config.pagIbig.employerRate)).dividedBy(divisor),
  );

  const totalEmployee = roundCentavos(
    sssEmployee.plus(philHealthEmployee).plus(pagIbigEmployee),
  );
  const totalEmployer = roundCentavos(
    sssEmployer.plus(philHealthEmployer).plus(pagIbigEmployer),
  );

  return {
    sssEmployee,
    sssEmployer,
    philHealthEmployee,
    philHealthEmployer,
    pagIbigEmployee,
    pagIbigEmployer,
    totalEmployee,
    totalEmployer,
  };
}

export interface TaxBracketConfig {
  minTaxable: MoneyInput;
  maxTaxable: MoneyInput | null;
  baseTax: MoneyInput;
  excessRate: MoneyInput;
}

export function computeWithholdingTax(
  taxablePay: MoneyInput,
  brackets: readonly TaxBracketConfig[],
  isMinimumWageEarner = false,
): Decimal {
  if (isMinimumWageEarner) {
    return new Decimal(0);
  }

  const taxable = toDecimal(taxablePay);
  if (taxable.lessThanOrEqualTo(0)) {
    return new Decimal(0);
  }

  const bracket = brackets.find((b) => {
    const min = toDecimal(b.minTaxable);
    const max = b.maxTaxable === null ? null : toDecimal(b.maxTaxable);
    return (
      taxable.greaterThanOrEqualTo(min) &&
      (max === null || taxable.lessThanOrEqualTo(max))
    );
  });

  if (!bracket) {
    return new Decimal(0);
  }

  const excess = taxable.minus(toDecimal(bracket.minTaxable));
  return roundCentavos(
    toDecimal(bracket.baseTax).plus(excess.times(toDecimal(bracket.excessRate))),
  );
}

export interface PayrollJournalLine {
  accountCode: string;
  accountName: string;
  debit: Decimal;
  credit: Decimal;
}

export interface PaydayComputationInput {
  grossPay: MoneyInput;
  monthlySalaryForContributions: MoneyInput;
  dailyRate: MoneyInput;
  activeDailyMinimumWage: MoneyInput;
  isMinimumWageEarner?: boolean;
  otherDeductions?: MoneyInput;
  contributionConfig: StatutoryContributionConfig;
  contributionSplitMode?: ContributionSplitMode;
  taxBrackets: readonly TaxBracketConfig[];
}

export interface PaydayComputationResult {
  grossPay: Decimal;
  contributions: StatutoryContributionBreakdown;
  taxablePay: Decimal;
  withholdingTax: Decimal;
  otherDeductions: Decimal;
  totalDeductions: Decimal;
  netPay: Decimal;
  warnings: string[];
  journalLines: PayrollJournalLine[];
  totalDebits: Decimal;
  totalCredits: Decimal;
}

/**
 * Computes a complete semi-monthly payday breakdown and auto-generates
 * a strictly balanced double-entry Journal Entry (throws if debits != credits).
 */
export function computePaydayPayroll(
  input: PaydayComputationInput,
): PaydayComputationResult {
  const grossPay = roundCentavos(input.grossPay);
  const dailyRate = toDecimal(input.dailyRate);
  const minWage = toDecimal(input.activeDailyMinimumWage);
  const warnings: string[] = [];

  if (dailyRate.lessThan(minWage)) {
    warnings.push(
      `BELOW_MINIMUM_WAGE: Daily rate (${dailyRate.toFixed(2)}) is below active minimum wage (${minWage.toFixed(2)}).`,
    );
  }

  const contributions = computeStatutoryContributions(
    input.monthlySalaryForContributions,
    input.contributionConfig,
    input.contributionSplitMode ?? 'SPLIT_50_50',
  );

  const taxablePay = roundCentavos(
    Decimal.max(new Decimal(0), grossPay.minus(contributions.totalEmployee)),
  );
  const withholdingTax = computeWithholdingTax(
    taxablePay,
    input.taxBrackets,
    input.isMinimumWageEarner ?? false,
  );

  const otherDeductions = roundCentavos(input.otherDeductions ?? 0);
  const totalDeductions = roundCentavos(
    contributions.totalEmployee.plus(withholdingTax).plus(otherDeductions),
  );
  const netPay = roundCentavos(grossPay.minus(totalDeductions));

  if (netPay.lessThan(0)) {
    warnings.push(
      `NEGATIVE_NET_PAY: Computed net pay (${netPay.toFixed(2)}) is below zero.`,
    );
  }

  const zero = new Decimal(0);
  const journalLines: PayrollJournalLine[] = [
    {
      accountCode: '5010',
      accountName: 'Salaries Expense',
      debit: grossPay,
      credit: zero,
    },
    {
      accountCode: '5050',
      accountName: 'Employer Contributions Expense',
      debit: contributions.totalEmployer,
      credit: zero,
    },
    {
      accountCode: '2020',
      accountName: 'SSS Payable',
      debit: zero,
      credit: roundCentavos(
        contributions.sssEmployee.plus(contributions.sssEmployer),
      ),
    },
    {
      accountCode: '2030',
      accountName: 'PhilHealth Payable',
      debit: zero,
      credit: roundCentavos(
        contributions.philHealthEmployee.plus(contributions.philHealthEmployer),
      ),
    },
    {
      accountCode: '2040',
      accountName: 'Pag-IBIG Payable',
      debit: zero,
      credit: roundCentavos(
        contributions.pagIbigEmployee.plus(contributions.pagIbigEmployer),
      ),
    },
    {
      accountCode: '2050',
      accountName: 'Withholding Tax Payable',
      debit: zero,
      credit: withholdingTax,
    },
    ...(otherDeductions.greaterThan(0)
      ? [
          {
            accountCode: '2060',
            accountName: 'Other Deductions Payable',
            debit: zero,
            credit: otherDeductions,
          },
        ]
      : []),
    {
      accountCode: '2010',
      accountName: 'Salaries Payable',
      debit: zero,
      credit: netPay,
    },
  ];

  const { totalDebits, totalCredits } = assertJournalBalanced(journalLines);

  return {
    grossPay,
    contributions,
    taxablePay,
    withholdingTax,
    otherDeductions,
    totalDeductions,
    netPay,
    warnings,
    journalLines,
    totalDebits,
    totalCredits,
  };
}
