import { useState } from 'react';
import { StaffRole } from '../types/auth';

const JOURNAL_LINES = [
  { code: '5010', account: 'Salaries Expense', debit: 10000.0, credit: 0 },
  {
    code: '5050',
    account: 'Employer Contributions Expense',
    debit: 1365.0,
    credit: 0,
  },
  { code: '2020', account: 'SSS Payable (EE + ER + EC)', debit: 0, credit: 1515.0 },
  { code: '2030', account: 'PhilHealth Payable (EE + ER)', debit: 0, credit: 500.0 },
  { code: '2040', account: 'Pag-IBIG Payable (EE + ER)', debit: 0, credit: 200.0 },
  { code: '2050', account: 'Withholding Tax Payable', debit: 0, credit: 0.0 },
  { code: '2010', account: 'Salaries Payable (Net Pay)', debit: 0, credit: 9150.0 },
];

const BRANCH_SUMMARIES = [
  {
    branch: 'Main Branch — Consolacion',
    headcount: 24,
    gross: 298500.0,
    employerContrib: 38420.0,
    netPay: 261180.0,
  },
  {
    branch: 'Mandaue Branch',
    headcount: 12,
    gross: 128400.0,
    employerContrib: 16890.0,
    netPay: 112640.0,
  },
  {
    branch: 'Carcar Branch',
    headcount: 6,
    gross: 55400.0,
    employerContrib: 7410.0,
    netPay: 49210.0,
  },
];

interface ReportsPageProps {
  activeRole: StaffRole;
}

export function ReportsPage({ activeRole }: ReportsPageProps) {
  const [exportedReport, setExportedReport] = useState<string | null>(null);

  const isEmployee = activeRole === 'EMPLOYEE';
  const isBranchManager = activeRole === 'BRANCH_MANAGER';

  const totalDebits = JOURNAL_LINES.reduce((sum, l) => sum + l.debit, 0);
  const totalCredits = JOURNAL_LINES.reduce((sum, l) => sum + l.credit, 0);

  if (isEmployee) {
    return (
      <section className="rounded-card border border-border bg-surface p-8 shadow-paylo">
        <h2 className="text-xl font-bold text-ink">Personal tax certificate</h2>
        <p className="mt-2 text-base text-muted">
          Company-wide financial reports and journal entries are restricted to
          Owner, Accountant, and Payroll Officer roles. Your personal BIR Form
          2316 and annual summary will appear here at year-end.
        </p>
      </section>
    );
  }

  const visibleBranches = isBranchManager
    ? BRANCH_SUMMARIES.filter((b) => b.branch.startsWith('Main Branch'))
    : BRANCH_SUMMARIES;

  return (
    <div className="space-y-7">
      {exportedReport && (
        <div className="rounded-card border border-royal/30 bg-paid-bg px-6 py-4 text-base font-semibold text-paid-fg">
          Prepared export for <strong>{exportedReport}</strong> (CSV ready for
          BIR / agency filing).
        </div>
      )}

      {/* Branch & Company Expense Summary */}
      <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
        <div className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div>
            <h2 className="text-xl font-bold text-ink">
              Branch payroll summary
            </h2>
            <p className="mt-1 text-base text-muted">
              Dec 1 – 15, 2026 semi-monthly cutoff (attributed to December
              2026).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setExportedReport('Branch Payroll Summary (Dec 1–15)')}
            className="h-11 rounded-btn bg-navy px-5 text-base font-bold text-white hover:brightness-110"
          >
            Export CSV
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left">
            <thead>
              <tr className="border-y border-border bg-bg text-sm font-semibold text-muted">
                <th className="px-6 py-3.5">Branch</th>
                <th className="px-4 py-3.5 text-right">Headcount</th>
                <th className="px-4 py-3.5 text-right">Gross salaries</th>
                <th className="px-4 py-3.5 text-right">Employer shares</th>
                <th className="px-6 py-3.5 text-right">Net salaries payable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-base">
              {visibleBranches.map((row) => (
                <tr key={row.branch} className="hover:bg-bg/60">
                  <td className="px-6 py-4 font-bold text-ink">{row.branch}</td>
                  <td className="px-4 py-4 text-right tabular-nums text-muted">
                    {row.headcount}
                  </td>
                  <td className="px-4 py-4 text-right tabular-nums text-ink">
                    ₱{row.gross.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-4 text-right tabular-nums text-muted">
                    ₱{row.employerContrib.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-6 py-4 text-right font-bold tabular-nums text-ink">
                    ₱{row.netPay.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Auto-Generated Double-Entry Journal Entry */}
      {!isBranchManager && (
        <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
          <div className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div>
              <h2 className="text-xl font-bold text-ink">
                Auto-generated payroll journal entry (Employee A sample)
              </h2>
              <p className="mt-1 text-base text-muted">
                System invariant: approval rolls back automatically if total
                debits do not equal total credits.
              </p>
            </div>
            <span className="rounded-full bg-paid-bg px-4 py-1.5 text-sm font-bold text-paid-fg">
              Balanced: ₱{totalDebits.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr className="border-y border-border bg-bg text-sm font-semibold text-muted">
                  <th className="px-6 py-3.5">Account code</th>
                  <th className="px-4 py-3.5">Account name</th>
                  <th className="px-4 py-3.5 text-right">Debit (₱)</th>
                  <th className="px-6 py-3.5 text-right">Credit (₱)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-base">
                {JOURNAL_LINES.map((line) => (
                  <tr key={line.code}>
                    <td className="px-6 py-3.5 font-mono font-bold text-muted">
                      {line.code}
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-ink">
                      {line.account}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-ink">
                      {line.debit > 0
                        ? `₱${line.debit.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`
                        : '—'}
                    </td>
                    <td className="px-6 py-3.5 text-right tabular-nums text-ink">
                      {line.credit > 0
                        ? `₱${line.credit.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`
                        : '—'}
                    </td>
                  </tr>
                ))}
                <tr className="bg-bg font-extrabold text-ink">
                  <td className="px-6 py-4" colSpan={2}>
                    Total (Balanced)
                  </td>
                  <td className="px-4 py-4 text-right tabular-nums">
                    ₱{totalDebits.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-6 py-4 text-right tabular-nums">
                    ₱{totalCredits.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Government & BIR Report Exports */}
      {!isBranchManager && (
        <section className="grid gap-5 md:grid-cols-3">
          {[
            {
              title: 'BIR Form 1601-C',
              desc: 'Monthly withholding tax on compensation summary.',
            },
            {
              title: 'BIR Form 2316',
              desc: 'Employee annual compensation and tax certificate.',
            },
            {
              title: 'SSS / PhilHealth / Pag-IBIG',
              desc: 'Monthly remittance schedules split by EE and ER shares.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="flex flex-col justify-between rounded-card border border-border bg-surface p-6 shadow-paylo"
            >
              <div>
                <h3 className="text-lg font-bold text-ink">{item.title}</h3>
                <p className="mt-2 text-base text-muted">{item.desc}</p>
              </div>
              <button
                type="button"
                onClick={() => setExportedReport(item.title)}
                className="mt-5 h-11 w-full rounded-btn bg-violet px-4 text-base font-extrabold text-violet-ink transition hover:brightness-95"
              >
                Prepare report
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
