import { useEffect, useMemo, useState } from 'react';
import {
  OFFICIAL_SOURCES_EVENT,
  OfficialReportSource,
  SourceUpdateRequest,
  formatReadableDate,
  loadOfficialReportSources,
  loadSourceUpdateRequests,
  submitSourceUpdateRequest,
} from '../lib/officialReportSources';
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
  currentEmployeeCode?: string;
  onOpenAdminApprovals?: () => void;
}

export function ReportsPage({
  activeRole,
  currentEmployeeCode = 'EMP-001',
  onOpenAdminApprovals,
}: ReportsPageProps) {
  const [exportedReport, setExportedReport] = useState<string | null>(null);
  const [sources, setSources] = useState<OfficialReportSource[]>(() =>
    loadOfficialReportSources(),
  );
  const [updateRequests, setUpdateRequests] = useState<SourceUpdateRequest[]>(
    () => loadSourceUpdateRequests(),
  );
  const [viewedReportId, setViewedReportId] = useState<string | null>(null);
  const [updatingReport, setUpdatingReport] =
    useState<OfficialReportSource | null>(null);
  const [approvalBanner, setApprovalBanner] = useState<string | null>(null);

  // Update Source modal form fields
  const [formReference, setFormReference] = useState('');
  const [formAgency, setFormAgency] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formPublishedDate, setFormPublishedDate] = useState('');
  const [formEffectiveDate, setFormEffectiveDate] = useState('');
  const [formUpdatedForNcr, setFormUpdatedForNcr] = useState(true);
  const [formSummaryNote, setFormSummaryNote] = useState('');
  const [formReason, setFormReason] = useState('');

  useEffect(() => {
    const sync = () => {
      setSources(loadOfficialReportSources());
      setUpdateRequests(loadSourceUpdateRequests());
    };
    window.addEventListener(OFFICIAL_SOURCES_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(OFFICIAL_SOURCES_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    if (!updatingReport && !viewedReportId) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (updatingReport) setUpdatingReport(null);
        else if (viewedReportId) setViewedReportId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [updatingReport, viewedReportId]);

  const viewedReport = useMemo(
    () => sources.find((s) => s.id === viewedReportId) ?? null,
    [sources, viewedReportId],
  );

  const pendingByReportId = useMemo(() => {
    const map = new Map<string, SourceUpdateRequest>();
    for (const req of updateRequests) {
      if (req.status === 'PENDING' && !map.has(req.reportId)) {
        map.set(req.reportId, req);
      }
    }
    return map;
  }, [updateRequests]);

  const latestReviewedByReportId = useMemo(() => {
    const map = new Map<string, SourceUpdateRequest>();
    for (const req of updateRequests) {
      if (req.status !== 'PENDING' && !map.has(req.reportId)) {
        map.set(req.reportId, req);
      }
    }
    return map;
  }, [updateRequests]);

  const openUpdateModal = (report: OfficialReportSource) => {
    setUpdatingReport(report);
    setFormReference(report.sourceReference);
    setFormAgency(report.agency);
    setFormUrl(report.sourceUrl);
    setFormPublishedDate(report.publishedDate);
    setFormEffectiveDate(report.effectiveDate);
    setFormUpdatedForNcr(report.isUpdatedForNcr);
    setFormSummaryNote(report.easySummary.headline);
    setFormReason('');
  };

  const handleSubmitSourceUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!updatingReport || !formReference.trim() || !formPublishedDate) return;

    const created = submitSourceUpdateRequest({
      report: updatingReport,
      requestedByCode: currentEmployeeCode,
      requestedByRole: activeRole,
      proposedSourceReference: formReference,
      proposedAgency: formAgency,
      proposedSourceUrl: formUrl,
      proposedPublishedDate: formPublishedDate,
      proposedEffectiveDate: formEffectiveDate || formPublishedDate,
      proposedIsUpdatedForNcr: formUpdatedForNcr,
      proposedSummaryNote: formSummaryNote,
      reason:
        formReason.trim() ||
        'Submitted updated official NCR statutory source for Admin verification.',
    });

    setUpdateRequests(loadSourceUpdateRequests());
    setUpdatingReport(null);
    setApprovalBanner(
      `Source update for "${created.reportTitle}" (Published: ${formatReadableDate(created.proposedPublishedDate)}) has been sent to the Admin Console for proper approval.`,
    );
  };

  const isEmployee = activeRole === 'EMPLOYEE';

  const totalDebits = JOURNAL_LINES.reduce((sum, l) => sum + l.debit, 0);
  const totalCredits = JOURNAL_LINES.reduce((sum, l) => sum + l.credit, 0);

  if (isEmployee) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h2 className="text-xl font-bold text-slate-800">
          Personal tax certificate
        </h2>
        <p className="mt-2 text-base text-slate-500">
          Company-wide financial reports and journal entries are restricted to
          Admin accounts. Your personal BIR Form 2316 and annual summary will
          appear here at year-end.
        </p>
      </section>
    );
  }

  const visibleBranches = BRANCH_SUMMARIES;

  return (
    <div className="space-y-7">
      {exportedReport && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-royal/30 bg-paid-bg px-6 py-4 text-base font-semibold text-paid-fg"
        >
          <span>
            Prepared export for <strong>{exportedReport}</strong> (CSV ready for
            BIR / agency filing).
          </span>
          <button
            type="button"
            onClick={() => setExportedReport(null)}
            className="text-sm font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {approvalBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-pending-bg px-6 py-4 text-base font-semibold text-pending-fg"
        >
          <span>{approvalBanner}</span>
          <div className="flex items-center gap-3">
            {onOpenAdminApprovals && (
              <button
                type="button"
                onClick={onOpenAdminApprovals}
                className="h-9 rounded-btn bg-navy px-4 text-xs font-bold text-white hover:brightness-110"
              >
                Open Admin Approvals
              </button>
            )}
            <button
              type="button"
              onClick={() => setApprovalBanner(null)}
              className="text-sm font-bold underline"
            >
              Dismiss
            </button>
          </div>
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
                <th className="px-6 py-3.5 text-right text-green-500">
                  Net salaries payable
                </th>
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
                  <td className="px-6 py-4 text-right font-bold tabular-nums text-green-500">
                    ₱{row.netPay.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Auto-Generated Double-Entry Journal Entry */}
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

      {/* Official NCR Minimum Wage & Statutory Fees Report Computations */}
      <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-ink">
                Official minimum wage &amp; statutory fee computations (NCR)
              </h2>
              <p className="mt-1 text-base text-muted">
                View official computations with plain-English summaries, verify
                NCR source publish dates, or submit source updates to Admin for
                approval.
              </p>
            </div>
            <span className="inline-flex items-center rounded-full bg-paid-bg px-3.5 py-1.5 text-sm font-bold text-paid-fg">
              NCR Reference Standard
            </span>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            {sources.map((report) => {
              const pendingReq = pendingByReportId.get(report.id);
              const latestReviewed = latestReviewedByReportId.get(report.id);

              return (
                <article
                  key={report.id}
                  className="flex flex-col justify-between rounded-card border border-border bg-surface p-6 shadow-paylo"
                >
                  <div>
                    {/* Top Status Badges */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
                          report.isUpdatedForNcr
                            ? 'bg-paid-bg text-paid-fg'
                            : 'bg-error-bg text-error-fg'
                        }`}
                      >
                        {report.isUpdatedForNcr
                          ? 'Updated for NCR'
                          : 'Needs NCR Update'}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-bg px-3 py-1 text-xs font-semibold text-muted">
                        Published: {formatReadableDate(report.publishedDate)}
                      </span>
                      {pendingReq && (
                        <span className="inline-flex items-center rounded-full bg-pending-bg px-3 py-1 text-xs font-bold text-pending-fg">
                          Pending Admin Approval
                        </span>
                      )}
                    </div>

                    <h3 className="mt-3 text-lg font-bold text-ink">
                      {report.title}
                    </h3>
                    <p className="mt-1.5 text-sm text-muted">
                      {report.shortDesc}
                    </p>

                    {/* Official Source Metadata Box */}
                    <dl className="mt-4 space-y-1.5 rounded-input border border-border bg-bg p-3.5 text-sm">
                      <div className="flex flex-wrap justify-between gap-2">
                        <dt className="font-semibold text-muted">Source</dt>
                        <dd className="text-right font-bold text-ink">
                          {report.sourceReference}
                        </dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-2">
                        <dt className="font-semibold text-muted">
                          Region / Scope
                        </dt>
                        <dd className="text-right font-semibold text-ink">
                          {report.regionScope}
                        </dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-2">
                        <dt className="font-semibold text-muted">
                          Date Published
                        </dt>
                        <dd className="text-right tabular-nums font-semibold text-ink">
                          {formatReadableDate(report.publishedDate)} (Effective{' '}
                          {formatReadableDate(report.effectiveDate)})
                        </dd>
                      </div>
                    </dl>

                    {pendingReq && (
                      <p className="mt-3 rounded-input bg-pending-bg px-3.5 py-2 text-xs font-semibold text-pending-fg">
                        Update submitted by {pendingReq.requestedByCode} (
                        {pendingReq.proposedSourceReference} &middot; Published{' '}
                        {formatReadableDate(pendingReq.proposedPublishedDate)})
                        — awaiting Admin approval.
                      </p>
                    )}

                    {!pendingReq && latestReviewed && (
                      <p className="mt-3 text-xs text-muted">
                        Last review:{' '}
                        <span
                          className={
                            latestReviewed.status === 'APPROVED'
                              ? 'font-bold text-success-fg'
                              : 'font-bold text-error-fg'
                          }
                        >
                          {latestReviewed.status}
                        </span>{' '}
                        by {latestReviewed.reviewedByCode ?? 'Admin'} on{' '}
                        {formatReadableDate(
                          latestReviewed.reviewedAt ?? report.lastVerifiedAt,
                        )}
                      </p>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="mt-5 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => setViewedReportId(report.id)}
                      className="h-11 flex-1 rounded-btn bg-violet px-4 text-base font-extrabold text-violet-ink transition hover:brightness-95"
                    >
                      View report
                    </button>
                    <button
                      type="button"
                      onClick={() => openUpdateModal(report)}
                      className="h-11 rounded-btn border border-border bg-bg px-4 text-sm font-bold text-ink transition hover:border-royal hover:text-royal"
                    >
                      Update source
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

      {/* VIEW REPORT MODAL (Easy-to-Understand Summary + Official Computations) */}
      {viewedReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="view-report-title"
          onClick={() => setViewedReportId(null)}
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-[#0f2544]/60 p-4 backdrop-blur-sm sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-[95vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#dce6f2] bg-white shadow-2xl"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#dce6f2] bg-white px-6 py-5 sm:px-8">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${
                      viewedReport.isUpdatedForNcr
                        ? 'bg-[#dcfce7] text-[#15803d]'
                        : 'bg-[#fee2e2] text-[#b91c1c]'
                    }`}
                  >
                    {viewedReport.isUpdatedForNcr
                      ? 'Updated for NCR'
                      : 'Needs NCR Update'}
                  </span>
                  <span className="inline-flex rounded-md bg-[#eff5fb] px-2.5 py-1 text-xs font-semibold text-[#5b708b]">
                    Published: {formatReadableDate(viewedReport.publishedDate)}
                  </span>
                  <span className="inline-flex rounded-md bg-[#eff5fb] px-2.5 py-1 text-xs font-semibold text-[#5b708b]">
                    Effective: {formatReadableDate(viewedReport.effectiveDate)}
                  </span>
                </div>
                <h2
                  id="view-report-title"
                  className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#0f2544]"
                >
                  {viewedReport.title}
                </h2>
                <p className="mt-1 text-sm text-[#5b708b]">
                  Official Source:{' '}
                  <strong className="text-[#0f2544]">
                    {viewedReport.sourceReference}
                  </strong>{' '}
                  &middot; {viewedReport.agency} &middot;{' '}
                  {viewedReport.regionScope}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => openUpdateModal(viewedReport)}
                  className="h-10 rounded-lg border border-[#d5e1ee] bg-[#f7fafd] px-4 text-sm font-semibold text-[#0f2544] transition hover:border-[#1d70d6] hover:text-[#1d70d6]"
                >
                  Update source
                </button>
                <button
                  type="button"
                  onClick={() => setViewedReportId(null)}
                  className="h-10 rounded-lg bg-[#0d356b] px-4 text-sm font-semibold text-white transition hover:bg-[#16478a]"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6 sm:px-8">
            {/* Easy-to-Understand Summarization */}
            <section className="rounded-2xl border border-[#b9d2ec] bg-[#eef5fc] p-5 sm:p-6">
              <p className="text-xs font-bold uppercase tracking-wide text-[#1d70d6]">
                Quick Summary &bull; Easy to Understand
              </p>
              <h3 className="mt-1 text-lg font-extrabold text-[#0f2544]">
                {viewedReport.easySummary.headline}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#0f2544]/90 sm:text-base">
                {viewedReport.easySummary.plainExplanation}
              </p>

              {/* 3 Highlight Metrics */}
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {viewedReport.easySummary.metrics.map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-input border border-border bg-surface p-3.5"
                  >
                    <p className="text-xs font-bold uppercase tracking-wide text-muted">
                      {metric.label}
                    </p>
                    <p className="mt-1 text-xl font-extrabold tabular-nums text-ink">
                      {metric.value}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">{metric.helper}</p>
                  </div>
                ))}
              </div>

              {/* Plain-English Key Takeaways */}
              <ul className="mt-4 space-y-1.5 text-sm text-ink">
                {viewedReport.easySummary.keyTakeaways.map((point) => (
                  <li key={point} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-royal"
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* Official Computation Breakdown Table */}
            <section className="mt-6 overflow-hidden rounded-card border border-border bg-surface">
              <div className="border-b border-border bg-bg px-5 py-3.5">
                <h3 className="text-base font-bold text-ink">
                  Official Computation Schedule
                </h3>
                <p className="text-xs text-muted">
                  Exact statutory formulas &amp; fees applied by the Paylo
                  payroll engine.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-bg/60 font-semibold text-muted">
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Basis</th>
                      <th className="px-4 py-3">Official Formula / Rate</th>
                      <th className="px-4 py-3">Computed Amount</th>
                      <th className="px-4 py-3">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {viewedReport.computationRows.map((row) => (
                      <tr key={row.category} className="hover:bg-bg/40">
                        <td className="px-4 py-3 font-bold text-ink">
                          {row.category}
                        </td>
                        <td className="px-4 py-3 text-muted">{row.basis}</td>
                        <td className="px-4 py-3 font-semibold tabular-nums text-ink">
                          {row.formulaOrRate}
                        </td>
                        <td className="px-4 py-3 font-bold tabular-nums text-royal">
                          {row.computedAmount}
                        </td>
                        <td className="px-4 py-3 text-muted">{row.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Worked Sample Computation */}
            <section className="mt-6 rounded-card border border-border bg-bg p-5">
              <h3 className="text-base font-bold text-ink">
                Step-by-Step Sample Computation:{' '}
                {viewedReport.workedExample.title}
              </h3>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-ink">
                {viewedReport.workedExample.steps.map((step) => (
                  <li key={step} className="tabular-nums">
                    {step}
                  </li>
                ))}
              </ol>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3.5">
                <span className="text-sm font-bold text-muted">
                  {viewedReport.workedExample.resultLabel}
                </span>
                <span className="text-xl font-extrabold tabular-nums text-ink">
                  {viewedReport.workedExample.resultValue}
                </span>
              </div>
            </section>

            {/* Source Verification Footer */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#dce6f2] pt-4 text-xs text-[#5b708b]">
              <span>
                Last verified by <strong>{viewedReport.lastVerifiedBy}</strong>{' '}
                on {formatReadableDate(viewedReport.lastVerifiedAt)} &middot;{' '}
                Reference URL:{' '}
                <a
                  href={viewedReport.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold text-[#1d70d6] underline"
                >
                  {viewedReport.sourceUrl}
                </a>
              </span>
              {pendingByReportId.get(viewedReport.id) && (
                <span className="rounded-md bg-[#fef3c7] px-3 py-1 font-semibold text-[#92400e]">
                  Source update awaiting Admin approval
                </span>
              )}
            </div>
            </div>
          </div>
        </div>
      )}

      {/* UPDATE SOURCE MODAL (Submits to Admin for Proper Approval) */}
      {updatingReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-source-title"
          onClick={() => setUpdatingReport(null)}
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-[#0f2544]/60 p-4 backdrop-blur-sm sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92vh] w-[95vw] max-w-3xl overflow-y-auto rounded-2xl border border-[#dce6f2] bg-white p-6 shadow-2xl sm:p-8"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#dce6f2] pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#1d70d6]">
                  Statutory Source Update &bull; Admin Approval Required
                </p>
                <h2
                  id="update-source-title"
                  className="mt-1 text-xl font-extrabold text-[#0f2544]"
                >
                  Update Source: {updatingReport.title}
                </h2>
                <p className="mt-1 text-sm text-[#5b708b]">
                  Changes do not go live immediately. Your update will be sent
                  to the Admin Console for review and official approval.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUpdatingReport(null)}
                className="h-9 shrink-0 rounded-lg border border-[#d5e1ee] bg-[#f7fafd] px-3.5 text-sm font-semibold text-[#5b708b] hover:text-[#0f2544]"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSubmitSourceUpdate} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="src-ref"
                  className="block text-sm font-bold text-ink"
                >
                  Official Source / Wage Order / Circular Reference
                </label>
                <input
                  id="src-ref"
                  type="text"
                  required
                  value={formReference}
                  onChange={(e) => setFormReference(e.target.value)}
                  placeholder="e.g., Wage Order No. NCR-26 (DOLE-RTWPB-NCR)"
                  className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3.5 text-sm text-ink"
                />
              </div>

              <div>
                <label
                  htmlFor="src-agency"
                  className="block text-sm font-bold text-ink"
                >
                  Issuing Agency
                </label>
                <input
                  id="src-agency"
                  type="text"
                  required
                  value={formAgency}
                  onChange={(e) => setFormAgency(e.target.value)}
                  className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3.5 text-sm text-ink"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="src-published-date"
                    className="block text-sm font-bold text-ink"
                  >
                    Date Published
                  </label>
                  <input
                    id="src-published-date"
                    type="date"
                    required
                    value={formPublishedDate}
                    onChange={(e) => setFormPublishedDate(e.target.value)}
                    className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3.5 text-sm text-ink"
                  />
                </div>
                <div>
                  <label
                    htmlFor="src-effective-date"
                    className="block text-sm font-bold text-ink"
                  >
                    Effective Date
                  </label>
                  <input
                    id="src-effective-date"
                    type="date"
                    required
                    value={formEffectiveDate}
                    onChange={(e) => setFormEffectiveDate(e.target.value)}
                    className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3.5 text-sm text-ink"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="src-url"
                  className="block text-sm font-bold text-ink"
                >
                  Official Publication URL
                </label>
                <input
                  id="src-url"
                  type="url"
                  value={formUrl}
                  onChange={(e) => setFormUrl(e.target.value)}
                  placeholder="https://nwpc.dole.gov.ph/..."
                  className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3.5 text-sm text-ink"
                />
              </div>

              <label className="flex items-center gap-3 rounded-input border border-border bg-bg px-4 py-3 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={formUpdatedForNcr}
                  onChange={(e) => setFormUpdatedForNcr(e.target.checked)}
                  className="h-4 w-4 rounded border-border"
                />
                <span>Confirm this source is updated and valid for NCR</span>
              </label>

              <div>
                <label
                  htmlFor="src-summary-note"
                  className="block text-sm font-bold text-ink"
                >
                  Updated Plain-English Summary (Headline / Rate Change)
                </label>
                <textarea
                  id="src-summary-note"
                  rows={2}
                  value={formSummaryNote}
                  onChange={(e) => setFormSummaryNote(e.target.value)}
                  placeholder="e.g., NCR Non-Agriculture minimum wage increased to ₱695/day effective July 2025."
                  className="mt-1 w-full rounded-input border border-border bg-bg p-3 text-sm text-ink"
                />
              </div>

              <div>
                <label
                  htmlFor="src-reason"
                  className="block text-sm font-bold text-ink"
                >
                  Reason / Reference Notes for Admin Approval
                </label>
                <textarea
                  id="src-reason"
                  rows={2}
                  required
                  value={formReason}
                  onChange={(e) => setFormReason(e.target.value)}
                  placeholder="Explain what changed in the latest DOLE/BIR/SSS/PhilHealth/HDMF issuance..."
                  className="mt-1 w-full rounded-input border border-border bg-bg p-3 text-sm text-ink"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setUpdatingReport(null)}
                  className="h-11 rounded-btn border border-border bg-bg px-5 text-sm font-bold text-ink hover:bg-surface"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-11 rounded-btn bg-violet px-6 text-sm font-extrabold text-violet-ink hover:brightness-95"
                >
                  Submit to Admin for Approval
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
