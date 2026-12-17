-- ============================================================================
-- Supabase Row Level Security (RLS) Baseline for Accounts, QR & PIN Storage
-- Run after `npm run prisma:push`.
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

-- 2. Protect credential columns ("passwordHash", "clockPinHash", "totpSecret")
-- Revoke table-level SELECT on sensitive tables from anon & authenticated so
-- browsers can never read password hashes, PIN hashes, or TOTP secrets directly.
REVOKE ALL ON public.users FROM anon, authenticated;
REVOKE ALL ON public.qr_login_challenges FROM anon, authenticated;
REVOKE ALL ON public.audit_logs FROM anon, authenticated;

-- 3. Safe column-level grant on qr_login_challenges (status only, no token payload)
-- Allows apps/web to subscribe via Supabase Realtime for instant QR approval notifications
-- while keeping "approvedPayload" strictly server-side (fetched once via GET /api/auth/qr-challenge/:id).
GRANT SELECT (id, "challengeId", status, "expiresAt") ON public.qr_login_challenges TO anon, authenticated;

DROP POLICY IF EXISTS "qr_challenge_status_read_unexpired" ON public.qr_login_challenges;
CREATE POLICY "qr_challenge_status_read_unexpired"
  ON public.qr_login_challenges
  FOR SELECT
  TO anon, authenticated
  USING ("expiresAt" > now());

-- Enable Supabase Realtime on qr_login_challenges (safe because "approvedPayload" is revoked)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'qr_login_challenges'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.qr_login_challenges;
    END IF;
  END IF;
END
$$;
