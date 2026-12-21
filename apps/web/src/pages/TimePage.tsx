import { useCallback, useEffect, useState } from 'react';
import { AttendanceQrSvg } from '../assets/svg';
import { AttendanceLogItem, StaffRole } from '../types/auth';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';

type CorrectionTypeLabel =
  | 'Missed punch'
  | 'Wrong punch'
  | 'Official business'
  | 'WFH'
  | 'Overtime';

interface PendingRequest {
  id: string;
  employeeCode: string;
  employeeName: string;
  branch: string;
  type: CorrectionTypeLabel;
  date: string;
  reason: string;
  attachmentUrl?: string;
  status: 'Pending' | 'Approved' | 'Rejected';
}

const INITIAL_REQUESTS: PendingRequest[] = [
  {
    id: 'req-1',
    employeeCode: 'EMP-TEST',
    employeeName: 'Juan Dela Cruz',
    branch: 'Main Branch',
    type: 'Missed punch',
    date: '2026-12-14',
    reason: 'Phone battery died before scanning QR time-out at 5:02 PM.',
    status: 'Pending',
  },
  {
    id: 'req-2',
    employeeCode: 'EMP-014',
    employeeName: 'Jose Reyes',
    branch: 'Mandaue Branch',
    type: 'Overtime',
    date: '2026-12-13',
    reason: 'Year-end inventory restocking and cash count (2h OT).',
    status: 'Pending',
  },
  {
    id: 'req-3',
    employeeCode: 'EMP-004',
    employeeName: 'Liza Mendoza',
    branch: 'Main Branch',
    type: 'Official business',
    date: '2026-12-18',
    reason: 'Client delivery and bank deposit at Cebu Business Park.',
    status: 'Pending',
  },
];

const manilaTimeFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

interface TimePageProps {
  activeRole: StaffRole;
  currentEmployeeCode: string;
  accessToken?: string | null;
  logs: AttendanceLogItem[];
}

export function TimePage({
  activeRole,
  currentEmployeeCode,
  accessToken,
  logs,
}: TimePageProps) {
  const [requests, setRequests] = useState<PendingRequest[]>(INITIAL_REQUESTS);
  const [reqType, setReqType] = useState<CorrectionTypeLabel>('Missed punch');
  const [reqDate, setReqDate] = useState('2026-12-17');
  const [reqReason, setReqReason] = useState('');
  const [reqAttachment, setReqAttachment] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [attendanceQr, setAttendanceQr] = useState<{
    qrPayload: string;
    expiresAt: string;
    ttlSeconds: number;
  } | null>(null);
  const [qrSecondsLeft, setQrSecondsLeft] = useState(60);

  const fetchAttendanceQr = useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await fetch(`${API_BASE}/attendance/qr-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({}),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        qrPayload: string;
        expiresAt: string;
        ttlSeconds: number;
      };
      setAttendanceQr(data);
      setQrSecondsLeft(data.ttlSeconds);
    } catch {
      // Ignore offline errors in demo mode
    }
  }, [accessToken]);

  useEffect(() => {
    void fetchAttendanceQr();
  }, [fetchAttendanceQr]);

  useEffect(() => {
    if (!attendanceQr) return;
    const timer = window.setInterval(() => {
      setQrSecondsLeft((prev) => {
        if (prev <= 1) {
          void fetchAttendanceQr();
          return attendanceQr.ttlSeconds;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [attendanceQr, fetchAttendanceQr]);

  const isAccountant = activeRole === 'ACCOUNTANT';
  const canApproveOthers =
    activeRole === 'OWNER' || activeRole === 'BRANCH_MANAGER';

  const visibleRequests = requests.filter((r) => {
    if (activeRole === 'EMPLOYEE') {
      return r.employeeCode === currentEmployeeCode;
    }
    if (activeRole === 'BRANCH_MANAGER') {
      return r.branch === 'Main Branch';
    }
    return true;
  });

  const handleSubmitRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqReason.trim()) return;

    const created: PendingRequest = {
      id: crypto.randomUUID(),
      employeeCode: currentEmployeeCode,
      employeeName: `Current staff (${currentEmployeeCode})`,
      branch: 'Main Branch',
      type: reqType,
      date: reqDate,
      reason: reqReason.trim(),
      attachmentUrl: reqAttachment.trim() || undefined,
      status: 'Pending',
    };

    setRequests((prev) => [created, ...prev]);
    setReqReason('');
    setReqAttachment('');
    setFeedback(
      'Correction request submitted. Only supervisor-approved records are counted by payroll.',
    );
  };

  const handleDecision = (
    req: PendingRequest,
    decision: 'Approved' | 'Rejected',
  ) => {
    if (isAccountant) {
      setFeedback(
        'Blocked: Accountants are not permitted to edit or approve attendance records.',
      );
      return;
    }

    if (req.employeeCode === currentEmployeeCode) {
      setFeedback(
        'Blocked: Self-approval is prohibited. Another authorized approver must review your request.',
      );
      return;
    }

    setRequests((prev) =>
      prev.map((item) =>
        item.id === req.id ? { ...item, status: decision } : item,
      ),
    );
    setFeedback(
      `${decision} ${req.type} for ${req.employeeName} (${req.employeeCode}) — recorded in Audit Log.`,
    );
  };

  return (
    <div className="space-y-7">
      {isAccountant && (
        <div className="rounded-card border border-error-fg/20 bg-error-bg px-6 py-4 text-base font-semibold text-error-fg">
          Accountant guardrail: You have read-only visibility into attendance.
          Editing or approving attendance corrections is disabled.
        </div>
      )}

      {feedback && (
        <div className="rounded-card border border-royal/30 bg-paid-bg px-6 py-4 text-base font-semibold text-paid-fg">
          {feedback}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Rotating Attendance QR + Personal Shift Log */}
        <section className="space-y-6 rounded-card border border-border bg-surface p-7 shadow-paylo lg:col-span-5">
          <div>
            <h2 className="text-xl font-bold text-ink">
              Attendance QR (Time In / Time Out)
            </h2>
            <p className="mt-1 text-base text-muted">
              Scan with the mobile app to explicitly Time In (1st scan) or Time
              Out (2nd scan). Rotates automatically to prevent screenshot reuse.
            </p>
            {attendanceQr ? (
              <div className="mt-4 flex flex-col items-center rounded-input border border-border bg-bg p-4">
                <div className="rounded-xl bg-white p-2">
                  <AttendanceQrSvg
                    value={attendanceQr.qrPayload}
                    size={180}
                    level="M"
                    marginSize={2}
                  />
                </div>
                <div className="mt-3 flex w-full items-center justify-between text-sm text-muted">
                  <span className="tabular-nums">
                    Rotates in <strong>{qrSecondsLeft}s</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => void fetchAttendanceQr()}
                    className="font-bold text-royal hover:underline"
                  >
                    Refresh QR
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-3 rounded-input bg-bg p-3 text-sm text-muted">
                Sign in with an API session to display live rotating Attendance
                QR tokens.
              </p>
            )}
          </div>

          <div className="border-t border-border pt-5">
            <h3 className="text-lg font-bold text-ink">
              My shift punches (Asia/Manila)
            </h3>
            <p className="mt-1 text-sm text-muted">
              Recorded exclusively via validated QR scans. Raw punches are
              immutable.
            </p>

            {logs.length > 0 ? (
              <ul className="mt-4 divide-y divide-border text-base">
                {logs.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between py-3"
                  >
                    <span className="font-semibold text-ink">
                      {item.eventType === 'CLOCK_IN'
                        ? 'QR Scan → Time in'
                        : 'QR Scan → Time out'}
                    </span>
                    <span className="tabular-nums text-muted">
                      {manilaTimeFormatter.format(new Date(item.occurredAt))}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 rounded-input bg-bg p-4 text-sm text-muted">
                No QR punches recorded in this session yet.
              </p>
            )}
          </div>
        </section>

        {/* Right: Submit Personal Correction / OT / Leave Request (All 5 Roles) */}
        <section className="rounded-card border border-border bg-surface p-7 shadow-paylo lg:col-span-7">
          <h2 className="text-xl font-bold text-ink">
            Submit attendance correction, OT, or leave
          </h2>
          <p className="mt-1 text-base text-muted">
            Available to all five staff roles. Mandatory reason is logged in the
            audit trail.
          </p>

          <form onSubmit={handleSubmitRequest} className="mt-5 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="time-req-type"
                  className="block text-base font-bold text-ink"
                >
                  Request type
                </label>
                <select
                  id="time-req-type"
                  value={reqType}
                  onChange={(e) =>
                    setReqType(e.target.value as CorrectionTypeLabel)
                  }
                  className="mt-1.5 h-12 w-full rounded-input border border-border bg-bg px-4 text-base text-ink"
                >
                  <option value="Missed punch">Missed punch</option>
                  <option value="Wrong punch">Wrong punch</option>
                  <option value="Official business">Official business</option>
                  <option value="WFH">Work from home (WFH)</option>
                  <option value="Overtime">Overtime</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="time-req-date"
                  className="block text-base font-bold text-ink"
                >
                  Work date
                </label>
                <input
                  id="time-req-date"
                  type="date"
                  value={reqDate}
                  onChange={(e) => setReqDate(e.target.value)}
                  className="mt-1.5 h-12 w-full rounded-input border border-border bg-bg px-4 text-base text-ink"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="time-req-reason"
                className="block text-base font-bold text-ink"
              >
                Mandatory reason
              </label>
              <textarea
                id="time-req-reason"
                rows={3}
                required
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
                placeholder="Explain the missed punch, overtime task, or leave reason..."
                className="mt-1.5 w-full rounded-input border border-border bg-bg p-4 text-base text-ink placeholder:text-muted/70"
              />
            </div>

            <div>
              <label
                htmlFor="time-req-attachment"
                className="block text-base font-bold text-ink"
              >
                Attachment URL (optional)
              </label>
              <input
                id="time-req-attachment"
                type="url"
                value={reqAttachment}
                onChange={(e) => setReqAttachment(e.target.value)}
                placeholder="https://... (supporting screenshot, OB form, or approval note)"
                className="mt-1.5 h-12 w-full rounded-input border border-border bg-bg px-4 text-base text-ink placeholder:text-muted/70"
              />
            </div>

            <button
              type="submit"
              className="h-12 rounded-btn bg-violet px-6 text-base font-extrabold text-violet-ink transition hover:brightness-95"
            >
              Submit request
            </button>
          </form>
        </section>
      </div>

      {/* Approval Queue */}
      <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
        <div className="p-6">
          <h2 className="text-xl font-bold text-ink">
            Attendance, OT &amp; leave queue
          </h2>
          <p className="mt-1 text-base text-muted">
            {activeRole === 'BRANCH_MANAGER'
              ? 'Showing requests strictly within your home branch (Main Branch).'
              : 'Self-approval is blocked for every role.'}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left">
            <thead>
              <tr className="border-y border-border bg-bg text-sm font-semibold text-muted">
                <th className="px-6 py-3.5">Staff member</th>
                <th className="px-4 py-3.5">Type &amp; date</th>
                <th className="px-4 py-3.5">Reason</th>
                <th className="px-4 py-3.5">Status</th>
                {canApproveOthers && (
                  <th className="px-6 py-3.5 text-right">Review</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-base">
              {visibleRequests.map((req) => {
                const isOwnRequest = req.employeeCode === currentEmployeeCode;
                return (
                  <tr key={req.id} className="hover:bg-bg/60">
                    <td className="px-6 py-4">
                      <p className="font-bold text-ink">{req.employeeName}</p>
                      <p className="text-sm text-muted">
                        {req.employeeCode} &middot; {req.branch}
                      </p>
                    </td>
                    <td className="px-4 py-4">
                      <p className="font-semibold text-ink">{req.type}</p>
                      <p className="text-sm tabular-nums text-muted">
                        {req.date}
                      </p>
                    </td>
                    <td className="max-w-sm px-4 py-4 text-muted">
                      {req.reason}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex rounded-full px-3.5 py-1 text-sm font-bold ${
                          req.status === 'Approved'
                            ? 'bg-paid-bg text-paid-fg'
                            : req.status === 'Rejected'
                              ? 'bg-error-bg text-error-fg'
                              : 'bg-pending-bg text-pending-fg'
                        }`}
                      >
                        {req.status}
                      </span>
                    </td>
                    {canApproveOthers && (
                      <td className="px-6 py-4 text-right">
                        {req.status !== 'Pending' ? (
                          <span className="text-sm text-muted">Completed</span>
                        ) : isOwnRequest ? (
                          <span className="text-sm font-semibold text-error-fg">
                            Cannot self-approve
                          </span>
                        ) : (
                          <div className="inline-flex gap-3">
                            <button
                              type="button"
                              onClick={() => handleDecision(req, 'Approved')}
                              className="font-bold text-royal hover:underline"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDecision(req, 'Rejected')}
                              className="font-bold text-error-fg hover:underline"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
