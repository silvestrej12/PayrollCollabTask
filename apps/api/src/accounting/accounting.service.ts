import { Injectable } from '@nestjs/common';
import { AccountType, Prisma } from '@prisma/client';
import {
  assertJournalBalanced,
  MoneyInput,
  roundCentavos,
} from '../common/money/money.util';

export interface JournalEntryLineInput {
  accountCode: string;
  accountName: string;
  debit: MoneyInput;
  credit: MoneyInput;
}

const DEFAULT_PAYROLL_ACCOUNTS: Array<{
  code: string;
  name: string;
  accountType: AccountType;
}> = [
  { code: '5010', name: 'Salaries Expense', accountType: AccountType.EXPENSE },
  {
    code: '5050',
    name: 'Employer Contributions Expense',
    accountType: AccountType.EXPENSE,
  },
  {
    code: '2010',
    name: 'Salaries Payable',
    accountType: AccountType.LIABILITY,
  },
  { code: '2020', name: 'SSS Payable', accountType: AccountType.LIABILITY },
  {
    code: '2030',
    name: 'PhilHealth Payable',
    accountType: AccountType.LIABILITY,
  },
  {
    code: '2040',
    name: 'Pag-IBIG Payable',
    accountType: AccountType.LIABILITY,
  },
  {
    code: '2050',
    name: 'Withholding Tax Payable',
    accountType: AccountType.LIABILITY,
  },
  {
    code: '2060',
    name: 'Other Deductions Payable',
    accountType: AccountType.LIABILITY,
  },
];

@Injectable()
export class AccountingService {
  /**
   * Posts a double-entry Journal Entry inside an existing Prisma ACID transaction.
   * Throws and rolls back the entire transaction if totalDebits !== totalCredits.
   */
  async postBalancedPayrollJournalEntry(
    tx: Prisma.TransactionClient,
    params: {
      payrollId: string;
      referenceNo: string;
      entryDate: Date;
      description: string;
      lines: JournalEntryLineInput[];
    },
  ) {
    // Enforce double-entry balance invariant BEFORE writing any rows
    const { totalDebits, totalCredits } = assertJournalBalanced(params.lines);

    const accountMap = new Map<string, string>();
    for (const acc of DEFAULT_PAYROLL_ACCOUNTS) {
      const record = await tx.chartOfAccount.upsert({
        where: { code: acc.code },
        update: {},
        create: acc,
      });
      accountMap.set(acc.code, record.id);
    }

    const nonZeroLines = params.lines.filter(
      (l) =>
        roundCentavos(l.debit).greaterThan(0) ||
        roundCentavos(l.credit).greaterThan(0),
    );

    const entry = await tx.journalEntry.create({
      data: {
        referenceNo: params.referenceNo,
        payrollId: params.payrollId,
        entryDate: params.entryDate,
        description: params.description,
        lines: {
          create: nonZeroLines.map((line) => {
            const accountId = accountMap.get(line.accountCode);
            if (!accountId) {
              throw new Error(
                `ChartOfAccount code "${line.accountCode}" is not configured.`,
              );
            }
            return {
              accountId,
              debit: roundCentavos(line.debit).toFixed(2),
              credit: roundCentavos(line.credit).toFixed(2),
            };
          }),
        },
      },
      include: { lines: true },
    });

    return {
      entry,
      totalDebits: totalDebits.toFixed(2),
      totalCredits: totalCredits.toFixed(2),
    };
  }
}
