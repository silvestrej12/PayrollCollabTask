import { useEffect, useState } from 'react';
import { AttendanceLogItem, STAFF_ROLE_LABELS, StaffRole } from '../types/auth';

interface ClockInOutCardProps {
  role: StaffRole;
}

const manilaTimeFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const manilaDateFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

export function ClockInOutCard({ role }: ClockInOutCardProps) {
  const [now, setNow] = useState(() => new Date());
  const [isClockedIn, setIsClockedIn] = useState(false);
  const [logs, setLogs] = useState<AttendanceLogItem[]>([]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleClockAction = (eventType: 'CLOCK_IN' | 'CLOCK_OUT') => {
    const timestamp = new Date().toISOString();
    setIsClockedIn(eventType === 'CLOCK_IN');
    setLogs((prev) => [
      {
        id: crypto.randomUUID(),
        eventType,
        occurredAt: timestamp,
      },
      ...prev.slice(0, 4),
    ]);
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
            Personal Attendance &bull; {STAFF_ROLE_LABELS[role]}
          </p>
          <h2 className="mt-1 text-xl font-semibold text-slate-900">
            Web Clock In / Clock Out
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Available to all staff roles. Server timestamps are displayed in
            Philippine Standard Time (Asia/Manila).
          </p>
        </div>

        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
            isClockedIn
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
              : 'bg-slate-100 text-slate-700 ring-1 ring-slate-200'
          }`}
        >
          {isClockedIn ? 'Clocked In' : 'Clocked Out'}
        </span>
      </div>

      <div className="mt-6 flex flex-col gap-4 rounded-lg bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-3xl font-bold tabular-nums text-slate-900">
            {manilaTimeFormatter.format(now)}
          </p>
          <p className="text-sm text-slate-600">
            {manilaDateFormatter.format(now)} (PST)
          </p>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            disabled={isClockedIn}
            onClick={() => handleClockAction('CLOCK_IN')}
            className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            Clock In
          </button>
          <button
            type="button"
            disabled={!isClockedIn}
            onClick={() => handleClockAction('CLOCK_OUT')}
            className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            Clock Out
          </button>
        </div>
      </div>

      <p className="mt-4 text-xs text-slate-500">
        Need to fix a missed punch? Submit an attendance correction request—all
        corrections require approval from another authorized approver
        (self-approval is disabled).
      </p>

      {logs.length > 0 && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Recent Session Events
          </h3>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {logs.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between py-2"
              >
                <span className="font-medium text-slate-800">
                  {item.eventType === 'CLOCK_IN' ? 'Clock In' : 'Clock Out'}
                </span>
                <span className="tabular-nums text-slate-600">
                  {manilaTimeFormatter.format(new Date(item.occurredAt))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
