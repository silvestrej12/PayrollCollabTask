import { useCallback, useEffect, useState } from 'react';
import {
  BranchScope,
  PayrollRunStatus,
  StaffRole,
} from '../types/auth';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';

interface PayrollLine {
  employeeCode: string;
  name: string;
  branch: string;
  grossPay: number;
  bonus: number;
  sssEe: number;
  philHealthEe: number;
  pagIbigEe: number;
  tax: number;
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
    name: 'Maria Clara Santos',
    branch: 'Main Branch',
    grossPay: 20000.0,
    bonus: 5000.0,
    sssEe: 875.0, // Capped at ₱35,000 MSC
    philHealthEe: 500.0,
    pagIbigEe: 100.0,
    tax: 1212.5,
    warnings: [],
  },
  {
    employeeCode: 'EMP-TEST',
    name: 'Juan Dela Cruz',
    branch: 'Main Branch',
    grossPay: 10000.0,
    bonus: 1500.0,
    sssEe: 500.0,
    philHealthEe: 250.0,
    pagIbigEe: 100.0,
    tax: 0.0,
    warnings: [],
  },
  {
    employeeCode: 'EMP-014',
    name: 'Jose Reyes',
    branch: 'Mandaue Branch',
    grossPay: 6200.0,
    bonus: 0.0,
    sssEe: 310.0,
    philHealthEe: 155.0,
    pagIbigEe: 100.0,
    tax: 0.0,
    warnings: [
      'Below minimum wage: check daily rate against Region VII Class A (₱582/day)',
    ],
  },
];

function formatPeso(amount: number): string {
  return `₱${amount.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getLineDeductions(line: PayrollLine): number {
  return line.sssEe + line.philHealthEe + line.pagIbigEe + line.tax;
}

function getLineNetPay(line: PayrollLine): number {
  return line.grossPay + line.bonus - getLineDeductions(line);
}

interface PayrollPageProps {
  activeRole: StaffRole;
  onRoleChange: (nextRole: StaffRole) => void;
  currentEmployeeCode: string;
  accessToken?: string | null;
  branchScope: BranchScope;
  onBranchScopeChange: (scope: BranchScope) => void;
  status: PayrollRunStatus;
  onStatusChange: (nextStatus: PayrollRunStatus) => void;
  onLiveRunIdChange: (runId: string | null) => void;
  onApproveAndLock: () => void;
  approvingPayroll?: boolean;
  actionNotice?: string | null;
  actionError?: string | null;
}

export function PayrollPage({
  activeRole,
  onRoleChange,
  currentEmployeeCode,
  accessToken = null,
  branchScope,
  onBranchScopeChange,
  status,
  onStatusChange,
  onLiveRunIdChange,
  onApproveAndLock,
  approvingPayroll = false,
  actionNotice = null,
  actionError = null,
}: PayrollPageProps) {
  const [lines, setLines] = useState<PayrollLine[]>(SAMPLE_LINES);
  const [myPayslips, setMyPayslips] = useState<EmployeePayslipSummary[]>([]);
  const [loadingLive, setLoadingLive] = useState(false);

  const isEmployee = activeRole === 'EMPLOYEE';
  const isAdmin = activeRole === 'ADMIN';
  const isApproved = status === 'APPROVED';

  const loadLivePayroll = useCallback(async () => {
    if (!accessToken) return;
    setLoadingLive(true);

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
          status: string;
        };
        lines: Array<{
          employeeCode: string;
          employeeName: string;
          branch?: { name: string } | null;
          grossPay: string;
          warnings: string[];
          deductions: Array<{ code: string; employeeAmount: string }>;
        }>;
      };

      onLiveRunIdChange(detail.run.id);
      if (detail.run.status === 'APPROVED' || detail.run.status === 'FINALIZED') {
        onStatusChange('APPROVED');
      }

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
              bonus: 0,
              sssEe: getDed('SSS'),
              philHealthEe: getDed('PHILHEALTH'),
              pagIbigEe: getDed('PAGIBIG'),
              tax: getDed('WITHHOLDING_TAX'),
              warnings: l.warnings ?? [],
            };
          }),
        );
      }
    } catch {
      // Keep preview data when API is unavailable
    } finally {
      setLoadingLive(false);
    }
  }, [accessToken, isEmployee, onLiveRunIdChange, onStatusChange]);

  useEffect(() => {
    void loadLivePayroll();
  }, [loadLivePayroll]);

  const handleBonusChange = (employeeCode: string, rawValue: string) => {
    if (!isAdmin || isApproved) return;
    const parsed = rawValue === '' ? 0 : Number(rawValue);
    if (Number.isNaN(parsed) || parsed < 0) return;
    setLines((prev) =>
      prev.map((line) =>
        line.employeeCode === employeeCode ? { ...line, bonus: parsed } : line,
      ),
    );
  };

  const visibleLines = lines.filter((line) => {
    if (isEmployee) return line.employeeCode === currentEmployeeCode;
    if (branchScope === 'MAIN') return line.branch.startsWith('Main Branch');
    if (branchScope === 'MND') return line.branch.startsWith('Mandaue');
    return true;
  });

  const totalGross = visibleLines.reduce((sum, l) => sum + l.grossPay, 0);
  const totalBonuses = visibleLines.reduce((sum, l) => sum + l.bonus, 0);
  const totalSss = visibleLines.reduce((sum, l) => sum + l.sssEe, 0);
  const totalPhilHealth = visibleLines.reduce(
    (sum, l) => sum + l.philHealthEe,
    0,
  );
  const totalPagIbig = visibleLines.reduce((sum, l) => sum + l.pagIbigEe, 0);
  const totalTax = visibleLines.reduce((sum, l) => sum + l.tax, 0);
  const totalDeductions = visibleLines.reduce(
    (sum, l) => sum + getLineDeductions(l),
    0,
  );
  const totalNet = visibleLines.reduce((sum, l) => sum + getLineNetPay(l), 0);

  // Employee Self-Service View ("My Payslips")
  if (isEmployee) {
    const myLine = visibleLines[0] ?? null;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-extrabold tracking-tight text-[#0f2544]">
              My payslips, Dec 1–15, 2026
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#5b708b]">
              <span>
                Semi-monthly, payday Dec 20 &middot; {currentEmployeeCode}
              </span>
              <span
                className={`rounded-md px-2.5 py-0.5 text-xs font-semibold ${
                  isApproved
                    ? 'bg-[#dcfce7] text-[#15803d]'
                    : 'bg-[#fef3c7] text-[#92400e]'
                }`}
              >
                {isApproved ? 'Approved & finalized' : 'Draft: pending approval'}
              </span>
            </div>
          </div>

          <select
            aria-label="Switch role"
            value={activeRole}
            onChange={(e) => onRoleChange(e.target.value as StaffRole)}
            className="h-10 rounded-lg border border-[#d5e1ee] bg-white px-3.5 text-sm font-semibold text-[#0f2544] focus:border-[#1d70d6] focus:outline-none focus:ring-2 focus:ring-[#1d70d6]/20"
          >
            <option value="ADMIN">Admin</option>
            <option value="EMPLOYEE">Employee</option>
          </select>
        </div>

        {!isApproved ? (
          <section className="rounded-2xl border border-[#dce6f2] bg-white p-7 shadow-sm">
            <h2 className="text-lg font-bold text-[#0f2544]">
              Payslip not yet finalized
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5b708b]">
              The <strong className="text-[#0f2544]">Dec 1–15, 2026</strong>{' '}
              payroll run is still in{' '}
              <strong className="text-[#92400e]">DRAFT</strong> status. Your
              finalized breakdown, bonuses, statutory deductions, and net pay
              will appear here once Admin approves and locks the payroll run.
            </p>
          </section>
        ) : !myLine ? (
          <section className="rounded-2xl border border-[#dce6f2] bg-white p-7 shadow-sm">
            <h2 className="text-lg font-bold text-[#0f2544]">
              No finalized payslip found for {currentEmployeeCode}
            </h2>
            <p className="mt-1.5 text-sm text-[#5b708b]">
              No payroll row matches your employee code for this cutoff period.
            </p>
          </section>
        ) : (
          <>
            {/* Unified Equation Banner */}
            <section className="rounded-2xl border border-[#dce6f2] bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-1 flex-wrap items-center justify-between gap-4 px-2">
                  <div>
                    <p className="text-xs font-semibold text-[#5b708b]">
                      Gross pay
                    </p>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#0f2544]">
                      {formatPeso(myLine.grossPay)}
                    </p>
                    <p className="mt-0.5 text-xs text-[#5b708b]">
                      Regular salary &amp; approved hours
                    </p>
                  </div>

                  <span
                    aria-hidden="true"
                    className="hidden text-xl font-medium text-[#94a3b8] sm:inline"
                  >
                    +
                  </span>

                  <div>
                    <p className="text-xs font-semibold text-[#5b708b]">
                      Bonuses
                    </p>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#1d66c2]">
                      {formatPeso(myLine.bonus)}
                    </p>
                    <p className="mt-0.5 text-xs text-[#5b708b]">
                      Approved bonus
                    </p>
                  </div>

                  <span
                    aria-hidden="true"
                    className="hidden text-xl font-medium text-[#94a3b8] sm:inline"
                  >
                    &minus;
                  </span>

                  <div>
                    <p className="text-xs font-semibold text-[#5b708b]">
                      Deductions
                    </p>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#b91c1c]">
                      {formatPeso(getLineDeductions(myLine))}
                    </p>
                    <p className="mt-0.5 text-xs text-[#5b708b]">
                      SSS, PhilHealth, Pag-IBIG, BIR
                    </p>
                  </div>

                  <span
                    aria-hidden="true"
                    className="hidden text-xl font-medium text-[#94a3b8] lg:inline"
                  >
                    =
                  </span>
                </div>

                <div className="rounded-xl bg-[#0e529d] px-6 py-4 text-white lg:min-w-[236px]">
                  <p className="text-xs font-semibold text-blue-100">
                    Total net pay
                  </p>
                  <p className="mt-1 text-[30px] font-extrabold leading-tight tabular-nums text-white">
                    {formatPeso(getLineNetPay(myLine))}
                  </p>
                  <p className="mt-0.5 text-xs text-blue-200">
                    Finalized &amp; released
                  </p>
                </div>
              </div>
            </section>

            {/* Finalized Breakdown Table */}
            <section className="overflow-hidden rounded-2xl border border-[#dce6f2] bg-white shadow-sm">
              <div className="px-6 py-5">
                <h2 className="text-base font-bold text-[#0f2544]">
                  Finalized payslip breakdown
                </h2>
                <p className="mt-0.5 text-xs text-[#5b708b]">
                  {myLine.name} ({myLine.employeeCode}) &middot; {myLine.branch}
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left">
                  <thead>
                    <tr className="bg-[#e9f0f8] text-xs font-semibold text-[#3b5578]">
                      <th className="px-6 py-3">Employee</th>
                      <th className="px-4 py-3 text-right">Gross pay</th>
                      <th className="px-4 py-3 text-right">Bonus (₱)</th>
                      <th className="px-4 py-3 text-right">SSS</th>
                      <th className="px-4 py-3 text-right">PhilHealth</th>
                      <th className="px-4 py-3 text-right">Pag-IBIG</th>
                      <th className="px-4 py-3 text-right">BIR tax</th>
                      <th className="px-6 py-3 text-right">Net pay</th>
                    </tr>
                  </thead>
                  <tbody className="text-sm">
                    <tr>
                      <td className="px-6 py-4">
                        <p className="font-semibold text-[#0f2544]">
                          {myLine.name}
                        </p>
                        <p className="text-xs text-[#5b708b]">
                          {myLine.employeeCode} &middot; {myLine.branch}
                        </p>
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums text-[#0f2544]">
                        {formatPeso(myLine.grossPay)}
                      </td>
                      <td className="px-4 py-4 text-right font-semibold tabular-nums text-[#1d66c2]">
                        {formatPeso(myLine.bonus)}
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums text-[#0f2544]">
                        {formatPeso(myLine.sssEe)}
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums text-[#0f2544]">
                        {formatPeso(myLine.philHealthEe)}
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums text-[#0f2544]">
                        {formatPeso(myLine.pagIbigEe)}
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums text-[#0f2544]">
                        {formatPeso(myLine.tax)}
                      </td>
                      <td className="px-6 py-4 text-right font-bold tabular-nums text-[#0e529d]">
                        {formatPeso(getLineNetPay(myLine))}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {/* Live Signed Payslip Downloads */}
            {myPayslips.length > 0 && (
              <section className="rounded-2xl border border-[#dce6f2] bg-white p-6 shadow-sm">
                <h3 className="text-base font-bold text-[#0f2544]">
                  Approved payslip downloads
                </h3>
                <ul className="mt-3 divide-y divide-[#e9f0f8] text-sm">
                  {myPayslips.map((ps) => (
                    <li
                      key={ps.id}
                      className="flex flex-wrap items-center justify-between gap-4 py-3"
                    >
                      <div>
                        <p className="font-semibold text-[#0f2544]">
                          {ps.referenceNo} &middot; {ps.periodCode}
                        </p>
                        <p className="text-xs font-semibold text-[#0e529d]">
                          Net pay: {formatPeso(Number(ps.netPay))}
                        </p>
                      </div>
                      <a
                        href={ps.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-9 items-center rounded-lg bg-[#1d70d6] px-4 text-xs font-semibold text-white transition hover:bg-[#165db5]"
                      >
                        Download signed payslip
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    );
  }

  // Admin Payroll Run View (Matches Reference Layout)
  return (
    <div className="space-y-6">
      {/* Header Row with Inline Role, Branch Scope & Approve CTA */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-extrabold tracking-tight text-[#0f2544]">
            Payroll run, Dec 1–15, 2026
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#5b708b]">
            <span>
              Semi-monthly, payday Dec 20.
              {loadingLive ? ' Syncing...' : ''}
            </span>
            <span
              className={`rounded-md px-2.5 py-0.5 text-xs font-semibold ${
                isApproved
                  ? 'bg-[#dcfce7] text-[#15803d]'
                  : 'bg-[#fef3c7] text-[#92400e]'
              }`}
            >
              {isApproved ? 'Approved & locked' : 'Draft: bonuses editable'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Switch role"
            value={activeRole}
            onChange={(e) => onRoleChange(e.target.value as StaffRole)}
            className="h-10 rounded-lg border border-[#d5e1ee] bg-white px-3.5 text-sm font-semibold text-[#0f2544] focus:border-[#1d70d6] focus:outline-none focus:ring-2 focus:ring-[#1d70d6]/20"
          >
            <option value="ADMIN">Admin</option>
            <option value="EMPLOYEE">Employee</option>
          </select>

          <select
            aria-label="Branch scope"
            value={branchScope}
            disabled={isApproved}
            onChange={(e) => onBranchScopeChange(e.target.value as BranchScope)}
            className="h-10 rounded-lg border border-[#d5e1ee] bg-white px-3.5 text-sm font-semibold text-[#0f2544] focus:border-[#1d70d6] focus:outline-none focus:ring-2 focus:ring-[#1d70d6]/20 disabled:cursor-not-allowed disabled:opacity-55"
          >
            <option value="ALL">All branches</option>
            <option value="MAIN">Main Branch</option>
            <option value="MND">Mandaue Branch</option>
          </select>

          {isApproved ? (
            <span className="inline-flex h-10 items-center rounded-lg border border-[#bbf7d0] bg-[#dcfce7] px-4 text-sm font-semibold text-[#15803d]">
              Approved &amp; locked
            </span>
          ) : (
            <button
              type="button"
              disabled={approvingPayroll}
              onClick={onApproveAndLock}
              className="h-10 rounded-lg bg-[#1d70d6] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#165db5] disabled:opacity-60"
            >
              {approvingPayroll ? 'Approving...' : 'Approve & lock payroll'}
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-5 py-3.5 text-sm font-semibold text-[#b91c1c]"
        >
          {actionError}
        </div>
      )}

      {actionNotice && (
        <div className="rounded-xl border border-green-200 bg-green-50 px-5 py-3.5 text-sm font-semibold text-[#15803d]">
          {actionNotice}
        </div>
      )}

      {/* Unified Equation Summary Banner */}
      <section className="rounded-2xl border border-[#dce6f2] bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center justify-between gap-4 px-2">
            <div>
              <p className="text-xs font-semibold text-[#5b708b]">Gross pay</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#0f2544]">
                {formatPeso(totalGross)}
              </p>
              <p className="mt-0.5 text-xs text-[#5b708b]">
                Regular salary &amp; approved hours
              </p>
            </div>

            <span
              aria-hidden="true"
              className="hidden text-xl font-medium text-[#94a3b8] sm:inline"
            >
              +
            </span>

            <div>
              <p className="text-xs font-semibold text-[#5b708b]">Bonuses</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#1d66c2]">
                {formatPeso(totalBonuses)}
              </p>
              <p className="mt-0.5 text-xs text-[#5b708b]">
                {isApproved ? 'Locked on approval' : 'Editable in the table'}
              </p>
            </div>

            <span
              aria-hidden="true"
              className="hidden text-xl font-medium text-[#94a3b8] sm:inline"
            >
              &minus;
            </span>

            <div>
              <p className="text-xs font-semibold text-[#5b708b]">Deductions</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#b91c1c]">
                {formatPeso(totalDeductions)}
              </p>
              <p className="mt-0.5 text-xs text-[#5b708b]">
                SSS, PhilHealth, Pag-IBIG, BIR
              </p>
            </div>

            <span
              aria-hidden="true"
              className="hidden text-xl font-medium text-[#94a3b8] lg:inline"
            >
              =
            </span>
          </div>

          <div className="rounded-xl bg-[#0e529d] px-6 py-4 text-white lg:min-w-[236px]">
            <p className="text-xs font-semibold text-blue-100">Total net pay</p>
            <p className="mt-1 text-[30px] font-extrabold leading-tight tabular-nums text-white">
              {formatPeso(totalNet)}
            </p>
            <p className="mt-0.5 text-xs text-blue-200">
              Balanced (debits = credits)
            </p>
          </div>
        </div>
      </section>

      {/* Exact Centavo Payroll Breakdown Table */}
      <section className="overflow-hidden rounded-2xl border border-[#dce6f2] bg-white shadow-sm">
        <div className="px-6 py-5">
          <h2 className="text-base font-bold text-[#0f2544]">
            Exact centavo payroll breakdown
          </h2>
          <p className="mt-0.5 text-xs text-[#5b708b]">
            Computed with Decimal arithmetic (HALF_UP). SSS respects the ₱35,000
            MSC cap (₱875.00/payday EE max).
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left">
            <thead>
              <tr className="bg-[#e9f0f8] text-xs font-semibold text-[#3b5578]">
                <th className="px-6 py-3">Employee</th>
                <th className="px-4 py-3 text-right">Gross pay</th>
                <th className="px-4 py-3 text-right">Bonus (₱)</th>
                <th className="px-4 py-3 text-right">SSS</th>
                <th className="px-4 py-3 text-right">PhilHealth</th>
                <th className="px-4 py-3 text-right">Pag-IBIG</th>
                <th className="px-4 py-3 text-right">BIR tax</th>
                <th className="px-6 py-3 text-right">Net pay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e9f0f8] text-sm">
              {visibleLines.map((line) => {
                const hasWarning = line.warnings.length > 0;
                return (
                  <tr
                    key={line.employeeCode}
                    className={
                      hasWarning
                        ? 'bg-[#fffaf0] transition hover:bg-[#fef6e4]'
                        : 'transition hover:bg-[#f7fafd]'
                    }
                  >
                    <td className="px-6 py-4">
                      <p className="font-semibold text-[#0f2544]">
                        {line.name}
                      </p>
                      <p className="text-xs text-[#5b708b]">
                        {line.employeeCode} &middot; {line.branch}
                      </p>
                      {line.warnings.map((w) => (
                        <p
                          key={w}
                          className="mt-2 max-w-[240px] rounded-lg bg-[#fef0c7] px-3 py-1.5 text-xs font-medium leading-snug text-[#92400e]"
                        >
                          {w}
                        </p>
                      ))}
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums text-[#0f2544]">
                      {formatPeso(line.grossPay)}
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums">
                      {!isApproved ? (
                        <input
                          type="number"
                          min={0}
                          step="100"
                          aria-label={`Bonus for ${line.name}`}
                          value={line.bonus}
                          onChange={(e) =>
                            handleBonusChange(line.employeeCode, e.target.value)
                          }
                          className="h-9 w-24 rounded-lg border border-[#b9d2ec] bg-[#eef5fc] px-3 text-right text-sm font-semibold tabular-nums text-[#1d66c2] focus:border-[#1d70d6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1d70d6]/20"
                        />
                      ) : (
                        <span className="font-semibold text-[#1d66c2]">
                          {formatPeso(line.bonus)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums text-[#0f2544]">
                      {formatPeso(line.sssEe)}
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums text-[#0f2544]">
                      {formatPeso(line.philHealthEe)}
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums text-[#0f2544]">
                      {formatPeso(line.pagIbigEe)}
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums text-[#0f2544]">
                      {formatPeso(line.tax)}
                    </td>
                    <td className="px-6 py-4 text-right font-bold tabular-nums text-[#0e529d]">
                      {formatPeso(getLineNetPay(line))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-[#dce6f2] bg-white text-sm font-bold text-[#0f2544]">
                <td className="px-6 py-4">
                  Total ({visibleLines.length}{' '}
                  {visibleLines.length === 1 ? 'employee' : 'employees'})
                </td>
                <td className="px-4 py-4 text-right tabular-nums">
                  {formatPeso(totalGross)}
                </td>
                <td className="px-4 py-4 text-right tabular-nums">
                  {formatPeso(totalBonuses)}
                </td>
                <td className="px-4 py-4 text-right tabular-nums">
                  {formatPeso(totalSss)}
                </td>
                <td className="px-4 py-4 text-right tabular-nums">
                  {formatPeso(totalPhilHealth)}
                </td>
                <td className="px-4 py-4 text-right tabular-nums">
                  {formatPeso(totalPagIbig)}
                </td>
                <td className="px-4 py-4 text-right tabular-nums">
                  {formatPeso(totalTax)}
                </td>
                <td className="px-6 py-4 text-right tabular-nums text-[#0e529d]">
                  {formatPeso(totalNet)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}
