-- ============================================================================
-- Supabase RLS Baseline for New Attendance QR, Device, Notification & Lock Tables
-- ============================================================================

ALTER TABLE public.attendance_qr_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_scan_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registered_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_period_summaries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.attendance_qr_tokens FROM anon, authenticated;
REVOKE ALL ON public.attendance_scan_logs FROM anon, authenticated;
REVOKE ALL ON public.registered_devices FROM anon, authenticated;
REVOKE ALL ON public.notifications FROM anon, authenticated;
REVOKE ALL ON public.attendance_period_summaries FROM anon, authenticated;
