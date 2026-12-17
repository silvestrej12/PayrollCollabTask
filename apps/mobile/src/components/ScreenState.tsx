import { ServiceError } from '../types/payroll.ts';

export type ScreenStatus = 'loading' | 'empty' | 'error' | 'offline' | 'ready';

export function resolveErrorStatus(err: unknown): {
  status: 'offline' | 'error';
  message: string;
} {
  if (err instanceof ServiceError && err.code === 'OFFLINE') {
    return { status: 'offline', message: err.message };
  }
  if (err instanceof Error) {
    return { status: 'error', message: err.message };
  }
  return { status: 'error', message: 'Something went wrong. Please retry.' };
}

interface ScreenStateBannerProps {
  status: Exclude<ScreenStatus, 'ready'>;
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ScreenStateBanner({
  status,
  title,
  message,
  onRetry,
}: ScreenStateBannerProps) {
  const isError = status === 'error';
  const isOffline = status === 'offline';

  const containerClass = isError
    ? 'border-error-fg/30 bg-error-bg text-error-fg'
    : isOffline
      ? 'border-pending-fg/30 bg-pending-bg text-pending-fg'
      : 'border-border bg-surface text-ink';

  const defaultTitle =
    status === 'loading'
      ? 'Loading…'
      : status === 'empty'
        ? 'Nothing here yet'
        : status === 'offline'
          ? 'Offline mode'
          : 'Unable to load';

  return (
    <section
      role={isError || isOffline ? 'alert' : 'status'}
      className={`rounded-card border p-[22px] shadow-paylo ${containerClass}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">{title ?? defaultTitle}</h2>
          <p className="mt-1 text-sm leading-6 opacity-90">{message}</p>
        </div>
        {status === 'loading' && (
          <span
            aria-hidden="true"
            className="mt-1 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-violet border-t-transparent"
          />
        )}
      </div>

      {onRetry && status !== 'loading' && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 h-[44px] w-full rounded-btn bg-violet px-4 text-sm font-bold text-violet-ink transition active:scale-[0.98]"
        >
          Retry
        </button>
      )}
    </section>
  );
}
