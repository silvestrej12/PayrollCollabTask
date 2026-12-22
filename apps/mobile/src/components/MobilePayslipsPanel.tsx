import { useCallback, useEffect, useState } from 'react';

interface PayslipPeriodDto {
  id: string;
  code: string;
  startDate: string;
  endDate: string;
  payDate: string;
  status: string;
}

interface PayslipItemDto {
  id: string;
  referenceNo: string;
  generatedAt: string;
  period: PayslipPeriodDto;
  grossPay: string;
  totalDeductions: string;
  netPay: string;
  status: string;
  downloadUrl: string;
  downloadExpiresAt: string;
}

interface MyPayslipsResponse {
  employee: {
    employeeCode: string;
    name: string;
  };
  payslips: PayslipItemDto[];
}

interface PayslipDocumentPayload {
  referenceNo: string;
  generatedAt: string;
  document: {
    grossPay?: string;
    totalDeductions?: string;
    netPay?: string;
    items?: Array<{ code: string; description: string; amount: string }>;
    deductions?: Array<{
      code: string;
      description: string;
      employeeAmount: string;
    }>;
  };
}

interface MobilePayslipsPanelProps {
  apiBase: string;
  token: string;
}

const PAYSLIP_HISTORY_PAGE_SIZE = 5;

function formatPhp(value: string | number | undefined): string {
  const num = Number(value ?? 0);
  return `₱${num.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDateRange(start: string, end: string): string {
  const fmt = new Intl.DateTimeFormat('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${fmt.format(new Date(start))} – ${fmt.format(new Date(end))}`;
}

export function MobilePayslipsPanel({
  apiBase,
  token,
}: MobilePayslipsPanelProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payslips, setPayslips] = useState<PayslipItemDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [detailDoc, setDetailDoc] = useState<PayslipDocumentPayload | null>(
    null,
  );
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);
  const [historyPage, setHistoryPage] = useState(1);

  const loadPayslips = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${apiBase}/employees/me/payslips`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string;
        } | null;
        setError(body?.message ?? 'Could not load payslips.');
        return;
      }
      const data = (await res.json()) as MyPayslipsResponse;
      const list = data.payslips ?? [];
      setPayslips(list);
      if (list.length > 0 && !selectedId) {
        setSelectedId(list[0].id);
      }
    } catch {
      setError('Offline — unable to reach payslips API.');
    } finally {
      setLoading(false);
    }
  }, [apiBase, token, selectedId]);

  useEffect(() => {
    void loadPayslips();
  }, [loadPayslips]);

  const activePayslip =
    payslips.find((p) => p.id === selectedId) ?? payslips[0] ?? null;

  const totalHistoryPages = Math.max(
    1,
    Math.ceil(payslips.length / PAYSLIP_HISTORY_PAGE_SIZE),
  );
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const pagedPayslips = payslips.slice(
    (safeHistoryPage - 1) * PAYSLIP_HISTORY_PAGE_SIZE,
    safeHistoryPage * PAYSLIP_HISTORY_PAGE_SIZE,
  );

  const handleDownloadPayslip = async (ps: PayslipItemDto) => {
    setDownloadingId(ps.id);
    setDownloadMsg(null);
    try {
      // apiBase ends with /api; downloadUrl starts with /api/
      const originBase = apiBase.replace(/\/api$/, '');
      const fullUrl = ps.downloadUrl.startsWith('http')
        ? ps.downloadUrl
        : `${originBase}${ps.downloadUrl}`;

      const res = await fetch(fullUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string;
        } | null;
        setDownloadMsg(body?.message ?? 'Could not fetch payslip breakdown.');
        return;
      }

      const payload = (await res.json()) as PayslipDocumentPayload;
      setDetailDoc(payload);

      // Trigger a clean JSON/text download if supported by the browser/WebView
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `payslip-${ps.referenceNo}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setDownloadMsg(`Loaded payslip ${ps.referenceNo}.`);
    } catch {
      setDownloadMsg('Failed to download payslip. Check your connection.');
    } finally {
      setDownloadingId(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-card border border-border bg-surface p-6 text-center text-sm font-semibold text-muted shadow-paylo">
        Loading payslips...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-card border border-border bg-error-bg p-4 text-sm font-semibold text-error-fg"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void loadPayslips()}
            className="mt-2 rounded-btn bg-navy px-3 py-1.5 text-xs font-bold text-white"
          >
            Retry
          </button>
        </div>
      )}

      {!error && !activePayslip && (
        <section className="rounded-card border border-border bg-surface p-6 text-center shadow-paylo">
          <h2 className="text-base font-extrabold text-ink">
            No finalized payslips yet
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            Once an Admin approves and locks a payroll run, your semi-monthly
            payslip and full deduction breakdown will appear here automatically.
          </p>
          <button
            type="button"
            onClick={() => void loadPayslips()}
            className="mt-4 h-[42px] rounded-btn border border-border bg-bg px-4 text-xs font-bold text-ink"
          >
            Refresh
          </button>
        </section>
      )}

      {activePayslip && (
        <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-muted">
                  {formatDateRange(
                    activePayslip.period.startDate,
                    activePayslip.period.endDate,
                  )}
                </p>
                <h2 className="mt-0.5 text-lg font-extrabold text-ink">
                  {activePayslip.period.code}
                </h2>
              </div>
              <span className="rounded-full bg-paid-bg px-3 py-1 text-xs font-bold text-paid-fg">
                {activePayslip.status}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-input border border-border bg-bg p-3 text-center">
              <div>
                <p className="text-[11px] font-semibold text-muted">
                  Gross pay
                </p>
                <p className="mt-0.5 text-sm font-extrabold tabular-nums text-ink">
                  {formatPhp(activePayslip.grossPay)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-muted">
                  − Deductions
                </p>
                <p className="mt-0.5 text-sm font-extrabold tabular-nums text-error-fg">
                  {formatPhp(activePayslip.totalDeductions)}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-violet-strong px-5 py-5 text-white">
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-200">
              Total net pay &bull; Ref {activePayslip.referenceNo}
            </p>
            <p className="mt-1 text-[34px] font-extrabold leading-[42px] tabular-nums text-white">
              {formatPhp(activePayslip.netPay)}
            </p>
            <button
              type="button"
              disabled={downloadingId === activePayslip.id}
              onClick={() => void handleDownloadPayslip(activePayslip)}
              className="mt-4 h-[46px] w-full rounded-btn bg-white px-4 text-sm font-extrabold text-navy shadow-sm transition active:scale-[0.98] disabled:opacity-60"
            >
              {downloadingId === activePayslip.id
                ? 'Loading breakdown...'
                : 'View & download payslip'}
            </button>
            {downloadMsg && (
              <p className="mt-2 text-center text-xs font-semibold text-sky-100">
                {downloadMsg}
              </p>
            )}
          </div>
        </section>
      )}

      {detailDoc && (
        <section className="rounded-card border border-border bg-surface p-5 shadow-paylo">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-ink">
              Breakdown ({detailDoc.referenceNo})
            </h3>
            <button
              type="button"
              onClick={() => setDetailDoc(null)}
              className="text-xs font-bold text-royal"
            >
              Hide
            </button>
          </div>

          {(detailDoc.document.items?.length ?? 0) > 0 && (
            <div className="mt-3 space-y-1.5 border-b border-border pb-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">
                Earnings
              </p>
              {detailDoc.document.items?.map((item, idx) => (
                <div
                  key={`${item.code}-${idx}`}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="text-ink">{item.description}</span>
                  <span className="font-bold tabular-nums text-ink">
                    {formatPhp(item.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {(detailDoc.document.deductions?.length ?? 0) > 0 && (
            <div className="mt-3 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">
                Deductions
              </p>
              {detailDoc.document.deductions?.map((ded, idx) => (
                <div
                  key={`${ded.code}-${idx}`}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="text-ink">{ded.description}</span>
                  <span className="font-bold tabular-nums text-error-fg">
                    −{formatPhp(ded.employeeAmount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {payslips.length > 0 && (
        <section className="rounded-card border border-border bg-surface p-5 shadow-paylo">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-ink">
              Payslip history ({payslips.length})
            </h3>
            <button
              type="button"
              onClick={() => void loadPayslips()}
              className="text-xs font-bold text-royal"
            >
              Refresh
            </button>
          </div>
          <div className="mt-3 space-y-2">
            {pagedPayslips.map((ps) => {
              const isSelected = ps.id === activePayslip?.id;
              return (
                <button
                  key={ps.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(ps.id);
                    setDetailDoc(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-input border px-3.5 py-2.5 text-left transition ${
                    isSelected
                      ? 'border-royal bg-violet-50'
                      : 'border-border bg-bg hover:bg-surface'
                  }`}
                >
                  <div>
                    <p className="text-xs font-extrabold text-ink">
                      {ps.period.code}
                    </p>
                    <p className="text-[11px] text-muted">
                      {formatDateRange(ps.period.startDate, ps.period.endDate)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-extrabold tabular-nums text-navy">
                      {formatPhp(ps.netPay)}
                    </p>
                    <p className="text-[10px] font-bold text-paid-fg">
                      {ps.status}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
            <button
              type="button"
              disabled={safeHistoryPage <= 1}
              onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
              className="h-8 rounded-btn border border-border bg-bg px-3 text-xs font-bold text-ink transition active:scale-95 disabled:opacity-40"
            >
              Prev
            </button>
            <span className="text-[11px] font-bold tabular-nums text-muted">
              Page {safeHistoryPage} of {totalHistoryPages} ({payslips.length})
            </span>
            <button
              type="button"
              disabled={safeHistoryPage >= totalHistoryPages}
              onClick={() =>
                setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))
              }
              className="h-8 rounded-btn border border-border bg-bg px-3 text-xs font-bold text-ink transition active:scale-95 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
