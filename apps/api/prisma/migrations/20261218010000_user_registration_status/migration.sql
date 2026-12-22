-- Add registrationStatus to users for mobile self-registration approval workflow
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "registrationStatus" "ApprovalStatus" NOT NULL DEFAULT 'APPROVED';
