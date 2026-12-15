-- ============================================================================
-- Supabase Row Level Security (RLS) Baseline for Accounts, QR & PIN Storage
-- Run this in Supabase SQL Editor after `npm run prisma:migrate` / `prisma db push`.
-- ============================================================================

-- 1. Enable RLS on all exposed public tables (deny-by-default for anon/authenticated)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_login_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 2. Protect credential columns (password_hash, clock_pin_hash, totp_secret)
-- Revoke table-level SELECT on sensitive tables from anon & authenticated so
-- browsers can never read password hashes, PIN hashes, or TOTP secrets directly.
REVOKE ALL ON public.users FROM anon, authenticated;
REVOKE ALL ON public.qr_login_challenges FROM anon, authenticated;
REVOKE ALL ON public.audit_logs FROM anon, authenticated;

-- 3. Optional safe column-level grant on qr_login_challenges (status only, no token payload)
-- Allows apps/web to subscribe via Supabase Realtime for instant QR approval notifications
-- while keeping approved_payload strictly server-side (fetched once via GET /api/auth/qr-challenge/:id).
GRANT SELECT (id, challenge_id, status, expires_at) ON public.qr_login_challenges TO anon, authenticated;

CREATE POLICY "qr_challenge_status_read_unexpired"
  ON public.qr_login_challenges
  FOR SELECT
  TO anon, authenticated
  USING (expires_at > now());

-- Enable Supabase Realtime on qr_login_challenges (safe because approved_payload is revoked)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.qr_login_challenges;
  END IF;
END
$$;
