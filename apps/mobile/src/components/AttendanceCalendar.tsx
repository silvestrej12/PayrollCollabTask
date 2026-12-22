import { useCallback, useEffect, useMemo, useState } from 'react';

interface AttendanceEventDto {
  id: string;
  eventType: 'CLOCK_IN' | 'CLOCK_OUT';
  occurredAt: string;
  notes?: string | null;
}

interface AttendanceRecordDto {
  id: string;
  workDate: string;
  timeIn?: string | null;
  timeOut?: string | null;
  regularMinutes?: number | null;
  overtimeMinutes?: number | null;
  status?: string | null;
}

interface AttendanceCorrectionDto {
  id: string;
  correctionType: string;
  workDate: string;
  requestedTimeIn?: string | null;
  requestedTimeOut?: string | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  approvals?: Array<{
    decision: string;
    remarks?: string | null;
    decidedAt: string;
    approver?: {
      email: string;
      employee?: { firstName: string; lastName: string } | null;
    };
  }>;
}

interface AttendanceScanLogDto {
  id: string;
  outcome: string;
  reason?: string | null;
  occurredAt: string;
}

interface MyAttendanceResponse {
  timezone: string;
  currentStatus: 'CLOCKED_IN' | 'CLOCKED_OUT';
  latestEvent: AttendanceEventDto | null;
  recentEvents: AttendanceEventDto[];
  records: AttendanceRecordDto[];
  corrections?: AttendanceCorrectionDto[];
  scanLogs?: AttendanceScanLogDto[];
}

type DayStatus = 'completed' | 'partial' | 'absent' | 'none';

interface DayAttendanceSummary {
  dateKey: string; // YYYY-MM-DD in Asia/Manila
  status: DayStatus;
  timeIn: string | null;
  timeOut: string | null;
  workedMinutes: number;
  notes?: string | null;
}

interface AttendanceCalendarProps {
  apiBase: string;
  token: string;
}

const REQUIRED_SHIFT_MINUTES = 8 * 60; // 8 hours standard PH shift
const HISTORY_PAGE_SIZE = 5;
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;

const manilaDateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const manilaTimeFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const monthTitleFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
});

const fullDateFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

function toManilaDateKey(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  return manilaDateKeyFormatter.format(date);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDuration(totalMinutes: number): string {
  if (totalMinutes <= 0) return '0h 00m';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hours}h ${pad2(mins)}m`;
}

function getIsoWeekNumber(date: Date): number {
  const utc = new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
  );
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function AttendanceCalendar({
  apiBase,
  token,
}: AttendanceCalendarProps) {
  const todayKey = useMemo(() => toManilaDateKey(new Date()), []);
  const [todayYear, todayMonth] = useMemo(() => {
    const [y, m] = todayKey.split('-').map(Number);
    return [y, m - 1];
  }, [todayKey]);

  const [viewYear, setViewYear] = useState(todayYear);
  const [viewMonth, setViewMonth] = useState(todayMonth);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [attendanceData, setAttendanceData] =
    useState<MyAttendanceResponse | null>(null);
  const [selectedDay, setSelectedDay] = useState<DayAttendanceSummary | null>(
    null,
  );
  const [showCorrectionForm, setShowCorrectionForm] = useState(false);
  const [correctionType, setCorrectionType] = useState<
    'MISSED_PUNCH' | 'WRONG_PUNCH' | 'OFFICIAL_BUSINESS' | 'WFH' | 'OVERTIME'
  >('MISSED_PUNCH');
  const [reqTimeIn, setReqTimeIn] = useState('08:00');
  const [reqTimeOut, setReqTimeOut] = useState('17:00');
  const [correctionReason, setCorrectionReason] = useState('');
  const [submittingCorrection, setSubmittingCorrection] = useState(false);
  const [correctionFeedback, setCorrectionFeedback] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [historyTab, setHistoryTab] = useState<'requests' | 'scans'>('requests');
  const [requestsPage, setRequestsPage] = useState(1);
  const [scansPage, setScansPage] = useState(1);

  const loadAttendance = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch(`${apiBase}/attendance/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        setFetchError('Could not load attendance records.');
        return;
      }

      const data = (await res.json()) as MyAttendanceResponse;
      setAttendanceData(data);
    } catch {
      setFetchError('Offline — unable to reach attendance API.');
    } finally {
      setLoading(false);
    }
  }, [apiBase, token]);

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDay || !correctionReason.trim()) return;
    setSubmittingCorrection(true);
    setCorrectionFeedback(null);

    try {
      const payload: Record<string, unknown> = {
        correctionType,
        workDate: selectedDay.dateKey,
        reason: correctionReason.trim(),
      };
      if (reqTimeIn) {
        payload.requestedTimeIn = `${selectedDay.dateKey}T${reqTimeIn}:00+08:00`;
      }
      if (reqTimeOut) {
        payload.requestedTimeOut = `${selectedDay.dateKey}T${reqTimeOut}:00+08:00`;
      }

      const res = await fetch(`${apiBase}/attendance/corrections`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const body = (await res.json().catch(() => null)) as {
        message?: string | string[];
      } | null;

      if (!res.ok) {
        const msg = Array.isArray(body?.message)
          ? body.message.join(', ')
          : body?.message;
        setCorrectionFeedback({
          kind: 'error',
          text: msg ?? 'Could not submit correction request.',
        });
        return;
      }

      setCorrectionFeedback({
        kind: 'ok',
        text: 'Correction submitted for Admin review.',
      });
      setCorrectionReason('');
      setShowCorrectionForm(false);
      await loadAttendance();
    } catch {
      setCorrectionFeedback({
        kind: 'error',
        text: 'Offline — could not submit correction.',
      });
    } finally {
      setSubmittingCorrection(false);
    }
  };

  useEffect(() => {
    void loadAttendance();
  }, [loadAttendance]);

  // Build map of YYYY-MM-DD -> DayAttendanceSummary from records + raw clock events
  const dayMap = useMemo(() => {
    const map = new Map<string, DayAttendanceSummary>();
    if (!attendanceData) return map;

    // 1. Group raw CLOCK_IN / CLOCK_OUT events by Asia/Manila date
    const eventsByDay = new Map<string, AttendanceEventDto[]>();
    for (const evt of attendanceData.recentEvents ?? []) {
      const key = toManilaDateKey(evt.occurredAt);
      const list = eventsByDay.get(key) ?? [];
      list.push(evt);
      eventsByDay.set(key, list);
    }

    for (const [dateKey, evts] of eventsByDay.entries()) {
      const sorted = [...evts].sort(
        (a, b) =>
          new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime(),
      );
      const firstIn = sorted.find((e) => e.eventType === 'CLOCK_IN');
      const lastOut = [...sorted]
        .reverse()
        .find((e) => e.eventType === 'CLOCK_OUT');

      const timeIn = firstIn?.occurredAt ?? null;
      const timeOut = lastOut?.occurredAt ?? null;

      let workedMinutes = 0;
      if (timeIn && timeOut) {
        const diffMs =
          new Date(timeOut).getTime() - new Date(timeIn).getTime();
        workedMinutes = Math.max(0, Math.round(diffMs / 60000));
      }

      const status: DayStatus =
        timeIn && timeOut && workedMinutes >= REQUIRED_SHIFT_MINUTES
          ? 'completed'
          : timeIn
            ? 'partial'
            : 'none';

      map.set(dateKey, {
        dateKey,
        status,
        timeIn,
        timeOut,
        workedMinutes,
        notes: firstIn?.notes ?? lastOut?.notes ?? null,
      });
    }

    // 2. Overlay authoritative AttendanceRecord rows when present
    for (const rec of attendanceData.records ?? []) {
      const dateKey = toManilaDateKey(rec.workDate);
      const existing = map.get(dateKey);
      const timeIn = rec.timeIn ?? null;
      const timeOut = rec.timeOut ?? null;
      const computedMins =
        timeIn && timeOut
          ? Math.max(
              0,
              Math.round(
                (new Date(timeOut).getTime() - new Date(timeIn).getTime()) /
                  60000,
              ),
            )
          : 0;
      const workedMinutes =
        (rec.regularMinutes ?? 0) + (rec.overtimeMinutes ?? 0) ||
        computedMins ||
        existing?.workedMinutes ||
        0;

      const upperStatus = (rec.status ?? '').toUpperCase();
      let status: DayStatus = existing?.status ?? 'none';
      if (upperStatus === 'ABSENT') {
        status = 'absent';
      } else if (
        upperStatus === 'PRESENT' ||
        (timeIn && timeOut && workedMinutes >= REQUIRED_SHIFT_MINUTES)
      ) {
        status = 'completed';
      } else if (timeIn) {
        status = 'partial';
      }

      map.set(dateKey, {
        dateKey,
        status,
        timeIn,
        timeOut,
        workedMinutes,
        notes: existing?.notes ?? null,
      });
    }

    return map;
  }, [attendanceData]);

  // Index personal history (correction requests & QR scan logs) by Asia/Manila YYYY-MM-DD
  const historyByDate = useMemo(() => {
    const map = new Map<
      string,
      {
        corrections: AttendanceCorrectionDto[];
        scanLogs: AttendanceScanLogDto[];
      }
    >();

    for (const req of attendanceData?.corrections ?? []) {
      const key = toManilaDateKey(req.workDate);
      const entry = map.get(key) ?? { corrections: [], scanLogs: [] };
      entry.corrections.push(req);
      map.set(key, entry);
    }

    for (const log of attendanceData?.scanLogs ?? []) {
      const key = toManilaDateKey(log.occurredAt);
      const entry = map.get(key) ?? { corrections: [], scanLogs: [] };
      entry.scanLogs.push(log);
      map.set(key, entry);
    }

    return map;
  }, [attendanceData]);

  const allCorrections = attendanceData?.corrections ?? [];
  const allScanLogs = attendanceData?.scanLogs ?? [];
  const requestsTotalPages = Math.max(
    1,
    Math.ceil(allCorrections.length / HISTORY_PAGE_SIZE),
  );
  const scansTotalPages = Math.max(
    1,
    Math.ceil(allScanLogs.length / HISTORY_PAGE_SIZE),
  );
  const safeRequestsPage = Math.min(requestsPage, requestsTotalPages);
  const safeScansPage = Math.min(scansPage, scansTotalPages);
  const pagedCorrections = allCorrections.slice(
    (safeRequestsPage - 1) * HISTORY_PAGE_SIZE,
    safeRequestsPage * HISTORY_PAGE_SIZE,
  );
  const pagedScanLogs = allScanLogs.slice(
    (safeScansPage - 1) * HISTORY_PAGE_SIZE,
    safeScansPage * HISTORY_PAGE_SIZE,
  );

  const selectedDayHistory = selectedDay
    ? (historyByDate.get(selectedDay.dateKey) ?? {
        corrections: [],
        scanLogs: [],
      })
    : { corrections: [], scanLogs: [] };

  // Build calendar cells for viewYear / viewMonth
  const { cells, completedCount, absentCount, totalMinutes, weekLabel } =
    useMemo(() => {
      const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
      const startWeekday = firstDayOfMonth.getDay(); // 0=Sun..6=Sat
      const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

      const grid: Array<{
        day: number | null;
        dateKey: string | null;
        summary: DayAttendanceSummary | null;
        isToday: boolean;
      }> = [];

      for (let i = 0; i < startWeekday; i++) {
        grid.push({ day: null, dateKey: null, summary: null, isToday: false });
      }

      let completed = 0;
      let absent = 0;
      let totalMins = 0;

      for (let d = 1; d <= daysInMonth; d++) {
        const dateKey = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`;
        const isToday = dateKey === todayKey;
        const isPast = dateKey < todayKey;
        const weekday = new Date(viewYear, viewMonth, d).getDay();
        const isWorkday = weekday >= 1 && weekday <= 5; // Mon-Fri

        let summary = dayMap.get(dateKey) ?? null;

        // Mark past weekdays with no attendance log as Absent (red)
        if (!summary && isPast && isWorkday) {
          summary = {
            dateKey,
            status: 'absent',
            timeIn: null,
            timeOut: null,
            workedMinutes: 0,
          };
        }

        if (summary?.status === 'completed') {
          completed += 1;
          totalMins += summary.workedMinutes;
        } else if (summary?.status === 'partial') {
          totalMins += summary.workedMinutes;
        } else if (summary?.status === 'absent') {
          absent += 1;
        }

        grid.push({ day: d, dateKey, summary, isToday });
      }

      const refDate =
        viewYear === todayYear && viewMonth === todayMonth
          ? new Date(todayYear, todayMonth, Number(todayKey.split('-')[2]))
          : firstDayOfMonth;

      return {
        cells: grid,
        completedCount: completed,
        absentCount: absent,
        totalMinutes: totalMins,
        weekLabel: `Week ${getIsoWeekNumber(refDate)}`,
      };
    }, [viewYear, viewMonth, todayKey, todayYear, todayMonth, dayMap]);

  const goToPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goToNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const monthTitle = monthTitleFormatter.format(
    new Date(viewYear, viewMonth, 1),
  );

  const selectedDateLabel = selectedDay
    ? (() => {
        const [y, m, d] = selectedDay.dateKey.split('-').map(Number);
        return fullDateFormatter.format(new Date(y, m - 1, d));
      })()
    : '';

  return (
    <>
      <section className="rounded-card border border-border bg-surface p-5 shadow-paylo">
        {/* Calendar Header (Paylo PH v2.1) */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Previous month"
              onClick={goToPrevMonth}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-bg text-ink transition active:scale-95"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>

            <div>
              <h2 className="text-base font-extrabold leading-tight text-ink">
                {monthTitle}
              </h2>
              <p className="text-xs font-medium text-muted">{weekLabel}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadAttendance()}
              disabled={loading}
              className="rounded-full border border-border bg-bg px-3 py-1.5 text-xs font-bold text-ink transition active:scale-95 disabled:opacity-50"
            >
              {loading ? '...' : 'Refresh'}
            </button>

            <button
              type="button"
              aria-label="Next month"
              onClick={goToNextMonth}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-bg text-ink transition active:scale-95"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          </div>
        </div>

        {/* Weekday Headers (#e9f0f8 v2.1 Table Header Tint) */}
        <div className="mt-4 grid grid-cols-7 rounded-input bg-[#e9f0f8] py-1.5 text-center text-xs font-bold text-muted">
          {WEEKDAYS.map((wd, idx) => (
            <span key={`${wd}-${idx}`} className="py-0.5">
              {wd}
            </span>
          ))}
        </div>

        {/* Monthly Days Grid */}
        <div className="mt-2.5 grid grid-cols-7 gap-y-2 text-center">
          {cells.map((cell, idx) => {
            if (cell.day === null || !cell.dateKey) {
              return <div key={`empty-${idx}`} className="h-10" />;
            }

            const status = cell.summary?.status ?? 'none';
            const dayHistory = historyByDate.get(cell.dateKey);
            const hasDayHistory =
              (dayHistory?.corrections.length ?? 0) > 0 ||
              (dayHistory?.scanLogs.length ?? 0) > 0;
            const isClickable =
              status === 'completed' ||
              status === 'partial' ||
              status === 'absent' ||
              hasDayHistory;

            let circleClass = 'text-ink hover:bg-bg';
            if (status === 'completed') {
              circleClass =
                'bg-[#15803d] text-white font-extrabold shadow-sm';
            } else if (status === 'absent') {
              circleClass = 'bg-[#b91c1c] text-white font-bold';
            } else if (status === 'partial') {
              circleClass =
                'bg-[#d97706] text-white font-bold shadow-sm';
            } else if (cell.isToday) {
              circleClass = 'bg-royal text-white font-extrabold shadow-sm';
            }

            const todayRing =
              cell.isToday && status !== 'none'
                ? 'ring-2 ring-royal ring-offset-2 ring-offset-surface'
                : '';

            return (
              <div
                key={cell.dateKey}
                className="flex flex-col items-center justify-center"
              >
                <button
                  type="button"
                  disabled={!isClickable}
                  onClick={() => {
                    const summary = cell.summary ?? {
                      dateKey: cell.dateKey!,
                      status: 'none' as DayStatus,
                      timeIn: null,
                      timeOut: null,
                      workedMinutes: 0,
                    };
                    setShowCorrectionForm(false);
                    setCorrectionFeedback(null);
                    setSelectedDay(summary);
                  }}
                  aria-label={`${cell.dateKey} ${status}`}
                  className={`relative flex h-9 w-9 items-center justify-center rounded-full text-sm transition ${circleClass} ${todayRing} ${
                    isClickable
                      ? 'cursor-pointer active:scale-90'
                      : 'cursor-default'
                  }`}
                >
                  {cell.day}
                  {hasDayHistory && (
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-0.5 h-1 w-1 rounded-full ${
                        status === 'none' && !cell.isToday
                          ? 'bg-royal'
                          : 'bg-white'
                      }`}
                    />
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {/* Legend */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3.5 text-xs font-semibold text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#15803d]" />
            Completed (8h+)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#b91c1c]" />
            Absent
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#d97706]" />
            In progress / &lt;8h
          </span>
        </div>

        {/* Monthly Totals */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-input border border-border bg-paid-bg/50 px-3 py-2 text-center">
            <p className="text-[11px] font-semibold text-muted">Completed</p>
            <p className="mt-0.5 text-base font-extrabold tabular-nums text-paid-fg">
              {completedCount}d
            </p>
          </div>
          <div className="rounded-input border border-border bg-error-bg/50 px-3 py-2 text-center">
            <p className="text-[11px] font-semibold text-muted">Absent</p>
            <p className="mt-0.5 text-base font-extrabold tabular-nums text-error-fg">
              {absentCount}d
            </p>
          </div>
          <div className="rounded-input border border-border bg-violet-50 px-3 py-2 text-center">
            <p className="text-[11px] font-semibold text-muted">Worked</p>
            <p className="mt-0.5 text-base font-extrabold tabular-nums text-violet-strong">
              {formatDuration(totalMinutes)}
            </p>
          </div>
        </div>

        <p className="mt-3 text-center text-xs text-muted">
          Tap a marked day to view Time In, Time Out, and personal history.
        </p>

        {fetchError && (
          <p
            role="alert"
            className="mt-3 rounded-input bg-error-bg px-3 py-2 text-xs font-semibold text-error-fg"
          >
            {fetchError}
          </p>
        )}
      </section>

      {/* Pop-Up Modal for Selected Day Time In / Time Out */}
      {selectedDay && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="attendance-modal-title"
          onClick={() => setSelectedDay(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-5 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] w-full max-w-sm overflow-y-auto rounded-card border border-border bg-surface p-6 text-ink shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-muted">
                  Attendance record
                </p>
                <h3
                  id="attendance-modal-title"
                  className="mt-0.5 text-base font-extrabold text-ink"
                >
                  {selectedDateLabel}
                </h3>
              </div>

              <span
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                  selectedDay.status === 'completed'
                    ? 'bg-paid-bg text-paid-fg'
                    : selectedDay.status === 'absent'
                      ? 'bg-error-bg text-error-fg'
                      : selectedDay.status === 'none'
                        ? 'bg-bg text-muted'
                        : 'bg-pending-bg text-pending-fg'
                }`}
              >
                {selectedDay.status === 'completed'
                  ? 'Completed shift'
                  : selectedDay.status === 'absent'
                    ? 'Absent'
                    : selectedDay.status === 'none'
                      ? 'No shift log'
                      : selectedDay.timeOut
                        ? 'Undertime'
                        : 'On shift'}
              </span>
            </div>

            {selectedDay.status === 'absent' ? (
              <div className="mt-4 rounded-input bg-error-bg px-4 py-4 text-center">
                <p className="text-sm font-bold text-error-fg">
                  No clock-in recorded for this workday.
                </p>
                <p className="mt-1 text-xs text-muted">
                  If you worked this shift, submit an attendance correction
                  below for Admin review.
                </p>
              </div>
            ) : selectedDay.status === 'none' ? (
              <div className="mt-4 rounded-input border border-border bg-bg px-4 py-3 text-center">
                <p className="text-xs font-semibold text-muted">
                  No clock-in or clock-out recorded for this date.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-input border border-border bg-bg p-3.5">
                    <p className="text-xs font-semibold text-muted">Time In</p>
                    <p className="mt-1 text-lg font-extrabold tabular-nums text-paid-fg">
                      {selectedDay.timeIn
                        ? manilaTimeFormatter.format(
                            new Date(selectedDay.timeIn),
                          )
                        : '--:--'}
                    </p>
                  </div>

                  <div className="rounded-input border border-border bg-bg p-3.5">
                    <p className="text-xs font-semibold text-muted">Time Out</p>
                    <p className="mt-1 text-lg font-extrabold tabular-nums text-violet-strong">
                      {selectedDay.timeOut
                        ? manilaTimeFormatter.format(
                            new Date(selectedDay.timeOut),
                          )
                        : 'Still clocked in'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-input bg-navy px-4 py-3 text-white">
                  <span className="text-xs font-semibold text-sky-100">
                    Total hours worked
                  </span>
                  <span className="text-sm font-extrabold tabular-nums text-white">
                    {formatDuration(selectedDay.workedMinutes)}
                  </span>
                </div>
              </div>
            )}

            {/* Personal History Record on This Specific Date */}
            <div className="mt-4 border-t border-border pt-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold text-ink">
                  Personal history on this date
                </p>
                <span className="text-[11px] font-semibold text-muted">
                  {selectedDayHistory.corrections.length +
                    selectedDayHistory.scanLogs.length}{' '}
                  {selectedDayHistory.corrections.length +
                    selectedDayHistory.scanLogs.length ===
                  1
                    ? 'entry'
                    : 'entries'}
                </span>
              </div>

              {selectedDayHistory.corrections.length === 0 &&
              selectedDayHistory.scanLogs.length === 0 ? (
                <p className="mt-2 rounded-input bg-bg px-3 py-2.5 text-xs text-muted">
                  No correction requests or QR scan logs recorded on this date.
                </p>
              ) : (
                <div className="mt-2 space-y-2.5">
                  {selectedDayHistory.corrections.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">
                        Correction requests (
                        {selectedDayHistory.corrections.length})
                      </p>
                      {selectedDayHistory.corrections.map((req) => {
                        const latestReview = req.approvals?.[0];
                        return (
                          <div
                            key={req.id}
                            className="rounded-input border border-border bg-bg p-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-extrabold text-ink">
                                {req.correctionType.replace(/_/g, ' ')}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  req.status === 'APPROVED'
                                    ? 'bg-paid-bg text-paid-fg'
                                    : req.status === 'REJECTED'
                                      ? 'bg-error-bg text-error-fg'
                                      : 'bg-pending-bg text-pending-fg'
                                }`}
                              >
                                {req.status}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-muted">
                              {req.reason}
                            </p>
                            {(req.requestedTimeIn || req.requestedTimeOut) && (
                              <p className="mt-1 text-[11px] font-medium tabular-nums text-muted">
                                Requested:{' '}
                                {req.requestedTimeIn
                                  ? manilaTimeFormatter.format(
                                      new Date(req.requestedTimeIn),
                                    )
                                  : '--'}{' '}
                                &rarr;{' '}
                                {req.requestedTimeOut
                                  ? manilaTimeFormatter.format(
                                      new Date(req.requestedTimeOut),
                                    )
                                  : '--'}
                              </p>
                            )}
                            {latestReview?.remarks && (
                              <p className="mt-1 text-[11px] font-semibold text-navy">
                                Admin note: {latestReview.remarks}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {selectedDayHistory.scanLogs.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">
                        QR scan logs ({selectedDayHistory.scanLogs.length})
                      </p>
                      {selectedDayHistory.scanLogs.map((log) => (
                        <div
                          key={log.id}
                          className="flex items-center justify-between gap-2 rounded-input border border-border bg-bg px-2.5 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-bold text-ink">
                              {log.outcome.replace(/_/g, ' ')}
                            </p>
                            {log.reason && (
                              <p className="truncate text-[11px] text-muted">
                                {log.reason}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-muted">
                            {manilaTimeFormatter.format(
                              new Date(log.occurredAt),
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {correctionFeedback && (
              <p
                className={`mt-3 rounded-input px-3 py-2 text-xs font-semibold ${
                  correctionFeedback.kind === 'error'
                    ? 'bg-error-bg text-error-fg'
                    : 'bg-paid-bg text-paid-fg'
                }`}
              >
                {correctionFeedback.text}
              </p>
            )}

            {showCorrectionForm ? (
              <form
                onSubmit={(e) => void handleSubmitCorrection(e)}
                className="mt-4 space-y-2.5 rounded-input border border-border bg-bg p-3.5"
              >
                <div>
                  <label className="block text-[11px] font-bold text-muted">
                    Correction type
                  </label>
                  <select
                    value={correctionType}
                    onChange={(e) =>
                      setCorrectionType(
                        e.target.value as
                          | 'MISSED_PUNCH'
                          | 'WRONG_PUNCH'
                          | 'OFFICIAL_BUSINESS'
                          | 'WFH'
                          | 'OVERTIME',
                      )
                    }
                    className="mt-1 h-9 w-full rounded-input border border-border bg-surface px-2.5 text-xs font-semibold text-ink"
                  >
                    <option value="MISSED_PUNCH">Missed punch</option>
                    <option value="WRONG_PUNCH">Wrong punch</option>
                    <option value="OFFICIAL_BUSINESS">Official business</option>
                    <option value="WFH">Work from home</option>
                    <option value="OVERTIME">Overtime</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-muted">
                      Time In
                    </label>
                    <input
                      type="time"
                      value={reqTimeIn}
                      onChange={(e) => setReqTimeIn(e.target.value)}
                      className="mt-1 h-9 w-full rounded-input border border-border bg-surface px-2 text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-muted">
                      Time Out
                    </label>
                    <input
                      type="time"
                      value={reqTimeOut}
                      onChange={(e) => setReqTimeOut(e.target.value)}
                      className="mt-1 h-9 w-full rounded-input border border-border bg-surface px-2 text-xs text-ink"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-muted">
                    Reason
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={correctionReason}
                    onChange={(e) => setCorrectionReason(e.target.value)}
                    placeholder="Explain what happened..."
                    className="mt-1 w-full rounded-input border border-border bg-surface p-2 text-xs text-ink"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCorrectionForm(false)}
                    className="h-9 flex-1 rounded-btn border border-border bg-surface text-xs font-bold text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingCorrection}
                    className="h-9 flex-1 rounded-btn bg-royal text-xs font-extrabold text-white disabled:opacity-60"
                  >
                    {submittingCorrection ? 'Sending...' : 'Submit'}
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setCorrectionFeedback(null);
                  setShowCorrectionForm(true);
                }}
                className="mt-4 h-[42px] w-full rounded-btn border border-royal bg-violet-50 px-4 text-xs font-extrabold text-violet-strong transition active:scale-[0.98]"
              >
                Request attendance correction
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowCorrectionForm(false);
                setCorrectionFeedback(null);
                setSelectedDay(null);
              }}
              className="mt-2.5 h-[44px] w-full rounded-btn bg-royal px-4 text-sm font-extrabold text-white transition active:scale-[0.98]"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Personal History: Correction Requests & QR Scan Logs */}
      <section className="rounded-card border border-border bg-surface p-5 shadow-paylo">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-ink">Personal history</h3>
          <div className="inline-flex rounded-input border border-border bg-bg p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setHistoryTab('requests')}
              className={`rounded-[6px] px-2.5 py-1 ${
                historyTab === 'requests'
                  ? 'bg-royal text-white'
                  : 'text-muted'
              }`}
            >
              Requests ({attendanceData?.corrections?.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setHistoryTab('scans')}
              className={`rounded-[6px] px-2.5 py-1 ${
                historyTab === 'scans' ? 'bg-royal text-white' : 'text-muted'
              }`}
            >
              QR Scans ({attendanceData?.scanLogs?.length ?? 0})
            </button>
          </div>
        </div>

        {historyTab === 'requests' ? (
          allCorrections.length === 0 ? (
            <p className="mt-3 text-xs text-muted">
              No correction requests yet. Tap any day on the calendar to submit
              one.
            </p>
          ) : (
            <>
              <div className="mt-3 space-y-2">
                {pagedCorrections.map((req) => {
                  const latestReview = req.approvals?.[0];
                  return (
                    <div
                      key={req.id}
                      className="rounded-input border border-border bg-bg p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-ink">
                          {toManilaDateKey(req.workDate)} &middot;{' '}
                          {req.correctionType.replace(/_/g, ' ')}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            req.status === 'APPROVED'
                              ? 'bg-paid-bg text-paid-fg'
                              : req.status === 'REJECTED'
                                ? 'bg-error-bg text-error-fg'
                                : 'bg-pending-bg text-pending-fg'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted">{req.reason}</p>
                      {latestReview?.remarks && (
                        <p className="mt-1 text-[11px] font-semibold text-navy">
                          Admin note: {latestReview.remarks}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  disabled={safeRequestsPage <= 1}
                  onClick={() => setRequestsPage((p) => Math.max(1, p - 1))}
                  className="h-8 rounded-btn border border-border bg-bg px-3 text-xs font-bold text-ink transition active:scale-95 disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="text-[11px] font-bold tabular-nums text-muted">
                  Page {safeRequestsPage} of {requestsTotalPages} ({allCorrections.length})
                </span>
                <button
                  type="button"
                  disabled={safeRequestsPage >= requestsTotalPages}
                  onClick={() =>
                    setRequestsPage((p) =>
                      Math.min(requestsTotalPages, p + 1),
                    )
                  }
                  className="h-8 rounded-btn border border-border bg-bg px-3 text-xs font-bold text-ink transition active:scale-95 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </>
          )
        ) : allScanLogs.length === 0 ? (
          <p className="mt-3 text-xs text-muted">No QR scan logs recorded yet.</p>
        ) : (
          <>
            <div className="mt-3 space-y-2">
              {pagedScanLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-2 rounded-input border border-border bg-bg px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-bold text-ink">
                      {log.outcome.replace(/_/g, ' ')}
                    </p>
                    <p className="truncate text-[11px] text-muted">
                      {toManilaDateKey(log.occurredAt)}
                      {log.reason ? ` · ${log.reason}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-muted">
                    {manilaTimeFormatter.format(new Date(log.occurredAt))}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
              <button
                type="button"
                disabled={safeScansPage <= 1}
                onClick={() => setScansPage((p) => Math.max(1, p - 1))}
                className="h-8 rounded-btn border border-border bg-bg px-3 text-xs font-bold text-ink transition active:scale-95 disabled:opacity-40"
              >
                Prev
              </button>
              <span className="text-[11px] font-bold tabular-nums text-muted">
                Page {safeScansPage} of {scansTotalPages} ({allScanLogs.length})
              </span>
              <button
                type="button"
                disabled={safeScansPage >= scansTotalPages}
                onClick={() =>
                  setScansPage((p) => Math.min(scansTotalPages, p + 1))
                }
                className="h-8 rounded-btn border border-border bg-bg px-3 text-xs font-bold text-ink transition active:scale-95 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
}
