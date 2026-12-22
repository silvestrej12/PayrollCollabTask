import { useCallback, useEffect, useState } from 'react';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';

interface AuditActor {
  id: string;
  email: string;
  role: string;
  employeeCode: string | null;
  name: string;
}

interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  oldValue: unknown;
  newValue: unknown;
  createdAt: string;
  actor: AuditActor | null;
}

interface AuditLogsResponse {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  logs: AuditLogEntry[];
}

interface AuditHistoryPanelProps {
  accessToken: string | null;
}

const manilaFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const ENTITY_FILTERS = [
  { value: '', label: 'All modules' },
  { value: 'AttendanceRecord', label: 'Attendance Records' },
  { value: 'AttendanceAdjustment', label: 'Corrections' },
  { value: 'PayrollPeriod', label: 'Payroll Runs' },
  { value: 'ClientSetting', label: 'Settings' },
  { value: 'User', label: 'Accounts' },
  { value: 'RegisteredDevice', label: 'Devices' },
];

export function AuditHistoryPanel({ accessToken }: AuditHistoryPanelProps) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entityType, setEntityType] = useState('');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    if (!accessToken) {
      setError('Sign in as Admin to view system audit history.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (entityType) params.set('entityType', entityType);
      if (search.trim()) params.set('search', search.trim());
      params.set('page', String(page));
      params.set('pageSize', String(pageSize));

      const res = await fetch(`${API_BASE}/audit-logs?${params.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string;
        } | null;
        setError(body?.message ?? 'Could not load audit history.');
        return;
      }
      const data = (await res.json()) as AuditLogsResponse;
      setLogs(data.logs ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(Math.max(1, data.totalPages ?? 1));
      if (typeof data.page === 'number' && data.page !== page) {
        setPage(data.page);
      }
    } catch {
      setError('Unable to reach the audit log API.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, entityType, search, page, pageSize]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const startItem = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, total);

  return (
    <section className="rounded-card border border-border bg-surface p-6 shadow-paylo">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-ink">
            Activity &amp; Audit History
          </h2>
          <p className="mt-1 text-sm text-muted">
            Full record of who changed what, when, and before/after values
            across attendance, payroll, accounts, and settings.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadLogs()}
          disabled={loading}
          className="h-10 rounded-btn bg-navy px-4 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-60"
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <select
          aria-label="Filter by module"
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          className="h-10 rounded-input border border-border bg-bg px-3 text-sm font-semibold text-ink"
        >
          {ENTITY_FILTERS.map((opt) => (
            <option key={opt.value || 'all'} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search action, email, or entity ID..."
          className="h-10 min-w-[240px] flex-1 rounded-input border border-border bg-bg px-3.5 text-sm text-ink focus:border-royal focus:bg-surface focus:outline-none"
        />

        <select
          aria-label="Rows per page"
          value={pageSize}
          onChange={(e) => {
            setPageSize(Number(e.target.value));
            setPage(1);
          }}
          className="h-10 rounded-input border border-border bg-bg px-3 text-sm font-semibold text-ink"
        >
          <option value={10}>10 / page</option>
          <option value={20}>20 / page</option>
          <option value={50}>50 / page</option>
        </select>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-input bg-error-bg px-4 py-3 text-sm font-semibold text-error-fg"
        >
          {error}
        </p>
      )}

      <div className="mt-5 overflow-x-auto rounded-input border border-border">
        <table className="w-full min-w-[720px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-bg text-xs font-bold uppercase tracking-wide text-muted">
              <th className="px-4 py-3">Timestamp (PH)</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Module / Target</th>
              <th className="px-4 py-3 text-right">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {logs.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-8 text-center text-sm text-muted"
                >
                  {loading
                    ? 'Loading history...'
                    : 'No audit history entries matched your filters.'}
                </td>
              </tr>
            ) : (
              logs.map((entry) => {
                const isExpanded = expandedId === entry.id;
                const hasDiff =
                  entry.oldValue != null || entry.newValue != null;
                return (
                  <tr key={entry.id} className="align-top hover:bg-bg/50">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted">
                      {manilaFormatter.format(new Date(entry.createdAt))}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-ink">
                        {entry.actor?.name ?? 'System'}
                      </p>
                      <p className="text-xs text-muted">
                        {entry.actor?.employeeCode
                          ? `${entry.actor.employeeCode} · ${entry.actor.email}`
                          : (entry.actor?.email ?? 'Automated job')}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-block rounded-md bg-violet-50 px-2.5 py-0.5 font-mono text-xs font-bold text-violet-strong">
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-ink">
                        {entry.entityType}
                      </p>
                      <p className="font-mono text-xs text-muted">
                        {entry.entityId.slice(0, 18)}
                      </p>
                      {isExpanded && hasDiff && (
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          {entry.oldValue != null && (
                            <pre className="max-h-40 overflow-auto rounded bg-error-bg/40 p-2 font-mono text-[11px] text-ink">
                              Before:{'\n'}
                              {JSON.stringify(entry.oldValue, null, 2)}
                            </pre>
                          )}
                          {entry.newValue != null && (
                            <pre className="max-h-40 overflow-auto rounded bg-paid-bg/40 p-2 font-mono text-[11px] text-ink">
                              After:{'\n'}
                              {JSON.stringify(entry.newValue, null, 2)}
                            </pre>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {hasDiff ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId(isExpanded ? null : entry.id)
                          }
                          className="text-xs font-bold text-royal hover:underline"
                        >
                          {isExpanded ? 'Hide diff' : 'View diff'}
                        </button>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-xs font-medium text-muted">
          {total === 0
            ? 'Showing 0 entries'
            : `Showing ${startItem}–${endItem} of ${total} entries`}
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading || page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="h-9 rounded-btn border border-border bg-bg px-3 text-xs font-bold text-ink transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
          >
            Previous
          </button>
          <span className="px-2 text-xs font-bold tabular-nums text-ink">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={loading || page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="h-9 rounded-btn border border-border bg-bg px-3 text-xs font-bold text-ink transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>
    </section>
  );
}
