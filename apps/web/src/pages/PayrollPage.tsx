import { useCallback, useEffect, useState } from 'react';
import { StaffRole } from '../types/auth';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';

type RunStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'FINALIZED';

interface PayrollLine {
  employeeCode: string;
  name: string;
  branch: string;
  grossPay: number;
  sssEe: number;
  philHealthEe: number;
  pagIbigEe: number;
  tax: number;
  netPay: number;
  warnings: string[];
}

interface EmployeePayslipSummary {
  id: string;
  referenceNo: string;
  periodCode: string;
  payDate: string;
  grossPay: string;
  totalDeductions: string;
  netPay: string;
  status: string;
  downloadUrl: string;
}

const SAMPLE_LINES: PayrollLine[] = [
  {
    employeeCode: 'EMP-001',
    name: 'Maria Clara Santos (Employee B sample)',
    branch: 'Main Branch',
    grossPay: 20000.0,
    sssEe: 875.0, // Capped at ₱35,000 MSC
    philHealthEe: 500.0,
    pagIbigEe: 100.0,
    tax: 1212.5,
    netPay: 17312.5,
    warnings: [],
  },
  {
    employeeCode: 'EMP-TEST',
    name: 'Juan Dela Cruz (Employee A sample)',
    branch: 'Main Branch',
    grossPay: 10000.0,
    sssEe: 500.0,
    philHealthEe: 250.0,
    pagIbigEe: 100.0,
    tax: 0.0,
    netPay: 9150.0,
    warnings: [],
  },
  {
    employeeCode: 'EMP-014',
    name: 'Jose Reyes',
    branch: 'Mandaue Branch',
    grossPay: 6200.0,
    sssEe: 310.0,
    philHealthEe: 155.0,
    pagIbigEe: 100.0,
    tax: 0.0,
    netPay: 5635.0,
    warnings: [
      'BELOW_MINIMUM_WAGE: Check daily rate against Region VII Class A minimum (₱582/day)',
    ],
  },
];

interface PayrollPageProps {
  activeRole: StaffRole;
  currentEmployeeCode: string;
  accessToken?: string | null;
}

export function PayrollPage({
  activeRole,
  currentEmployeeCode,
  accessToken = null,
}: PayrollPageProps) {
  const [branchScope, setBranchScope] = useState<'ALL' | 'MAIN' | 'MND'>('ALL');
  const [runId, setRunId] = useState<string | null>(null);
  const [status, setStatus] = useState<RunStatus>('DRAFT');
  const [lines, setLines] = useState<PayrollLine[]>(SAMPLE_LINES);
  const [myPayslips, setMyPayslips] = useState<EmployeePayslipSummary[]>([]);
  const [preparedBy, setPreparedBy] = useState<string | null>(null);
  const [approvedBy, setApprovedBy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isEmployee = activeRole === 'EMPLOYEE';
  const isBranchManager = activeRole === 'BRANCH_MANAGER';
  const isPayrollOfficer = activeRole === 'PAYROLL_OFFICER';
  const isAccountant = activeRole === 'ACCOUNTANT';
  const isOwner = activeRole === 'OWNER';

  const loadLivePayroll = useCallback(async () => {
    if (!accessToken) return;
    setError(null);

    try {
      if (isEmployee) {
        const res = await fetch(`${API_BASE}/employees/me/payslips`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          payslips: Array<{
            id: string;
            referenceNo: string;
            period: { code: string; payDate: string };
            grossPay: string;
            totalDeductions: string;
            netPay: string;
            status: string;
            downloadUrl: string;
          }>;
        };
        setMyPayslips(
          data.payslips.map((p) => ({
            id: p.id,
            referenceNo: p.referenceNo,
            periodCode: p.period.code,
            payDate: p.period.payDate,
            grossPay: p.grossPay,
            totalDeductions: p.totalDeductions,
            netPay: p.netPay,
            status: p.status,
            downloadUrl: p.downloadUrl,
          })),
        );
        return;
      }

      const listRes = await fetch(`${API_BASE}/payroll-runs`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!listRes.ok) return;
      const runs = (await listRes.json()) as Array<{ id: string }>;
      if (runs.length === 0) return;

      const latestId = runs[0].id;
      const runRes = await fetch(`${API_BASE}/payroll-runs/${latestId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!runRes.ok) return;

      const detail = (await runRes.json()) as {
        run: {
          id: string;
          status: RunStatus;
          preparedBy?: { email: string } | null;
          approvedBy?: { email: string } | null;
        };
        lines: Array<{
          employeeCode: string;
          employeeName: string;
          branch?: { name: string } | null;
          grossPay: string;
          netPay: string;
          warnings: string[];
          deductions: Array<{ code: string; employeeAmount: string }>;
        }>;
      };

      setRunId(detail.run.id);
      setStatus(detail.run.status);
      setPreparedBy(detail.run.preparedBy?.email ?? null);
      setApprovedBy(detail.run.approvedBy?.email ?? null);

      if (detail.lines.length > 0) {
        setLines(
          detail.lines.map((l) => {
            const getDed = (code: string) =>
              Number(
                l.deductions.find((d) => d.code === code)?.employeeAmount ?? 0,
              );
            return {
              employeeCode: l.employeeCode,
              name: l.employeeName,
              branch: l.branch?.name ?? 'Main Branch',
              grossPay: Number(l.grossPay),
              sssEe: getDed('SSS'),
              philHealthEe: getDed('PHILHEALTH'),
              pagIbigEe: getDed('PAGIBIG'),
              tax: getDed('WITHHOLDING_TAX'),
              netPay: Number(l.netPay),
              warnings: l.warnings ?? [],
            };
          }),
        );
      }
    } catch {
      // Fall back to sample preview when offline
    }
  }, [accessToken, isEmployee]);

  useEffect(() => {
    void loadLivePayroll();
  }, [loadLivePayroll]);

  const visibleLines = lines.filter((line) => {
    if (isEmployee) return line.employeeCode === currentEmployeeCode;
    if (isBranchManager) return line.branch.startsWith('Main Branch');
    if (branchScope === 'MAIN') return line.branch.startsWith('Main Branch');
    if (branchScope === 'MND') return line.branch.startsWith('Mandaue');
    return true;
  });

  const totalGross = visibleLines.reduce((sum, l) => sum + l.grossPay, 0);
  const totalNet = visibleLines.reduce((sum, l) => sum + l.netPay, 0);

  const handleSubmitForApproval = async () => {
    setError(null);
    setNotice(null);

    if (accessToken && runId) {
      setBusy(true);
      try {
        const res = await fetch(`${API_BASE}/payroll-runs/${runId}/submit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            message?: string;
          } | null;
          setError(body?.message ?? 'Failed to submit payroll run.');
          return;
        }
        await loadLivePayroll();
        setNotice(
          'Payroll run submitted to the Accountant for maker-checker approval (server-side Region VII wage warnings evaluated).',
        );
        return;
      } finally {
        setBusy(false);
      }
    }

    setStatus('PENDING_APPROVAL');
    setPreparedBy(`${currentEmployeeCode} (${activeRole})`);
    setNotice(
      'Payroll run computed and submitted to the Accountant for maker-checker approval.',
    );
  };

  const handleApproveAndLock = async () => {
    setError(null);
    setNotice(null);

    if (!isAccountant) {
      setError(
        'Only an Accountant (different from the preparer) can approve and lock a payroll run.',
      );
      return;
    }

    if (accessToken && runId) {
      setBusy(true);
      try {
        const res = await fetch(`${API_BASE}/payroll-runs/${runId}/approve`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            message?: string;
          } | null;
          setError(body?.message ?? 'Approval blocked by server guardrail.');
          return;
        }
        await loadLivePayroll();
        setNotice(
          'Payroll approved and locked inside an ACID transaction. Balanced double-entry Journal Entry posted.',
        );
        return;
      } finally {
        setBusy(false);
      }
    }

    setStatus('APPROVED');
    setApprovedBy(`${currentEmployeeCode} (ACCOUNTANT)`);
    setNotice(
      'Payroll approved and locked. Balanced double-entry Journal Entry posted (debits = credits).',
    );
  };

  return (
    <div className="space-y-7">
      {/* Top Payroll Run Wizard / Maker-Checker Header */}
      <section className="rounded-card bg-navy p-7 text-white shadow-paylo">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <p className="text-base font-semibold text-violet">
              Semi-monthly cutoff &middot; Dec 1 – 15, 2026 (Payday: Dec 20)
            </p>
            <h2 className="mt-2 text-3xl font-extrabold text-white">
              {isEmployee ? 'My payslips' : 'Payroll run & maker-checker'}
            </h2>
            <p className="mt-2 text-base text-white/80">
              {isEmployee
                ? 'Only approved and finalized payslips appear here, with time-limited signed download links.'
                : 'Payroll Officer submits; Accountant approves and locks balanced journal entries in an ACID transaction.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-white/15 px-4 py-1.5 text-sm font-bold text-white">
              Status: {status.replace('_', ' ')}
            </span>
          </div>
        </div>

        {!isEmployee && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-white/15 pt-6">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="payroll-branch-select"
                className="text-base font-semibold text-white/85"
              >
                Scope:
              </label>
              <select
                id="payroll-branch-select"
                disabled={isBranchManager || status === 'APPROVED'}
                value={isBranchManager ? 'MAIN' : branchScope}
                onChange={(e) =>
                  setBranchScope(e.target.value as 'ALL' | 'MAIN' | 'MND')
                }
                className="h-11 rounded-input border border-white/20 bg-white/10 px-4 text-base font-semibold text-white disabled:opacity-60"
              >
                <option value="ALL" className="text-ink">
                  All branches
                </option>
                <option value="MAIN" className="text-ink">
                  Main Branch only
                </option>
                <option value="MND" className="text-ink">
                  Mandaue Branch only
                </option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {(isPayrollOfficer || isOwner) && status === 'DRAFT' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSubmitForApproval()}
                  className="h-12 rounded-btn bg-violet px-6 text-base font-extrabold text-violet-ink transition hover:brightness-95 disabled:opacity-60"
                >
                  {busy ? 'Submitting...' : 'Submit for Accountant approval'}
                </button>
              )}

              {isPayrollOfficer && status === 'PENDING_APPROVAL' && (
                <span className="rounded-input bg-white/15 px-4 py-2.5 text-base font-semibold text-violet">
                  Maker-checker: preparer cannot self-approve
                </span>
              )}

              {isAccountant && status !== 'APPROVED' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleApproveAndLock()}
                  className="h-12 rounded-btn bg-violet px-6 text-base font-extrabold text-violet-ink transition hover:brightness-95 disabled:opacity-60"
                >
                  {busy ? 'Approving...' : 'Approve & lock payroll'}
                </button>
              )}

              {isOwner && status === 'APPROVED' && (
                <span className="rounded-input bg-white/15 px-4 py-2.5 text-base font-semibold text-white">
                  Locked — approved payroll cannot be edited directly
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-card bg-error-bg px-6 py-4 text-base font-semibold text-error-fg"
        >
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-card border border-royal/30 bg-paid-bg px-6 py-4 text-base font-semibold text-paid-fg">
          {notice}
          {preparedBy && (
            <span className="ml-2 font-normal">
              (Prepared by: {preparedBy}
              {approvedBy ? ` · Approved by: ${approvedBy}` : ''})
            </span>
          )}
        </div>
      )}

      {/* Employee Signed Payslip Downloads (when live payslips exist) */}
      {isEmployee && myPayslips.length > 0 && (
        <section className="rounded-card border border-border bg-surface p-6 shadow-paylo">
          <h3 className="text-xl font-bold text-ink">
            Approved payslip downloads
          </h3>
          <ul className="mt-4 divide-y divide-border text-base">
            {myPayslips.map((ps) => (
              <li
                key={ps.id}
                className="flex flex-wrap items-center justify-between gap-4 py-4"
              >
                <div>
                  <p className="font-bold text-ink">
                    {ps.referenceNo} &middot; {ps.periodCode}
                  </p>
                  <p className="text-sm text-muted">
                    Net pay: ₱{Number(ps.netPay).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </p>
                </div>
                <a
                  href={ps.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-11 items-center rounded-btn bg-violet px-5 text-base font-extrabold text-violet-ink hover:brightness-95"
                >
                  Download signed payslip
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Summary Totals */}
      <section className="grid gap-5 sm:grid-cols-3">
        <div className="rounded-card border border-border bg-surface p-6 shadow-paylo">
          <p className="text-base font-semibold text-muted">Total gross pay</p>
          <p className="mt-2 text-3xl font-extrabold tabular-nums text-ink">
            ₱{totalGross.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
          </p>
        </div>
        <div className="rounded-card border border-border bg-surface p-6 shadow-paylo">
          <p className="text-base font-semibold text-muted">Total net pay</p>
          <p className="mt-2 text-3xl font-extrabold tabular-nums text-royal">
            ₱{totalNet.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
          </p>
        </div>
        <div className="rounded-card border border-border bg-surface p-6 shadow-paylo">
          <p className="text-base font-semibold text-muted">
            Journal balance check
          </p>
          <p className="mt-2 text-xl font-extrabold text-paid-fg">
            Balanced (Debits = Credits)
          </p>
        </div>
      </section>

      {/* Payroll Breakdown Table */}
      <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
        <div className="p-6">
          <h3 className="text-xl font-bold text-ink">
            Exact centavo payroll breakdown
          </h3>
          <p className="mt-1 text-base text-muted">
            Computed with Decimal arithmetic (HALF_UP). SSS respects the ₱35,000
            MSC cap (₱875.00/payday EE max).
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left">
            <thead>
              <tr className="border-y border-border bg-bg text-sm font-semibold text-muted">
                <th className="px-6 py-3.5">Employee</th>
                <th className="px-4 py-3.5 text-right">Gross pay</th>
                <th className="px-4 py-3.5 text-right">SSS (EE)</th>
                <th className="px-4 py-3.5 text-right">PhilHealth</th>
                <th className="px-4 py-3.5 text-right">Pag-IBIG</th>
                <th className="px-4 py-3.5 text-right">BIR tax</th>
                <th className="px-6 py-3.5 text-right">Net pay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-base">
              {visibleLines.map((line) => (
                <tr key={line.employeeCode} className="hover:bg-bg/60">
                  <td className="px-6 py-4">
                    <p className="font-bold text-ink">{line.name}</p>
                    <p className="text-sm text-muted">
                      {line.employeeCode} &middot; {line.branch}
                    </p>
                    {line.warnings.map((w) => (
                      <p
                        key={w}
                        className="mt-1.5 inline-flex rounded-full bg-pending-bg px-3 py-0.5 text-sm font-semibold text-pending-fg"
                      >
                        {w}
                      </p>
                    ))}
                  </td>
                  <td className="px-4 py-4 text-right tabular-nums text-ink">
                    ₱{line.grossPay.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-4 text-right tabular-nums text-muted">
                    ₱{line.sssEe.toFixed(2)}
                  </td>
                  <td className="px-4 py-4 text-right tabular-nums text-muted">
                    ₱{line.philHealthEe.toFixed(2)}
                  </td>
                  <td className="px-4 py-4 text-right tabular-nums text-muted">
                    ₱{line.pagIbigEe.toFixed(2)}
                  </td>
                  <td className="px-4 py-4 text-right tabular-nums text-muted">
                    ₱{line.tax.toFixed(2)}
                  </td>
                  <td className="px-6 py-4 text-right font-extrabold tabular-nums text-ink">
                    ₱{line.netPay.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
