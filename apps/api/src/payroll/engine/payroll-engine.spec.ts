import { describe, expect, it } from 'vitest';
import { assertJournalBalanced } from '../../common/money/money.util';
import { getActiveRate } from '../../rates/rate-lookup.util';
import {
  computeDailyPay,
  computePaydayPayroll,
  computeStatutoryContributions,
  LaborMultiplierConfig,
  StatutoryContributionConfig,
  TaxBracketConfig,
} from './payroll-engine';

const PH_LABOR_MULTIPLIERS: LaborMultiplierConfig = {
  standardHoursPerDay: 8,
  nightShiftDifferentialRate: '0.10',
  regularMultipliers: {
    ORDINARY: '1.00',
    REST_DAY: '1.30',
    SPECIAL_NON_WORKING: '1.30',
    SPECIAL_NON_WORKING_REST_DAY: '1.50',
    REGULAR_HOLIDAY: '2.00',
    REGULAR_HOLIDAY_REST_DAY: '2.60',
  },
  overtimeAddOnMultiplier: {
    ORDINARY: '1.25',
    REST_DAY: '1.69',
    SPECIAL_NON_WORKING: '1.69',
    SPECIAL_NON_WORKING_REST_DAY: '1.95',
    REGULAR_HOLIDAY: '2.60',
    REGULAR_HOLIDAY_REST_DAY: '3.38',
  },
};

const PH_CONTRIBUTION_CONFIG_2025: StatutoryContributionConfig = {
  sss: {
    mscFloor: '5000',
    mscCap: '35000',
    employeeRate: '0.05',
    employerRate: '0.10',
    ecThreshold: '15000',
    ecLow: '10',
    ecHigh: '30',
  },
  philHealth: {
    salaryFloor: '10000',
    salaryCeiling: '100000',
    employeeRate: '0.025',
    employerRate: '0.025',
  },
  pagIbig: {
    salaryCap: '10000',
    employeeRate: '0.02',
    employerRate: '0.02',
  },
};

const BIR_SEMI_MONTHLY_BRACKETS_2023: TaxBracketConfig[] = [
  { minTaxable: '0', maxTaxable: '10417', baseTax: '0', excessRate: '0' },
  { minTaxable: '10417', maxTaxable: '16666', baseTax: '0', excessRate: '0.15' },
  {
    minTaxable: '16667',
    maxTaxable: '33332',
    baseTax: '937.50',
    excessRate: '0.20',
  },
  {
    minTaxable: '33333',
    maxTaxable: '83332',
    baseTax: '4270.70',
    excessRate: '0.25',
  },
  {
    minTaxable: '83333',
    maxTaxable: '333332',
    baseTax: '16770.70',
    excessRate: '0.30',
  },
  {
    minTaxable: '333333',
    maxTaxable: null,
    baseTax: '91770.70',
    excessRate: '0.35',
  },
];

describe('Track B Payroll Engine — Exact Centavo Suite', () => {
  describe('Daily Pay Samples (₱755/day = ₱94.375/hr)', () => {
    it('computes 8h ordinary day = ₱755.00', () => {
      const result = computeDailyPay(
        { dailyRate: '755', dayCategory: 'ORDINARY', regularHours: 8 },
        PH_LABOR_MULTIPLIERS,
      );

      expect(result.hourlyRate.toFixed(3)).toBe('94.375');
      expect(result.totalPay.toFixed(2)).toBe('755.00');
    });

    it('computes 8h ordinary + 2h OT = ₱990.94', () => {
      const result = computeDailyPay(
        {
          dailyRate: '755',
          dayCategory: 'ORDINARY',
          regularHours: 8,
          overtimeHours: 2,
        },
        PH_LABOR_MULTIPLIERS,
      );

      expect(result.regularPay.toFixed(2)).toBe('755.00');
      expect(result.overtimePay.toFixed(2)).toBe('235.94');
      expect(result.totalPay.toFixed(2)).toBe('990.94');
    });

    it('computes 8h ordinary with 4h night shift differential = ₱792.75', () => {
      const result = computeDailyPay(
        {
          dailyRate: '755',
          dayCategory: 'ORDINARY',
          regularHours: 8,
          nightRegularHours: 4,
        },
        PH_LABOR_MULTIPLIERS,
      );

      expect(result.regularPay.toFixed(2)).toBe('755.00');
      expect(result.nightDiffPay.toFixed(2)).toBe('37.75');
      expect(result.totalPay.toFixed(2)).toBe('792.75');
    });

    it('computes 8h special non-working holiday = ₱981.50', () => {
      const result = computeDailyPay(
        {
          dailyRate: '755',
          dayCategory: 'SPECIAL_NON_WORKING',
          regularHours: 8,
        },
        PH_LABOR_MULTIPLIERS,
      );

      expect(result.totalPay.toFixed(2)).toBe('981.50');
    });

    it('computes 8h regular holiday = ₱1,510.00', () => {
      const result = computeDailyPay(
        {
          dailyRate: '755',
          dayCategory: 'REGULAR_HOLIDAY',
          regularHours: 8,
        },
        PH_LABOR_MULTIPLIERS,
      );

      expect(result.totalPay.toFixed(2)).toBe('1510.00');
    });
  });

  describe('Payday & Contribution Cap (Employee B: ₱20,000/payday = ₱40,000/month)', () => {
    it('caps SSS at ₱35,000 MSC -> ₱875.00 EE per semi-monthly payday (not ₱1,000.00)', () => {
      const contribs = computeStatutoryContributions(
        '40000',
        PH_CONTRIBUTION_CONFIG_2025,
        'SPLIT_50_50',
      );

      expect(contribs.sssEmployee.toFixed(2)).toBe('875.00');
      expect(contribs.sssEmployer.toFixed(2)).toBe('1765.00');
      expect(contribs.philHealthEmployee.toFixed(2)).toBe('500.00');
      expect(contribs.pagIbigEmployee.toFixed(2)).toBe('100.00');
    });

    it('produces a balanced payday computation for Employee B', () => {
      const result = computePaydayPayroll({
        grossPay: '20000',
        monthlySalaryForContributions: '40000',
        dailyRate: '1818.18',
        activeDailyMinimumWage: '582',
        contributionConfig: PH_CONTRIBUTION_CONFIG_2025,
        taxBrackets: BIR_SEMI_MONTHLY_BRACKETS_2023,
      });

      expect(result.contributions.sssEmployee.toFixed(2)).toBe('875.00');
      expect(result.totalDebits.equals(result.totalCredits)).toBe(true);
      expect(result.warnings).toHaveLength(0);
    });
  });

  describe('Journal Entry Balance (Employee A: ₱10,000/payday = ₱20,000/month)', () => {
    it('asserts totalDebits.equals(totalCredits) === ₱11,365.00 for Employee A', () => {
      const result = computePaydayPayroll({
        grossPay: '10000',
        monthlySalaryForContributions: '20000',
        dailyRate: '909.09',
        activeDailyMinimumWage: '582',
        contributionConfig: PH_CONTRIBUTION_CONFIG_2025,
        taxBrackets: BIR_SEMI_MONTHLY_BRACKETS_2023,
      });

      expect(result.withholdingTax.toFixed(2)).toBe('0.00');
      expect(result.netPay.toFixed(2)).toBe('9150.00');
      expect(result.totalDebits.toFixed(2)).toBe('11365.00');
      expect(result.totalCredits.toFixed(2)).toBe('11365.00');
      expect(result.totalDebits.equals(result.totalCredits)).toBe(true);
    });

    it('throws when a journal entry is unbalanced', () => {
      expect(() =>
        assertJournalBalanced([
          { debit: '10000.00', credit: '0' },
          { debit: '0', credit: '9999.99' },
        ]),
      ).toThrow(/Unbalanced journal entry/);
    });
  });

  describe('Payroll Guardrail Warnings', () => {
    it('flags BELOW_MINIMUM_WAGE and NEGATIVE_NET_PAY warnings', () => {
      const result = computePaydayPayroll({
        grossPay: '5000',
        monthlySalaryForContributions: '10000',
        dailyRate: '500',
        activeDailyMinimumWage: '582',
        otherDeductions: '6000',
        contributionConfig: PH_CONTRIBUTION_CONFIG_2025,
        taxBrackets: BIR_SEMI_MONTHLY_BRACKETS_2023,
      });

      expect(result.warnings.some((w) => w.startsWith('BELOW_MINIMUM_WAGE'))).toBe(
        true,
      );
      expect(result.warnings.some((w) => w.startsWith('NEGATIVE_NET_PAY'))).toBe(
        true,
      );
    });
  });

  describe('Effective-Dated Rate Lookups (getActiveRate)', () => {
    const wageOrders = [
      {
        type: 'MIN_WAGE',
        region: 'Region VII - Class A',
        effectiveDate: new Date('2025-10-02T00:00:00Z'),
        dailyMinimumWage: '540.00',
      },
      {
        type: 'MIN_WAGE',
        region: 'Region VII - Class A',
        effectiveDate: new Date('2026-10-14T00:00:00Z'),
        dailyMinimumWage: '582.00',
      },
      {
        type: 'MIN_WAGE',
        region: null,
        effectiveDate: new Date('2025-01-01T00:00:00Z'),
        dailyMinimumWage: '500.00',
      },
    ];

    it('pulls historical rate active on targetDate and ignores newer rates', () => {
      const historical = getActiveRate(
        wageOrders,
        'MIN_WAGE',
        'Region VII - Class A',
        new Date('2026-05-15T00:00:00Z'),
      );
      expect(historical.dailyMinimumWage).toBe('540.00');

      const updated = getActiveRate(
        wageOrders,
        'MIN_WAGE',
        'Region VII - Class A',
        new Date('2026-10-15T00:00:00Z'),
      );
      expect(updated.dailyMinimumWage).toBe('582.00');
    });
  });
});
